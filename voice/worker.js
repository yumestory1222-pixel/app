// 음성 합성 워커: 모델 내려받기·보관, 합성, MP3 만들기. (화면이 멈추지 않도록 따로 실행)
import { Engine } from './engine.js';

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

const CACHE = 'voice-models-v1';
let current = null; // { id, engine, styles }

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

async function load(id, voice) {
  if (current?.id !== id) {
    if (current) { for (const s of Object.values(current.engine.s)) await s.release(); current = null; }
    const m = MODELS[id], total = Object.values(m.files).reduce((a, f) => a + f[1], 0);
    let got = 0, last = 0;
    const onBytes = (n) => { got += n; const now = Date.now(); if (now - last > 100 || got === total) { last = now; postMessage({ type: 'progress', got, total }); } };
    const ort = await import(`${ORT}ort.wasm.min.mjs`);
    ort.env.wasm.wasmPaths = ORT;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency || 1)) : 1;
    const [cfg, indexer] = await Promise.all([getJSON(`${m.base}onnx/tts.json`), getJSON(`${m.base}onnx/unicode_indexer.json`)]);
    const sessions = {};
    for (const [name, [url, size]] of Object.entries(m.files)) { // 메모리를 아끼려고 하나씩
      sessions[name] = await ort.InferenceSession.create(await getFile(url, size, onBytes), { executionProviders: ['wasm'] });
    }
    current = { id, engine: new Engine(ort, sessions, cfg, indexer), styles: {} };
  }
  current.styles[voice] ??= current.engine.makeStyle(await getJSON(`${MODELS[id].base}voice_styles/${voice}.json`));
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
  async speak({ model, voice, text, lang, steps, speed }) {
    await load(model, voice);
    const wav = await current.engine.speak(text, { lang, steps, speed, style: current.styles[voice], onStep: (p) => postMessage({ type: 'step', p }) });
    return { wav, rate: current.engine.sampleRate };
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
