// 화면 흐름: 이미지 열기 → 편집(영역/지우개/펜) → 윤곽 분석 → 3D 미리보기 → STEP/IGES 받기
import { analyze } from './pipeline.js';
import { brepToStep } from './step.js';
import { brepToIges } from './iges.js';
import { createViewer } from './preview.js';
import { drawSample } from './samples.js';

const $ = id => document.getElementById(id);
const MAX_SIDE = 1400;

const work = document.createElement('canvas');      // 편집 중인 이미지
const wctx = work.getContext('2d', { willReadFrequently: true });
const c2d = $('c2d'), ctx = c2d.getContext('2d');
const overlay = document.createElement('canvas');   // 재료 영역 색칠
let orig = null;          // 처음 이미지(ImageData)
let crop = null;          // {x0,y0,x1,y1}
let undoStack = [];
let tool = 'none';
let result = null;
let viewer = null;
let firstShow = true;

// ── 이미지 열기 ──
function loadImageSource(src) {
  const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  work.width = w; work.height = h;
  wctx.fillStyle = '#fff'; wctx.fillRect(0, 0, w, h);
  wctx.drawImage(src, 0, 0, w, h);
  orig = wctx.getImageData(0, 0, w, h);
  crop = null; undoStack = []; firstShow = true;
  c2d.width = w; c2d.height = h; overlay.width = w; overlay.height = h;
  $('picker').hidden = true; $('editor').hidden = false;
  setTool('none');
  process();
}

async function openFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('이미지 파일(PNG, JPG 등)을 골라 주세요. PDF 도면은 화면을 캡처해서 올려 주세요.'); return; }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    $('fname').value = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'part';
    loadImageSource(img);
  } catch { toast('이미지를 열 수 없어요'); }
  finally { URL.revokeObjectURL(url); }
}

$('file').addEventListener('change', e => openFile(e.target.files[0]));
const picker = $('picker');
picker.addEventListener('dragover', e => { e.preventDefault(); picker.classList.add('drag'); });
picker.addEventListener('dragleave', () => picker.classList.remove('drag'));
picker.addEventListener('drop', e => { e.preventDefault(); picker.classList.remove('drag'); openFile(e.dataTransfer.files[0]); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) openFile(item.getAsFile());
});

document.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', () => {
  const name = b.dataset.sample;
  const { canvas, settings } = drawSample(name);
  applySettings(settings);
  $('fname').value = name;
  loadImageSource(canvas);
}));

function applySettings(s) {
  for (const [k, v] of Object.entries(s)) {
    if (k === 'mode') { document.querySelector(`input[name=mode][value=${v}]`).checked = true; continue; }
    const el = $(k); if (!el) continue;
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
  syncUI();
}

// ── 편집 도구 ──
function setTool(t) {
  tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  c2d.className = t;
}
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('undo').addEventListener('click', () => {
  const s = undoStack.pop();
  if (!s) return toast('되돌릴 것이 없어요');
  wctx.putImageData(s.img, 0, 0); crop = s.crop; process();
});
$('reset').addEventListener('click', () => { if (!orig) return; pushUndo(); wctx.putImageData(orig, 0, 0); crop = null; process(); });
$('another').addEventListener('click', () => $('file').click());

function pushUndo() {
  undoStack.push({ img: wctx.getImageData(0, 0, work.width, work.height), crop: crop && { ...crop } });
  if (undoStack.length > 25) undoStack.shift();
}

function toImg(e) {
  const r = c2d.getBoundingClientRect();
  return [(e.clientX - r.left) * c2d.width / r.width, (e.clientY - r.top) * c2d.height / r.height];
}
let drag = null;
c2d.addEventListener('pointerdown', e => {
  if (tool === 'none') return;
  c2d.setPointerCapture(e.pointerId);
  const p = toImg(e);
  pushUndo();
  drag = { start: p, last: p };
  if (tool === 'erase' || tool === 'pen') stroke(p, p);
});
c2d.addEventListener('pointermove', e => {
  if (!drag) return;
  const p = toImg(e);
  if (tool === 'crop') { drag.last = p; draw(); return; }
  stroke(drag.last, p); drag.last = p; draw();
});
const end = () => {
  if (!drag) return;
  if (tool === 'crop') {
    const [a, b] = [drag.start, drag.last];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]))), x1 = Math.min(work.width, Math.ceil(Math.max(a[0], b[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]))), y1 = Math.min(work.height, Math.ceil(Math.max(a[1], b[1])));
    crop = (x1 - x0 > 10 && y1 - y0 > 10) ? { x0, y0, x1, y1 } : null;
  }
  drag = null;
  process();
};
c2d.addEventListener('pointerup', end);
c2d.addEventListener('pointercancel', end);

function stroke(a, b) {
  const size = +$('brush').value * work.width / 900;
  wctx.save();
  wctx.lineCap = wctx.lineJoin = 'round';
  wctx.strokeStyle = tool === 'erase' ? '#fff' : '#000';
  wctx.lineWidth = tool === 'erase' ? size * 2 : Math.max(2, size / 3);
  wctx.beginPath(); wctx.moveTo(...a); wctx.lineTo(...b); wctx.stroke();
  wctx.restore();
}

// ── 설정 ──
function opts() {
  const mode = document.querySelector('input[name=mode]:checked').value;
  return {
    mode,
    kind: $('kind').value,
    invert: $('invert').checked,
    threshold: $('autoTh').checked ? null : +$('threshold').value,
    crop,
    clean: +$('clean').value,
    simplify: +$('simplify').value,
    circles: $('circles').checked,
    snap: $('snap').checked,
    refAxis: $('refAxis').value,
    refLen: mode === 'extrude' ? +$('refLen').value : +$('axisLen').value,
    thickness: +$('thickness').value,
    axisDir: $('axisDir').value,
    boreD: +$('boreD').value || 0,
    round: +$('round').value,
  };
}
function syncUI() {
  const rev = document.querySelector('input[name=mode]:checked').value === 'revolve';
  document.querySelector('.f-ext').hidden = rev;
  document.querySelector('.f-rev').hidden = !rev;
  $('circles').closest('.row').style.opacity = rev ? 0.4 : 1;
  $('threshold').disabled = $('autoTh').checked;
  $('cleanVal').textContent = $('clean').value;
  $('simpVal').textContent = $('simplify').value;
}
let timer = 0;
const schedule = () => { syncUI(); clearTimeout(timer); timer = setTimeout(process, 120); };
for (const el of document.querySelectorAll('#cardSet input, #cardSet select')) {
  el.addEventListener('input', schedule);
  el.addEventListener('change', () => { firstShow = el.name === 'mode' || firstShow; schedule(); });
}
$('threshold').addEventListener('input', () => { $('thVal').textContent = $('threshold').value; });

// ── 분석 ──
function process() {
  if (!orig) return;
  const o = opts();
  const img = wctx.getImageData(0, 0, work.width, work.height);
  try {
    if (o.mode === 'extrude' && !(o.thickness > 0)) throw new Error('두께를 넣어 주세요');
    if (!(o.refLen > 0)) throw new Error('기준 치수를 넣어 주세요');
    result = analyze(img, o);
    result.opts = o;
  } catch (err) {
    result = { error: err.message || String(err) };
    console.error(err);
  }
  if ($('autoTh').checked && result.threshold != null) { $('threshold').value = result.threshold; $('thVal').textContent = result.threshold; }
  buildOverlay();
  draw();
  showInfo();
  show3D();
}

function buildOverlay() {
  const octx = overlay.getContext('2d');
  octx.clearRect(0, 0, overlay.width, overlay.height);
  if (!result?.solid) return;
  const id = octx.createImageData(overlay.width, overlay.height);
  const s = result.solid;
  for (let i = 0, j = 0; i < s.length; i++, j += 4) if (s[i]) { id.data[j] = 79; id.data[j + 1] = 195; id.data[j + 2] = 247; id.data[j + 3] = 90; }
  octx.putImageData(id, 0, 0);
}

function draw() {
  const W = c2d.width, H = c2d.height;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(work, 0, 0);
  ctx.drawImage(overlay, 0, 0);
  const lw = Math.max(1.5, W / 450);
  if (result && !result.error) {
    const path = (L, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath();
      if (L.type === 'circle') ctx.arc(L.c[0], L.c[1], L.r, 0, Math.PI * 2);
      else { ctx.moveTo(...L.pts[0]); for (const p of L.pts.slice(1)) ctx.lineTo(...p); ctx.closePath(); }
      ctx.stroke();
      if (L.type === 'poly') { ctx.fillStyle = color; for (const p of L.pts) ctx.fillRect(p[0] - lw, p[1] - lw, lw * 2, lw * 2); }
    };
    path(result.outerPx, '#22c55e');
    for (const h of result.holesPx) path(h, '#ff8c1a');
    if (result.axis) {
      ctx.save(); ctx.setLineDash([lw * 5, lw * 3]); ctx.strokeStyle = '#e040fb'; ctx.lineWidth = lw;
      ctx.beginPath();
      if (result.axis.y != null) { ctx.moveTo(0, result.axis.y); ctx.lineTo(W, result.axis.y); }
      else { ctx.moveTo(result.axis.x, 0); ctx.lineTo(result.axis.x, H); }
      ctx.stroke(); ctx.restore();
    }
  }
  // 영역 선택 표시
  let r = crop;
  if (drag && tool === 'crop') {
    const [a, b] = [drag.start, drag.last];
    r = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
  }
  if (r) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); ctx.fill('evenodd');
    ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = lw; ctx.setLineDash([lw * 4, lw * 3]);
    ctx.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    ctx.restore();
  }
}

const f1 = v => (Math.round(v * 100) / 100).toString();
function showInfo() {
  const el = $('info');
  if (!result || result.error) {
    el.innerHTML = `<span class="err">${esc(result?.error || '')}</span>`;
    setDownloads(false); return;
  }
  const r = result, o = r.opts;
  let html;
  if (o.mode === 'extrude') {
    const circ = r.holes.filter(h => h.type === 'circle');
    html = `크기 <b>${f1(r.size[0])} × ${f1(r.size[1])} × ${f1(r.size[2])} mm</b> (가로 × 세로 × 두께)<br>` +
      `바깥선 ${r.outer.type === 'circle' ? `원 Ø${f1(r.outer.r * 2)}` : r.outer.pts.length + '각형'} · 구멍 ${r.holes.length}개` +
      (circ.length ? ` (원 ${circ.map(h => 'Ø' + f1(h.r * 2)).join(', ')})` : '');
  } else {
    const ds = [...new Set(r.profile.filter(p => p[0] > 0).map(p => f1(p[0] * 2)))];
    html = `최대 지름 <b>Ø${f1(r.size[0])} mm</b> · 길이 <b>${f1(r.size[2])} mm</b><br>지름: ${ds.slice(0, 12).map(d => 'Ø' + d).join(', ')}${ds.length > 12 ? ' …' : ''}`;
  }
  html += `<br>면 ${r.brep.faces.length}개 · 1화소 ≈ ${f1(r.scale)} mm` + (o.kind === 'auto' ? ` · ${r.kind === 'line' ? '선 도면' : '채워진 모양'}으로 읽음` : '');
  for (const w of r.warnings) html += `<br><span class="warn">${esc(w)}</span>`;
  el.innerHTML = html;
  setDownloads(true);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function setDownloads(on) { $('dlStep').disabled = !on; $('dlIges').disabled = !on; }

function show3D() {
  if (!result || result.error) return;
  try {
    viewer ??= createViewer($('c3d'));
    viewer.show(result, { thickness: result.opts.thickness, keepCamera: !firstShow });
    firstShow = false;
  } catch (e) { console.error(e); $('viewHint').textContent = '이 브라우저에서는 3D 미리보기를 못 띄워요 (파일 받기는 돼요)'; }
}

// ── 받기 ──
function fileBase() { return ($('fname').value.trim() || 'part').replace(/[\\/:*?"<>|]/g, '_'); }
function save(text, ext, mime) {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileBase() + ext;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('dlStep').addEventListener('click', () => { if (result?.brep) { save(brepToStep(result.brep, fileBase()), '.stp', 'application/step'); toast('STEP 파일을 받았어요'); } });
$('dlIges').addEventListener('click', () => { if (result?.brep) { save(brepToIges(result.brep, fileBase()), '.igs', 'application/iges'); toast('IGES 파일을 받았어요'); } });

let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600); }

syncUI();
