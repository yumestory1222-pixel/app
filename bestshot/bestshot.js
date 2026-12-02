// 베스트샷: 동영상에서 잘 나온 장면을 골라 사진으로 저장합니다.
// 모든 분석은 브라우저 안에서 이루어지며 영상은 어디에도 업로드되지 않습니다.

const $ = (id) => document.getElementById(id);
const video = $('video');

const ANALYZE_W = 480;      // 분석용 프레임 가로 크기
const MAX_SAMPLES = 300;    // 최대 샘플 수
const MIN_STEP = 1 / 15;    // 샘플 간격 하한(초)
const THUMB_W = 480;        // 결과 썸네일 크기

const MP_VER = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const state = {
  file: null,
  url: null,
  count: 6,
  shots: [],        // { t, score, parts, thumb, full, manual }
  cancelled: false,
  fps: 30,
};

let landmarker = null;
let landmarkerFailed = false;
let landmarkerLoading = null;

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

  const clip = (dark + bright) / n;
  let exposure = 1 - Math.min(1, Math.abs(mean - 0.5) / 0.42);
  exposure *= 1 - Math.min(1, clip * 2.5);
  return { sharp: Math.log(1 + lapVar * 1e4), contrast: Math.min(1, std / 0.22), exposure, tiny };
}

const tinyDiff = (a, b) => {
  let s = 0;
  for (let i = 0; i < 64; i++) s += Math.abs(a[i] - b[i]);
  return s / 64;
};

/* ---------- 얼굴(눈 뜸/미소) ---------- */
function loadLandmarker() {
  landmarkerLoading ??= loadLandmarkerOnce();
  return landmarkerLoading;
}
async function loadLandmarkerOnce() {
  try {
    const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: FACE_MODEL, delegate },
      runningMode: 'IMAGE', numFaces: 5, outputFaceBlendshapes: true,
    });
    try { landmarker = await vision.FaceLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch { landmarker = await vision.FaceLandmarker.createFromOptions(fileset, opts('CPU')); }
  } catch (e) {
    console.warn('얼굴 인식을 불러오지 못했어요', e);
    landmarkerFailed = true;
  }
  return landmarker;
}

function faceScore() {
  if (!landmarker) return null;
  let res;
  try { res = landmarker.detect(work); } catch { return null; }
  const faces = res.faceBlendshapes || [];
  if (!faces.length) return { faces: 0, score: 0, eyes: 0, smile: 0 };
  let total = 0, wsum = 0, eyesMin = 1, smileAvg = 0;
  faces.forEach((bs, i) => {
    const c = Object.fromEntries(bs.categories.map((k) => [k.categoryName, k.score]));
    const eyes = 1 - Math.max(c.eyeBlinkLeft ?? 0, c.eyeBlinkRight ?? 0);
    const smile = ((c.mouthSmileLeft ?? 0) + (c.mouthSmileRight ?? 0)) / 2;
    const lm = res.faceLandmarks[i] || [];
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (const p of lm) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const size = Math.max(0.02, (x1 - x0) * (y1 - y0));
    // 눈 감은 얼굴은 크게 감점
    const s = (eyes < 0.45 ? eyes * 0.5 : eyes) * 0.75 + Math.min(1, smile * 1.3) * 0.25;
    total += s * size; wsum += size;
    eyesMin = Math.min(eyesMin, eyes);
    smileAvg += smile / faces.length;
  });
  return { faces: faces.length, score: total / wsum, eyes: eyesMin, smile: smileAvg };
}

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
    await loadLandmarker();
  }

  const step = Math.max(MIN_STEP, dur / MAX_SAMPLES);
  const times = [];
  for (let t = Math.min(0.05, dur / 2); t < dur - 0.02; t += step) times.push(t);
  if (!times.length) times.push(dur / 2);

  const samples = [];
  for (let i = 0; i < times.length; i++) {
    if (state.cancelled) return;
    await seek(times[i]);
    const m = measure(grabFrame());
    m.t = video.currentTime;
    m.face = useFace ? faceScore() : null;
    samples.push(m);
    if (i % 3 === 0) progress('장면 분석 중…', i + 1, times.length, `${i + 1} / ${times.length} 장면`);
  }

  // 움직임: 앞뒤 장면과 얼마나 다른지 (많이 흔들리면 흐릿할 가능성)
  samples.forEach((s, i) => {
    const a = samples[i - 1], b = samples[i + 1];
    const d = [a, b].filter(Boolean).map((o) => tinyDiff(s.tiny, o.tiny));
    s.motion = d.length ? Math.max(...d) : 0;
  });

  // 영상 안에서 상대 비교로 정규화
  const norm = (key) => {
    const v = samples.map((s) => s[key]);
    const lo = Math.min(...v), hi = Math.max(...v);
    samples.forEach((s) => { s[key + 'N'] = hi - lo > 1e-9 ? (s[key] - lo) / (hi - lo) : 1; });
  };
  norm('sharp'); norm('motion');

  const faceFrames = samples.filter((s) => s.face && s.face.faces > 0).length;
  const people = useFace && landmarker && faceFrames / samples.length > 0.25;
  for (const s of samples) {
    s.parts = {
      sharp: s.sharpN,
      exposure: s.exposure,
      contrast: s.contrast,
      steady: 1 - s.motionN,
      face: people ? (s.face ? s.face.score : 0) : null,
    };
    s.score = people
      ? 0.35 * s.sharpN + 0.15 * s.exposure + 0.05 * s.contrast + 0.1 * (1 - s.motionN) + 0.35 * s.parts.face
      : 0.5 * s.sharpN + 0.2 * s.exposure + 0.1 * s.contrast + 0.2 * (1 - s.motionN);
  }

  // 점수 순으로 고르되, 시간·모습이 비슷한 장면은 건너뜀
  const want = Math.min(state.count, samples.length);
  const sorted = [...samples].sort((a, b) => b.score - a.score);
  // 품질 하한을 먼저 지키고, 모자라면 비슷한 장면 기준을 완화한 뒤 마지막에 품질 하한을 낮춤
  const top = sorted[0].score;
  const baseGap = Math.max(0.4, dur / (want * 2.5));
  const rounds = [
    [0.8, 1, 1], [0.8, 0.5, 0.5], [0.8, 0.2, 0.2],
    [0.6, 0.5, 0.5], [0.6, 0.15, 0.1], [0, 0.1, 0],
  ];
  const picks = [];
  for (const [floor, gapK, simK] of rounds) {
    for (const s of sorted) {
      if (picks.length >= want || s.score < top * floor) break;
      if (picks.includes(s)) continue;
      const close = picks.some((p) => Math.abs(p.t - s.t) < baseGap * gapK || tinyDiff(p.tiny, s.tiny) < 0.012 * simK);
      if (!close) picks.push(s);
    }
    if (picks.length >= want) break;
  }

  // 고른 장면 주변을 프레임 단위로 다시 살펴 가장 선명한 프레임으로 교체
  const fine = 1 / state.fps;
  const span = Math.min(step / 2, 0.25);
  for (let k = 0; k < picks.length; k++) {
    if (state.cancelled) return;
    progress('가장 선명한 프레임 찾는 중…', k, picks.length, `${k + 1} / ${picks.length}`);
    const p = picks[k];
    let best = { t: p.t, sharp: p.sharp };
    if (span >= fine) {
      for (let t = p.t - span; t <= p.t + span + 1e-6; t += fine) {
        if (t < 0 || t > dur || Math.abs(t - p.t) < fine / 2) continue;
        await seek(t);
        const m = measure(grabFrame());
        // 노출이 비슷하게 유지될 때만 교체
        if (m.sharp > best.sharp && m.exposure > p.exposure - 0.1) best = { t: video.currentTime, sharp: m.sharp };
      }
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
  $('resultInfo').textContent =
    `${fmtTime(dur)} 길이 영상에서 ${samples.length}개 장면을 살펴봤어요.` +
    (people ? ' 인물 영상이라 눈 뜬 얼굴을 우선했어요.' : useFace && landmarkerFailed ? ' (얼굴 인식을 불러오지 못해 선명도로만 골랐어요)' : '');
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
const inClaude = !!window.claude?.use;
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
      (p.face != null && s.face?.faces ? ` · 눈 뜸 ${pct(s.face.eyes)} · 미소 ${pct(s.face.smile)}` : '')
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
// claude.ai 링크에서는 얼굴 인식 모델을 받을 수 없어 옵션을 숨김
if (inClaude) {
  $('faceMode').checked = false;
  $('faceMode').closest('.opt').hidden = true;
  landmarkerFailed = true;
  landmarkerLoading = Promise.resolve(null);
} else if ($('faceMode').checked) {
  // 얼굴 인식 모델은 미리 받아 두면 분석이 빨리 시작됨
  setTimeout(() => loadLandmarker(), 1500);
}
