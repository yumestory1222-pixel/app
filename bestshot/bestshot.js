// 베스트샷: 동영상에서 잘 나온 장면을 골라 사진으로 저장합니다.
// 모든 분석은 브라우저 안에서 이루어지며 영상은 어디에도 업로드되지 않습니다.

const $ = (id) => document.getElementById(id);
const video = $('video');

const ANALYZE_W = 480;      // 분석용 프레임 가로 크기
const CHUNK = 2;            // 영상을 이 길이(초)씩 끊어서 구간마다 한 장 후보를 뽑음
const PER_CHUNK = 8;        // 구간마다 살펴볼 장면 수
const MAX_FRAMES = 400;     // 긴 영상은 구간당 장면 수를 줄여 이 수를 넘지 않게
const THUMB_W = 480;        // 결과 썸네일 크기
const FACE_W = 640;         // 얼굴 분석용 프레임 가로 크기
const SAME_SCENE = 0.2;     // 장면 거리가 이보다 작으면 같은 장면 (흐린/선명한 버전 비교용)
const NEAR_SAME = 0.16;     // 구도가 이보다 가까우면 사실상 같은 사진 → 둘 다 고르지 않음
const SAME_PERSON = 0.55;   // 얼굴 특징 거리가 이보다 작으면 같은 사람
const REPEAT_PENALTY = 0.3; // 이미 고른 사람만 나오는 사진은 한 번 나올 때마다 점수에 곱함

// claude.ai 링크 안인지 (저장 방식과 얼굴 인식 파일 위치가 다름)
const inClaude = !!window.claude?.use;
const FACE_VER = '1.7.14';
const FACE_BASE = window.BESTSHOT_FACE_BASE || (inClaude ? '.' : `https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${FACE_VER}`);

const state = {
  file: null,
  url: null,
  count: 6,
  shots: [],        // { t, score, parts, thumb, full, manual }
  cancelled: false,
  fps: 30,
};

let faceapi = null;
let faceFailed = false;
let faceLoading = null;

/* ---------- 화면 전환 ---------- */
function show(step) {
  for (const id of ['stepPick', 'stepWork', 'stepResult']) $(id).hidden = id !== step;
  window.scrollTo({ top: 0 });
}
function progress(title, done, total, sub = '') {
  $('workTitle').textContent = title;
  $('barFill').style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
  $('workSub').textContent = sub;
}
let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}
const fmtTime = (t) => {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
};

/* ---------- 영상 다루기 ---------- */
function waitEvent(el, ev, ms = 8000) {
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); el.removeEventListener(ev, done); el.removeEventListener('error', fail); resolve(); };
    const fail = () => { clearTimeout(timer); el.removeEventListener(ev, done); el.removeEventListener('error', fail); reject(new Error('video error')); };
    const timer = setTimeout(done, ms); // 이벤트가 안 와도 멈추지 않게
    el.addEventListener(ev, done);
    el.addEventListener('error', fail);
  });
}

async function seek(t) {
  t = Math.max(0, Math.min(t, video.duration - 0.001));
  if (Math.abs(video.currentTime - t) < 1e-4) return;
  const p = waitEvent(video, 'seeked', 5000);
  video.currentTime = t;
  await p;
}

async function openVideo(file) {
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(file);
  video.src = state.url;
  video.load();
  await waitEvent(video, 'loadeddata', 15000);
  if (!video.videoWidth || !isFinite(video.duration)) {
    // 일부 브라우저는 duration을 늦게 알려 줌
    await waitEvent(video, 'durationchange', 3000);
  }
  if (!video.videoWidth) throw new Error('이 브라우저에서 열 수 없는 영상 형식이에요.');
  // iOS 사파리는 한 번 재생해야 seek한 프레임을 그려 줌
  try { await video.play(); } catch { /* 무시 */ }
  video.pause();
}

/* ---------- 프레임 품질 측정 ---------- */
const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });

function grabFrame(w = ANALYZE_W) {
  const h = Math.round((w * video.videoHeight) / video.videoWidth);
  if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
  wctx.drawImage(video, 0, 0, w, h);
  return wctx.getImageData(0, 0, w, h);
}

function measure(img) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const g = new Float32Array(n);
  let sum = 0, dark = 0, bright = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const y = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    g[i] = y; sum += y;
    if (y < 0.03) dark++; else if (y > 0.97) bright++;
  }
  const mean = sum / n;

  // 선명도: 라플라시안 분산 / 대비: 밝기 표준편차
  let ls = 0, ls2 = 0, cnt = 0, v2 = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      ls += lap; ls2 += lap * lap; cnt++;
      const d = g[i] - mean; v2 += d * d;
    }
  }
  const lapVar = ls2 / cnt - (ls / cnt) ** 2;
  const std = Math.sqrt(v2 / cnt);

  // 8x8 축소본: 프레임 간 움직임과 비슷한 장면 판별에 사용
  const tiny = new Float32Array(64);
  for (let ty = 0; ty < 8; ty++) {
    for (let tx = 0; tx < 8; tx++) {
      let s = 0, c = 0;
      const y0 = Math.floor((ty * h) / 8), y1 = Math.floor(((ty + 1) * h) / 8);
      const x0 = Math.floor((tx * w) / 8), x1 = Math.floor(((tx + 1) * w) / 8);
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += g[y * w + x]; c++; }
      tiny[ty * 8 + tx] = s / c;
    }
  }

  // 장면 모습: 16x16 밝기 구조(밝기·대비 정규화)와 4x4 색 평균. 비슷한 장면을 가려내는 데 씀
  const G = 16, struct = new Float32Array(G * G), color = new Float32Array(48);
  for (let by = 0; by < G; by++) {
    for (let bx = 0; bx < G; bx++) {
      let s = 0, c = 0;
      const y0 = Math.floor((by * h) / G), y1 = Math.floor(((by + 1) * h) / G);
      const x0 = Math.floor((bx * w) / G), x1 = Math.floor(((bx + 1) * w) / G);
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += g[y * w + x]; c++; }
      struct[by * G + bx] = s / c;
    }
  }
  let sm = 0; for (const v of struct) sm += v; sm /= struct.length;
  let sv = 0; for (const v of struct) sv += (v - sm) ** 2; const sd = Math.sqrt(sv / struct.length) || 1;
  for (let i = 0; i < struct.length; i++) struct[i] = (struct[i] - sm) / Math.max(sd, 0.03);
  for (let cy = 0; cy < 4; cy++) {
    for (let cx = 0; cx < 4; cx++) {
      let r = 0, gg = 0, b = 0, c = 0;
      const y0 = Math.floor((cy * h) / 4), y1 = Math.floor(((cy + 1) * h) / 4);
      const x0 = Math.floor((cx * w) / 4), x1 = Math.floor(((cx + 1) * w) / 4);
      for (let y = y0; y < y1; y += 4) for (let x = x0; x < x1; x += 4) { const q = (y * w + x) * 4; r += data[q]; gg += data[q + 1]; b += data[q + 2]; c++; }
      const k = (cy * 4 + cx) * 3;
      color[k] = r / c / 255; color[k + 1] = gg / c / 255; color[k + 2] = b / c / 255;
    }
  }

  // 노출: 너무 어둡거나 밝으면 감점. 하얗게 날아간 부분은 크게, 검은 그림자는 조금만 감점
  let exposure = 1 - Math.min(1, Math.abs(mean - 0.48) / 0.5);
  exposure *= 1 - Math.min(1, (bright / n) * 2);
  exposure *= 1 - Math.min(0.4, (dark / n) * 0.5);
  return { sharp: Math.log(1 + lapVar * 1e4), contrast: Math.min(1, std / 0.22), exposure, tiny, struct, color };
}

const tinyDiff = (a, b) => {
  let s = 0;
  for (let i = 0; i < 64; i++) s += Math.abs(a[i] - b[i]);
  return s / 64;
};

// 두 장면이 얼마나 다른지 (0 = 같음, 1 이상 = 전혀 다름)
// 손떨림·살짝 패닝은 같은 장면으로 보도록 1칸씩 어긋나게 맞춰 본 값 중 가장 작은 값을 씀
function sceneDist(a, b) {
  const G = 16;
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      let s = 0, c = 0;
      for (let y = Math.max(0, dy); y < G + Math.min(0, dy); y++) {
        for (let x = Math.max(0, dx); x < G + Math.min(0, dx); x++) {
          s += Math.abs(a.struct[y * G + x] - b.struct[(y - dy) * G + (x - dx)]); c++;
        }
      }
      best = Math.min(best, s / c);
    }
  }
  let cd = 0;
  for (let i = 0; i < 48; i++) cd += Math.abs(a.color[i] - b.color[i]);
  return 0.6 * (best / 1.1) + 0.4 * Math.min(1, (cd / 48) * 5);
}

/* ---------- 얼굴 (눈 뜸 / 미소 / 같은 사람인지) ---------- */
function loadFaces() {
  faceLoading ??= loadFacesOnce();
  return faceLoading;
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = src; el.onload = res; el.onerror = () => rej(new Error('script ' + src));
    document.head.appendChild(el);
  });
}
async function loadFacesOnce() {
  try {
    if (!window.faceapi) await loadScript(`${FACE_BASE}/dist/face-api.js`);
    const fa = window.faceapi;
    try { await fa.tf.setBackend('webgl'); } catch { /* 기본 백엔드 사용 */ }
    await fa.tf.ready();
    const m = `${FACE_BASE}/model`;
    await Promise.all([
      fa.nets.tinyFaceDetector.loadFromUri(m),
      fa.nets.faceLandmark68Net.loadFromUri(m),
      fa.nets.faceExpressionNet.loadFromUri(m),
      fa.nets.faceRecognitionNet.loadFromUri(m),
    ]);
    faceapi = fa;
  } catch (e) {
    console.warn('얼굴 인식을 불러오지 못했어요', e);
    faceFailed = true;
  }
  return faceapi;
}

const faceCanvas = document.createElement('canvas');
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 눈 세로/가로 비율 (뜬 눈 약 0.3, 감은 눈 0.15 이하)
const eyeRatio = (p) => (dist2(p[1], p[5]) + dist2(p[2], p[4])) / (2 * dist2(p[0], p[3]));

async function faceInfo() {
  if (!faceapi) return null;
  const w = Math.min(FACE_W, video.videoWidth);
  faceCanvas.width = w;
  faceCanvas.height = Math.round((w * video.videoHeight) / video.videoWidth);
  faceCanvas.getContext('2d').drawImage(video, 0, 0, faceCanvas.width, faceCanvas.height);
  let res;
  try {
    res = await faceapi
      .detectAllFaces(faceCanvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 }))
      .withFaceLandmarks().withFaceExpressions().withFaceDescriptors();
  } catch (e) { console.warn(e); return null; }
  const area = faceCanvas.width * faceCanvas.height;
  const faces = res
    .map((r) => {
      const pts = r.landmarks.positions;
      const ear = (eyeRatio(pts.slice(36, 42)) + eyeRatio(pts.slice(42, 48))) / 2;
      return {
        eyes: Math.max(0, Math.min(1, (ear - 0.17) / 0.09)),
        smile: r.expressions.happy ?? 0,
        size: r.detection.box.area / area,
        desc: r.descriptor,
      };
    })
    .filter((f) => f.size > 0.0015); // 너무 작은 얼굴(배경 사람)은 무시
  if (!faces.length) return { faces: 0, score: 0, eyes: 0, smile: 0, people: [] };
  let total = 0, wsum = 0;
  for (const f of faces) {
    // 눈 감은 얼굴은 크게 감점
    const sc = (f.eyes < 0.4 ? f.eyes * 0.4 : f.eyes) * 0.75 + Math.min(1, f.smile * 1.2) * 0.25;
    total += sc * f.size; wsum += f.size;
  }
  return {
    faces: faces.length,
    score: total / wsum,
    eyes: Math.min(...faces.map((f) => f.eyes)),
    smile: faces.reduce((a, f) => a + f.smile, 0) / faces.length,
    people: faces.map((f) => f.desc),
  };
}

const descDist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

/* ---------- 분석 ---------- */
async function analyze(file) {
  state.cancelled = false;
  state.shots = [];
  show('stepWork');
  progress('영상 여는 중…', 0, 1);

  await openVideo(file);
  const dur = video.duration;
  const useFace = $('faceMode').checked;
  if (useFace) {
    progress('얼굴 인식 준비 중…', 0, 1, '처음 한 번만 받아요');
    await loadFaces();
  }

  // 1) 2초씩 구간 나누기 (마지막 자투리가 0.7초보다 짧으면 앞 구간에 붙임)
  const chunks = [];
  for (let a = 0; a < dur - 0.05; a += CHUNK) chunks.push({ a, b: Math.min(dur, a + CHUNK) });
  if (chunks.length > 1 && chunks.at(-1).b - chunks.at(-1).a < 0.7) { chunks.at(-2).b = chunks.at(-1).b; chunks.pop(); }
  const per = Math.max(3, Math.min(PER_CHUNK, Math.floor(MAX_FRAMES / chunks.length)));

  // 2) 구간마다 장면 몇 개씩 품질 측정
  const samples = [];
  let done = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const c = chunks[ci];
    c.samples = [];
    for (let k = 0; k < per; k++) {
      if (state.cancelled) return;
      await seek(c.a + ((k + 0.5) * (c.b - c.a)) / per);
      const m = measure(grabFrame());
      m.t = video.currentTime;
      m.chunk = ci;
      c.samples.push(m);
      samples.push(m);
      if (++done % 4 === 0) progress('구간별로 살펴보는 중…', done, chunks.length * per, `${ci + 1} / ${chunks.length} 구간 (2초씩)`);
    }
  }

  // 움직임: 앞뒤 장면과 얼마나 다른지 (많이 흔들리면 흐릿할 가능성)
  samples.forEach((s, i) => {
    const d = [samples[i - 1], samples[i + 1]].filter(Boolean).map((o) => tinyDiff(s.tiny, o.tiny));
    s.motion = d.length ? Math.max(...d) : 0;
  });
  const mv = samples.map((s) => s.motion), mlo = Math.min(...mv), mhi = Math.max(...mv);
  samples.forEach((s) => { s.steady = mhi - mlo > 1e-9 ? 1 - (s.motion - mlo) / (mhi - mlo) : 1; });

  // 선명도는 찍힌 내용에 따라 크게 달라서(무늬가 많으면 높게 나옴) 두 가지를 섞음
  //  - 순위: 영상 전체에서 몇 번째로 선명한지
  //  - 같은 장면 대비: 모습이 비슷한 장면 중 가장 선명한 것과 비교 (흔들려 흐려진 장면을 잡아냄)
  const order = samples.map((s, i) => i).sort((a, b) => samples[a].sharp - samples[b].sharp);
  order.forEach((idx, r) => { samples[idx].sharpRank = samples.length > 1 ? r / (samples.length - 1) : 1; });
  for (let i = 0; i < samples.length; i++) {
    if (i % 20 === 0) { progress('장면끼리 비교하는 중…', i, samples.length); await new Promise((r) => setTimeout(r)); }
    const s = samples[i];
    let m = s.sharp;
    for (const o of samples) if (o.sharp > m && sceneDist(s, o) < SAME_SCENE) m = o.sharp;
    s.sharpRel = Math.exp(s.sharp - m); // 1 = 이 장면에서 가장 선명
    s.sharpN = 0.5 * s.sharpRank + 0.5 * s.sharpRel;
    s.quality = 0.5 * s.sharpN + 0.2 * s.exposure + 0.1 * s.contrast + 0.2 * s.steady;
  }

  // 3) 구간마다 후보 고르기: 어둡거나 흐린 장면은 빼고, 품질 상위 2장은 얼굴까지 확인
  const topQ = Math.max(...samples.map((s) => s.quality));
  const maxExp = Math.max(...samples.map((s) => s.exposure));
  // 노출은 '원래 어두운 장소'도 있어서 아주 어두운(또는 하얗게 날아간) 장면만 뺌
  const ok = (s) => s.quality >= topQ * 0.5 && s.exposure >= Math.min(0.2, maxExp * 0.5) && s.sharpRel >= 0.3;
  const shortlist = [];
  for (const c of chunks) {
    c.cands = c.samples.filter(ok).sort((x, y) => y.quality - x.quality).slice(0, faceapi ? 2 : 1);
    shortlist.push(...c.cands);
  }
  if (faceapi) {
    for (let i = 0; i < shortlist.length; i++) {
      if (state.cancelled) return;
      progress('얼굴 확인 중…', i, shortlist.length, `${i + 1} / ${shortlist.length}`);
      await seek(shortlist[i].t);
      shortlist[i].face = await faceInfo();
    }
  }
  const withFaces = shortlist.filter((s) => s.face?.faces > 0).length;
  const people = !!faceapi && shortlist.length > 0 && withFaces / shortlist.length > 0.25;
  for (const s of shortlist) {
    s.score = people ? 0.6 * s.quality + 0.4 * (s.face?.score ?? 0) : s.quality;
    s.parts = { sharp: s.sharpN, exposure: s.exposure, steady: s.steady };
  }
  const reps = chunks.map((c) => c.cands.sort((x, y) => y.score - x.score)[0]).filter(Boolean);
  const skipped = chunks.length - reps.length;

  // 4) 구간 대표들 중에서 겹치지 않게 고르기
  //  - 구도: 이미 고른 사진과 사실상 같은 구도면 고르지 않음, 다를수록 가산
  //  - 사람: 새로운 사람이 나오면 우선, 이미 고른 사람만 나오면 나온 횟수만큼 감점
  const want = Math.min(state.count, reps.length);
  const picks = [];
  const persons = []; // { desc, count }
  const findPerson = (d) => persons.find((p) => descDist(p.desc, d) < SAME_PERSON);
  let repeats = 0; // 이미 나온 사람이 절반 이상인 사진 수
  let typical = 0.3;
  if (reps.length > 1) {
    const ds = [];
    for (let i = 0; i < reps.length; i++) for (let j = i + 1; j < reps.length; j++) ds.push(sceneDist(reps[i], reps[j]));
    ds.sort((x, y) => x - y);
    typical = Math.max(0.15, ds[Math.floor(ds.length / 2)]);
  }
  const topS = Math.max(...reps.map((r) => r.score), 1e-6);
  while (picks.length < want) {
    let best = null, bestV = -1;
    for (const c of reps) {
      if (picks.includes(c)) continue;
      const d = picks.length ? Math.min(...picks.map((p) => sceneDist(c, p))) : typical;
      if (d < NEAR_SAME) continue;
      let personF = 1;
      const ppl = c.face?.people || [];
      if (ppl.length && persons.length) {
        const seen = ppl.map(findPerson);
        if (seen.every(Boolean)) personF = REPEAT_PENALTY ** Math.min(...seen.map((p) => p.count));
        else personF = 0.6 + 0.4 * (seen.filter((x) => !x).length / ppl.length);
      } else if (!ppl.length && people) {
        personF = 0.7; // 인물 영상에서 사람 없는 장면은 조금 뒤로
      }
      const v = (c.score / topS) ** 2 * Math.min(1, d / typical) * personF;
      if (v > bestV) { bestV = v; best = c; }
    }
    if (!best) break;
    picks.push(best);
    const bp = best.face?.people || [];
    if (bp.length && bp.filter(findPerson).length >= bp.length / 2) repeats++;
    for (const d of bp) {
      const p = findPerson(d);
      if (p) p.count++; else persons.push({ desc: d, count: 1 });
    }
  }

  // 5) 고른 장면 주변을 프레임 단위로 다시 살펴 가장 선명한 프레임으로 교체
  const fine = 1 / state.fps;
  const span = Math.min(CHUNK / per / 2, 0.2);
  for (let k = 0; k < picks.length; k++) {
    if (state.cancelled) return;
    progress('가장 선명한 프레임 찾는 중…', k, picks.length, `${k + 1} / ${picks.length}`);
    const p = picks[k];
    const c = chunks[p.chunk];
    let best = { t: p.t, sharp: p.sharp };
    for (let t = p.t - span; t <= p.t + span + 1e-6; t += fine) {
      if (t < c.a || t > c.b || Math.abs(t - p.t) < fine / 2) continue;
      await seek(t);
      const m = measure(grabFrame());
      if (m.sharp > best.sharp && m.exposure > p.exposure - 0.1 && sceneDist(m, p) < 0.06) best = { t: video.currentTime, sharp: m.sharp };
    }
    p.t = best.t;
  }

  picks.sort((a, b) => b.score - a.score);
  for (let k = 0; k < picks.length; k++) {
    if (state.cancelled) return;
    progress('사진 만드는 중…', k, picks.length);
    await seek(picks[k].t);
    picks[k].thumb = await renderBlobURL(THUMB_W, 0.85);
  }

  state.shots = picks.map((p) => ({ t: p.t, score: p.score, parts: p.parts, face: p.face, thumb: p.thumb, full: null }));
  const msg = [`${fmtTime(dur)} 영상을 2초씩 ${chunks.length}개 구간으로 나눠 확인했어요.`];
  if (skipped) msg.push(`흐리거나 어두운 구간 ${skipped}개는 뺐어요.`);
  if (picks.length < state.count) msg.push(`구도가 겹치지 않는 장면이 ${picks.length}개라 ${picks.length}장만 골랐어요.`);
  if (people) {
    msg.push(`등장한 사람 약 ${persons.length}명, 같은 사람이 반복되지 않게 골랐어요.`);
    if (repeats) msg.push(`(다른 사람이 나오는 장면이 모자라 ${repeats}장은 이미 나온 사람이 다른 구도로 나와요)`);
  } else if (useFace && faceFailed) msg.push('(얼굴 인식을 불러오지 못해 구도로만 골랐어요)');
  $('resultInfo').textContent = msg.join(' ');
  renderResults();
  show('stepResult');
  $('player').src = state.url;
}

/* ---------- 이미지 만들기 ---------- */
function renderBlobURL(w, quality = 0.95) {
  const c = document.createElement('canvas');
  const vw = video.videoWidth, vh = video.videoHeight;
  const scale = w ? Math.min(1, w / vw) : 1;
  c.width = Math.round(vw * scale);
  c.height = Math.round(vh * scale);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(URL.createObjectURL(b)), 'image/jpeg', quality));
}

async function fullImage(shot) {
  if (!shot.full) {
    await seek(shot.t);
    shot.full = await renderBlobURL(0, 0.95);
  }
  return shot.full;
}

function fileName(shot) {
  const base = (state.file?.name || 'video').replace(/\.[^.]+$/, '').replace(/[^\w가-힣-]+/g, '_');
  const ms = Math.round(shot.t * 1000).toString().padStart(6, '0');
  return `bestshot_${base}_${ms}.jpg`;
}

async function toFile(shot) {
  const url = await fullImage(shot);
  const blob = await (await fetch(url)).blob();
  return new File([blob], fileName(shot), { type: 'image/jpeg' });
}

// claude.ai 링크 안에서는 일반 다운로드가 막혀 있어 전용 저장 기능을 씀
const claudeDownloads = inClaude ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);

async function saveBlob(blob, name) {
  const dl = await claudeDownloads;
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); return true; }
    catch (e) { if (e?.code !== 'declined') toast('저장하지 못했어요. 브라우저에서 열어 다시 해 보세요.'); return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

const canShareFiles = (files) => !!(navigator.canShare && navigator.canShare({ files }));

/* ---------- 결과 화면 ---------- */
function renderResults() {
  const grid = $('grid');
  grid.innerHTML = '';
  grid.style.setProperty('--ar', `${video.videoWidth}/${video.videoHeight}`);
  state.shots.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'shot';
    b.innerHTML = `<img alt="${i + 1}번째 베스트샷" src="${s.thumb}"><span class="rank">${s.manual ? '직접' : i + 1}</span>` +
      `<span class="time">${fmtTime(s.t)}</span>`;
    b.onclick = () => openViewer(i);
    grid.appendChild(b);
  });
  $('resultCount').textContent = `${state.shots.length}장`;
  $('btnAll').disabled = !state.shots.length;
}

let current = -1;
async function openViewer(i) {
  current = i;
  const s = state.shots[i];
  $('viewer').hidden = false;
  $('viewerTitle').textContent = s.manual ? `직접 고른 장면 · ${fmtTime(s.t)}` : `${i + 1}위 · ${fmtTime(s.t)}`;
  const p = s.parts;
  const pct = (v) => `${Math.round(v * 100)}`;
  $('viewerScore').textContent = p
    ? `선명도 ${pct(p.sharp)} · 노출 ${pct(p.exposure)} · 안정 ${pct(p.steady)}` +
      (s.face?.faces ? ` · 얼굴 ${s.face.faces} · 눈 뜸 ${pct(s.face.eyes)} · 미소 ${pct(s.face.smile)}` : '')
    : '';
  const img = $('viewerImg');
  img.src = s.thumb;
  $('viewerLoading').hidden = !!s.full;
  const full = await fullImage(s);
  if (current === i) { img.src = full; $('viewerLoading').hidden = true; }
}

$('btnClose').onclick = () => { $('viewer').hidden = true; current = -1; };
$('btnSave').onclick = async () => {
  const f = await toFile(state.shots[current]);
  if (await saveBlob(f, f.name)) toast('저장했어요');
};
$('btnShare').onclick = async () => {
  const s = state.shots[current];
  const f = await toFile(s);
  if (canShareFiles([f])) {
    try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (await saveBlob(f, f.name)) toast('공유를 쓸 수 없어 저장했어요');
};
$('btnRemove').onclick = () => {
  state.shots.splice(current, 1);
  $('viewer').hidden = true;
  renderResults();
};

$('btnAll').onclick = async () => {
  const btn = $('btnAll');
  btn.disabled = true;
  const label = btn.textContent;
  try {
    const files = [];
    for (let i = 0; i < state.shots.length; i++) {
      btn.textContent = `준비 중 ${i + 1}/${state.shots.length}`;
      files.push(await toFile(state.shots[i]));
    }
    // 휴대폰에서는 공유 시트로 한 번에 사진 앱에 저장할 수 있음
    const mobile = matchMedia('(pointer: coarse)').matches;
    if (mobile && canShareFiles(files)) {
      try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    let saved = 0;
    for (let i = 0; i < files.length; i++) {
      btn.textContent = `저장 중 ${i + 1}/${files.length}`;
      if (await saveBlob(files[i], files[i].name)) saved++;
      if (!inClaude) await new Promise((r) => setTimeout(r, 350)); // 연속 다운로드 차단 방지
    }
    toast(`${saved}장 저장했어요`);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
};

/* ---------- 직접 고르기 ---------- */
const player = $('player');
document.querySelectorAll('[data-step]').forEach((b) => {
  b.onclick = () => {
    player.pause();
    player.currentTime = Math.max(0, Math.min(player.duration, player.currentTime + Number(b.dataset.step) / state.fps));
  };
});
$('btnAdd').onclick = async () => {
  player.pause();
  const t = player.currentTime;
  await seek(t);
  const thumb = await renderBlobURL(THUMB_W, 0.85);
  state.shots.push({ t, score: 0, parts: null, thumb, full: null, manual: true });
  renderResults();
  toast('추가했어요');
};

/* ---------- 시작 ---------- */
async function start(file) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(file.name)) {
    toast('동영상 파일을 골라 주세요');
    return;
  }
  state.file = file;
  try {
    await analyze(file);
  } catch (e) {
    console.error(e);
    show('stepPick');
    toast(e.message?.startsWith('이 브라우저') ? e.message : '영상을 열지 못했어요. 다른 영상으로 해 보세요.');
  }
}

$('file').onchange = (e) => { start(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => start(e.dataTransfer.files[0]));

$('countSeg').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.count = Number(b.dataset.v);
  for (const x of $('countSeg').children) x.classList.toggle('on', x === b);
};
$('btnCancel').onclick = () => { state.cancelled = true; show('stepPick'); };
$('btnRestart').onclick = () => {
  for (const s of state.shots) { URL.revokeObjectURL(s.thumb); if (s.full) URL.revokeObjectURL(s.full); }
  state.shots = [];
  $('manual').open = false;
  show('stepPick');
};
// 얼굴 인식 파일은 미리 받아 두면 분석이 빨리 시작됨
if ($('faceMode').checked) setTimeout(() => loadFaces(), 1500);
