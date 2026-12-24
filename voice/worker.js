// 음성 합성 워커: 모델 내려받기·보관, 합성, MP3 만들기. (화면이 멈추지 않도록 따로 실행)
import { Engine, trim } from './engine.js';
import { speedUp } from './audio.js';
import { Cloner, RATE, BASE_PITCH, cleanReference, pitch, resample } from './clone.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const LAME = 'https://cdn.jsdelivr.net/npm/@breezystack/lamejs@1.2.7/+esm';
const HF = 'https://huggingface.co/';
const V3 = `${HF}Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/`;
const V3Q = `${HF}csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/`;
const V2 = `${HF}Supertone/supertonic-2/resolve/75e6727618a02f323c720cba9478152d4bc16ca4/`;

// [주소, 정확한 크기(바이트)] — 크기가 다르면 덜 받은 것으로 보고 다시 받음
const MODELS = {
  v3: {
    base: V3,
    files: {
      duration_predictor: [`${V3Q}duration_predictor.int8.onnx`, 3700147],
      text_encoder: [`${V3Q}text_encoder.int8.onnx`, 36416150],
      vector_estimator: [`${V3Q}vector_estimator.int8.onnx`, 78400833],
      vocoder: [`${V3Q}vocoder.int8.onnx`, 25991073],
    },
  },
  v2: {
    base: V2,
    files: {
      duration_predictor: [`${V2}onnx/duration_predictor.onnx`, 1521526],
      text_encoder: [`${V2}onnx/text_encoder.onnx`, 27431318],
      vector_estimator: [`${V2}onnx/vector_estimator.onnx`, 132471364],
      vocoder: [`${V2}onnx/vocoder.onnx`, 101405066],
    },
  },
};

// 음색 변환기 OpenVoice V2 (MIT) int8
const OV = `${HF}moonbox-dev/OpenVoiceV2-ONNX/resolve/1be2e319a10a88ff2d268eb1ec2977740df729f2/int8/`;
const CLONE_FILES = { ref_encoder: [`${OV}ref_encoder.onnx`, 836521], converter: [`${OV}converter.onnx`, 32664984] };

const CACHE = 'voice-models-v1';
let current = null; // { id, engine, styles }
let cloner = null;

const openCache = () => caches.open(CACHE).catch(() => null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) return hit.json();
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text(), json = JSON.parse(text);
      await cache?.put(url, new Response(text)).catch(() => {});
      return json;
    } catch (e) { if (attempt >= 3) throw e; await sleep(800 * 2 ** attempt); }
  }
}

async function getFile(url, size, onBytes) {
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    if (buf.length === size) { onBytes(size); return buf; }
    await cache.delete(url);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (let attempt = 0; at < size; attempt++) {
    try {
      // 중간에 끊기면 받은 곳부터 이어 받기
      const res = await fetch(url, at ? { headers: { Range: `bytes=${at}-` } } : {});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (at && res.status !== 206) { onBytes(-at); at = 0; }
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf.set(value, at); at += value.length; onBytes(value.length);
        attempt = 0;
      }
      if (at < size) throw new Error('연결이 끊겼어요');
    } catch (e) { if (attempt >= 3) throw e; await sleep(800 * 2 ** attempt); }
  }
  await cache?.put(url, new Response(buf)).catch((e) => console.warn('모델을 저장하지 못했어요(다음에 다시 받음)', e));
  return buf;
}

async function getOrt() {
  const ort = await import(`${ORT}ort.wasm.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency || 1)) : 1;
  return ort;
}

async function getSessions(ort, files) {
  const total = Object.values(files).reduce((a, f) => a + f[1], 0), sessions = {};
  let got = 0, last = 0;
  const onBytes = (n) => { got += n; const now = Date.now(); if (now - last > 100 || got === total) { last = now; postMessage({ type: 'progress', got, total }); } };
  for (const [name, [url, size]] of Object.entries(files)) { // 메모리를 아끼려고 하나씩
    sessions[name] = await ort.InferenceSession.create(await getFile(url, size, onBytes), { executionProviders: ['wasm'] });
  }
  return sessions;
}

async function loadCloner() {
  if (!cloner) { const ort = await getOrt(); cloner = new Cloner(ort, await getSessions(ort, CLONE_FILES)); }
  return cloner;
}

async function load(id, voice) {
  if (current?.id !== id) {
    if (current) { for (const s of Object.values(current.engine.s)) await s.release(); current = null; }
    const m = MODELS[id], ort = await getOrt();
    const [cfg, indexer] = await Promise.all([getJSON(`${m.base}onnx/tts.json`), getJSON(`${m.base}onnx/unicode_indexer.json`)]);
    const sessions = await getSessions(ort, m.files);
    current = { id, engine: new Engine(ort, sessions, cfg, indexer), styles: {} };
  }
  current.styles[voice] ??= current.engine.makeStyle(await getJSON(`${MODELS[id].base}voice_styles/${voice}.json`));
}

// 모델에게 이보다 빨리 읽히면 말을 빠뜨려서, 나머지는 만든 뒤에 빨리 감음
const MAX_SPEED = 1.15;

// 높이를 너무 많이 옮기면 어색해져서 제한
const shiftFor = (f0, voice) => Math.max(0.8, Math.min(1.25, f0 / BASE_PITCH[voice]));

function matchLevel(wav, like) {
  const rms = (x) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length); };
  let peak = 0;
  for (const v of wav) peak = Math.max(peak, Math.abs(v));
  const g = Math.min(rms(like) / (rms(wav) || 1), 0.97 / (peak || 1));
  return wav.map((v) => v * g);
}

async function toMp3(wav, rate) {
  const lame = await import(LAME);
  const enc = new (lame.Mp3Encoder ?? lame.default.Mp3Encoder)(1, rate, 160);
  const pcm = new Int16Array(wav.length), parts = [];
  for (let i = 0; i < wav.length; i++) pcm[i] = Math.max(-1, Math.min(1, wav[i])) * 32767;
  for (let i = 0; i < pcm.length; i += 1152) { const b = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (b.length) parts.push(new Uint8Array(b)); }
  const end = enc.flush(); if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

const handlers = {
  async speak({ model, voice, text, lang, steps, speed, clone, tone }) {
    if (clone) await loadCloner();
    await load(model, voice);
    // 높이를 q배로 옮길 만큼 천천히 읽힌 뒤 빠르게 감으면, 길이는 그대로고 높이만 바뀜
    const q = clone ? shiftFor(clone.f0, voice) : tone?.pitch ?? 1, share = clone ? 0.5 : 1;
    const want = (speed * (tone?.pace ?? 1)) / q, spoken = Math.min(want, MAX_SPEED);
    let wav = await current.engine.speak(text, { lang, steps, speed: spoken, style: current.styles[voice], onStep: (p) => postMessage({ type: 'step', p: p * share }) });
    const rate = current.engine.sampleRate;
    if (clone && wav) {
      const src = resample(wav, RATE / rate / q);
      const out = await cloner.convert(src, await cloner.embed(src), clone.se);
      if (!out.every(Number.isFinite)) throw new Error('음성 계산 결과가 올바르지 않아요');
      wav = trim(matchLevel(resample(out, rate / RATE), wav), rate);
    }
    if (tone && wav) wav = trim(resample(wav, 1 / q), rate);
    if (wav) wav = speedUp(wav, want / spoken, rate);
    return { wav, rate };
  },
  /** 올린 음성(22.05kHz 모노) → 목소리 정보. 원본 음성은 보관하지 않음 */
  async enroll({ wav }) {
    const ref = cleanReference(wav), seconds = ref.length / RATE;
    if (seconds < 5) return { problem: 'short', seconds };
    const c = await loadCloner(), f0 = pitch(ref);
    if (!f0) return { problem: 'novoice', seconds };
    const base = Object.keys(BASE_PITCH).sort((a, b) => Math.abs(Math.log(BASE_PITCH[a] / f0)) - Math.abs(Math.log(BASE_PITCH[b] / f0)))[0];
    return { seconds, f0, base, se: Array.from(await c.embed(ref)) };
  },
  async mp3({ wav, rate }) { return { blob: await toMp3(wav, rate) }; },
};

// 한 번에 하나씩 순서대로 처리
let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { postMessage({ type: 'done', id: data.id, ...(await handlers[data.type](data)) }); }
    catch (e) { console.error(e); postMessage({ type: 'error', id: data.id, message: e.message || String(e) }); }
  });
};
