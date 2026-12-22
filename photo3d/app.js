import { Renderer, MOTIONS, EFFECTS, GRADES } from './renderer.js';
import { estimateDepth } from './depth.js';
import { exportVideo } from './export.js';

const $ = (id) => document.getElementById(id);
const el = {
  stage: $('stage'), viewport: $('viewport'), view: $('view'), picker: $('picker'), panel: $('panel'),
  file: $('file'), file2: $('file2'), busy: $('busy'), busyText: $('busyText'), busyBar: $('busyBar'), busySub: $('busySub'),
  toast: $('toast'), motions: $('motions'), effects: $('effects'), grades: $('grades'), fxCount: $('fxCount'), btnRandom: $('btnRandom'), amount: $('amount'), amountVal: $('amountVal'), depth: $('depth'), depthVal: $('depthVal'),
  duration: $('duration'), ratio: $('ratio'), quality: $('quality'), btnMake: $('btnMake'), btnDepth: $('btnDepth'),
  result: $('result'), resultVideo: $('resultVideo'), resultInfo: $('resultInfo'), btnShare: $('btnShare'), btnSave: $('btnSave'),
  btnResultClose: $('btnResultClose'),
};

const state = { motion: 'zoom', effects: new Set(), grade: 'none', amount: 0.55, image: null, playing: false, exporting: false, startTime: 0, resultUrl: null, resultFile: null };
let renderer;
try { renderer = new Renderer(el.view); } catch (e) { showError(e.message); }

// ---- UI 구성 ----
function chip(parent, id, name, onClick) {
  const b = document.createElement('button');
  b.className = 'chip'; b.textContent = name; b.dataset.id = id;
  b.onclick = onClick;
  parent.append(b);
  return b;
}
for (const m of MOTIONS) chip(el.motions, m.id, m.name, () => { state.motion = m.id; refreshChips(); state.startTime = performance.now(); });
chip(el.effects, 'none', '없음', () => { state.effects.clear(); refreshChips(); });
for (const f of EFFECTS) chip(el.effects, f.id, f.name, () => toggleEffect(f));
for (const g of GRADES) chip(el.grades, g.id, g.name, () => { state.grade = g.id; refreshChips(); });

// 효과는 같은 묶음(렌즈 / 공기 / 입자) 안에서는 하나만, 다른 묶음끼리는 함께
function toggleEffect(f) {
  if (state.effects.has(f.id)) state.effects.delete(f.id);
  else {
    for (const o of EFFECTS) if (o.group === f.group) state.effects.delete(o.id);
    state.effects.add(f.id);
  }
  refreshChips();
  state.startTime = performance.now();
}

function refreshChips() {
  el.motions.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.id === state.motion));
  el.effects.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active',
    c.dataset.id === 'none' ? state.effects.size === 0 : state.effects.has(c.dataset.id)));
  el.grades.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.id === state.grade));
  el.fxCount.textContent = state.effects.size || '';
}
refreshChips();

document.querySelectorAll('.tab').forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
  };
});

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
el.btnRandom.onclick = () => {
  state.motion = pick(MOTIONS).id;
  state.effects.clear();
  for (const group of ['lens', 'air', 'particle']) {
    if (Math.random() < 0.45) state.effects.add(pick(EFFECTS.filter((f) => f.group === group)).id);
  }
  state.grade = Math.random() < 0.7 ? pick(GRADES.slice(1)).id : 'none';
  refreshChips();
  state.startTime = performance.now();
  const names = [MOTIONS.find((m) => m.id === state.motion).name,
    ...EFFECTS.filter((f) => state.effects.has(f.id)).map((f) => f.name),
    ...(state.grade !== 'none' ? [GRADES.find((g) => g.id === state.grade).name] : [])];
  toast(names.join(' + '));
};
el.amount.oninput = () => { state.amount = el.amount.value / 100; el.amountVal.value = el.amount.value; };
el.depth.oninput = () => { el.depthVal.value = el.depth.value; renderer?.setStrength(el.depth.value / 100); };
el.ratio.onchange = layout;
el.duration.onchange = () => { state.startTime = performance.now(); };
el.btnDepth.onclick = () => {
  renderer.showDepth = !renderer.showDepth;
  el.btnDepth.setAttribute('aria-pressed', String(renderer.showDepth));
};
el.file.onchange = () => el.file.files[0] && openImage(el.file.files[0]);
el.file2.onchange = () => el.file2.files[0] && openImage(el.file2.files[0]);
el.btnMake.onclick = makeVideo;
el.btnResultClose.onclick = () => { el.result.hidden = true; el.resultVideo.pause(); };
el.btnShare.onclick = async () => {
  try { await navigator.share({ files: [state.resultFile] }); } catch (e) { if (e.name !== 'AbortError') toast('공유하지 못했어요.'); }
};

// 끌어다 놓기
for (const t of [el.stage]) {
  t.addEventListener('dragover', (e) => { e.preventDefault(); el.picker.classList.add('drag'); });
  t.addEventListener('dragleave', () => el.picker.classList.remove('drag'));
  t.addEventListener('drop', (e) => {
    e.preventDefault(); el.picker.classList.remove('drag');
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (f) openImage(f);
  });
}
window.addEventListener('resize', layout);

// ---- 사진 열기 → 깊이 분석 ----
async function openImage(file) {
  if (!renderer || state.exporting) return;
  el.file.value = ''; el.file2.value = '';
  busy('사진 불러오는 중…', 0);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { try { bmp = await loadViaImg(file); } catch { busy(null); toast('이 사진 형식은 열 수 없어요. JPG/PNG로 시도해 주세요.'); return; } }

  // 텍스처용(최대 2048px)과 AI 분석용(최대 768px) 두 크기로 준비
  const image = fitCanvas(bmp, Math.min(2048, renderer.maxTex));
  const small = fitCanvas(bmp, 768);
  bmp.close?.();

  busy('AI가 사진의 깊이를 분석하는 중…', 0, '처음 한 번은 AI 모델(약 25~50MB)을 받느라 시간이 걸려요');
  const depth = await estimateDepth(small, (p, total) => {
    if (p < 1) busy('AI 모델 받는 중…', p, total ? `${(total / 1048576).toFixed(0)}MB 중 ${Math.round(p * 100)}% · 다음부터는 바로 시작돼요` : '');
    else busy('AI가 사진의 깊이를 분석하는 중…', 1, '사진 크기와 기기 성능에 따라 몇 초~수십 초 걸려요');
  });
  renderer.setStrength(el.depth.value / 100);
  renderer.setScene(image, depth);
  state.image = image;
  busy(null);
  if (!depth.ai) toast('AI 깊이 분석을 못 해서 간단 모드로 만들었어요. (인터넷 연결을 확인해 보세요)');

  el.picker.hidden = true;
  el.viewport.hidden = false;
  el.panel.hidden = false;
  layout();
  state.startTime = performance.now();
  if (!state.playing) { state.playing = true; requestAnimationFrame(loop); }
}

function loadViaImg(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = rej;
    img.src = url;
  });
}

function fitCanvas(src, max) {
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const s = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// ---- 미리보기 ----
function outAspect() {
  const r = el.ratio.value;
  return r === 'orig' ? state.image.width / state.image.height : Number(r);
}

function layout() {
  if (!state.image || state.exporting) return;
  const a = outAspect();
  const box = el.stage.getBoundingClientRect();
  const maxW = box.width - 24, maxH = box.height - 16;
  let w = maxW, h = w / a;
  if (h > maxH) { h = maxH; w = h * a; }
  el.viewport.style.width = `${Math.floor(w)}px`;
  el.viewport.style.height = `${Math.floor(h)}px`;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  el.view.width = Math.round(w * dpr); el.view.height = Math.round(h * dpr);
}

function loop(now) {
  if (!state.exporting && state.image) {
    const dur = Number(el.duration.value) * 1000;
    const t = ((now - state.startTime) % dur) / dur;
    renderer.render(t, renderOpts(outAspect()));
  }
  requestAnimationFrame(loop);
}

function renderOpts(a) {
  return { motion: state.motion, amount: state.amount, outAspect: a, seconds: Number(el.duration.value), effects: state.effects, grade: state.grade };
}

// ---- 영상 만들기 ----
async function makeVideo() {
  if (!state.image || state.exporting) return;
  state.exporting = true;
  el.btnMake.disabled = true;
  const a = outAspect(), long = Number(el.quality.value);
  // 1080p = 짧은 변 1080 (9:16 → 1080x1920)
  let w, h;
  if (a >= 1) { h = long; w = h * a; } else { w = long; h = w / a; }
  w = Math.round(w / 2) * 2; h = Math.round(h / 2) * 2;
  const prev = [el.view.width, el.view.height];
  el.view.width = w; el.view.height = h;
  const seconds = Number(el.duration.value);
  busy('영상 만드는 중…', 0, `${w}×${h} · ${seconds}초`);
  try {
    const { blob, ext, mime } = await exportVideo(el.view, (t) => renderer.render(t, renderOpts(a)), seconds,
      (p) => busy('영상 만드는 중…', p, `${w}×${h} · ${seconds}초`));
    showResult(blob, ext, mime, `${w}×${h}`);
  } catch (e) {
    console.error(e);
    toast('영상을 만들지 못했어요: ' + (e.message || e));
  } finally {
    el.view.width = prev[0]; el.view.height = prev[1];
    state.exporting = false;
    el.btnMake.disabled = false;
    busy(null);
    layout();
  }
}

function showResult(blob, ext, mime, size) {
  if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
  state.resultUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const name = `3d-video-${stamp}.${ext}`;
  state.resultFile = new File([blob], name, { type: mime.split(';')[0] });
  el.resultVideo.src = state.resultUrl;
  el.btnSave.href = state.resultUrl;
  el.btnSave.download = name;
  el.resultInfo.textContent = `${ext.toUpperCase()} · ${(blob.size / 1048576).toFixed(1)}MB`;
  el.btnShare.hidden = !(navigator.canShare && navigator.canShare({ files: [state.resultFile] }));
  el.result.hidden = false;
  el.resultVideo.play().catch(() => {});
}

// ---- 공통 ----
function busy(text, p = 0, sub = '') {
  el.busy.hidden = !text;
  if (!text) return;
  el.busyText.textContent = text;
  el.busyBar.style.width = `${Math.round(p * 100)}%`;
  el.busySub.textContent = sub;
}

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 4000);
}

function showError(msg) {
  el.picker.innerHTML = `<b>실행할 수 없어요</b><span>${msg}</span>`;
}
