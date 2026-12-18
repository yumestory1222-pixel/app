// 제품 2D·3D 데이터 찾기 대시보드
import { SOURCES, externalLinks, toEnglish, hasHangul, polyhavenGltf } from './sources.js';
import { classify, readBarcodes, lookupBarcode, nameFromFile, MODEL_EXT, extOf } from './identify.js';
import { asUrl, classifyLink, nameFromUrl, fetchMeta, cleanTitle, shortTitle, modelCodes, isJunkTitle } from './link.js';

const $ = (id) => document.getElementById(id);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  orig: '',
  en: '',
  items: new Map(),
  status: {},
  tab: 'all',
  token: 0,
  saved: load('p3d:saved', []),
  recent: load('p3d:recent', []),
  localModel: null, // { name, buffer, ext }
};

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간 부족 등 */ } }

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------------- 검색 ----------------

async function search(orig, { en } = {}) {
  orig = orig.trim();
  if (!orig) return;
  const token = ++state.token;
  state.orig = orig;
  $('q').value = orig;
  $('empty').hidden = true;
  $('dash').hidden = false;
  addRecent(orig);
  const url = new URL(location.href);
  url.searchParams.set('q', orig);
  history.replaceState(null, '', url);

  // 한국어면 영어 제품명도 찾아서 해외 데이터까지 검색
  if (en === undefined) {
    en = '';
    if (hasHangul(orig)) {
      renderQueryBar('영어 이름 찾는 중…');
      try { en = (await toEnglish(orig)) || ''; } catch { en = ''; }
      if (token !== state.token) return;
    }
  }
  state.en = en;
  renderQueryBar();
  runSources(en || orig, token);
}

function runSources(q, token) {
  state.items.clear();
  state.status = {};
  const opts = { downloadable: false };
  for (const s of SOURCES) {
    state.status[s.id] = { state: 'load' };
    s.run(q, opts).then((items) => {
      if (token !== state.token) return;
      for (const it of items) state.items.set(it.id, it);
      state.status[s.id] = { state: 'ok', count: items.length };
      render();
    }).catch((e) => {
      if (token !== state.token) return;
      console.warn(s.name, e);
      state.status[s.id] = { state: 'err', error: e.message || String(e) };
      render();
    });
  }
  render();
}

function renderQueryBar(pending) {
  const bar = $('queryBar');
  bar.hidden = false;
  const enPart = pending
    ? `<span>${esc(pending)}</span>`
    : hasHangul(state.orig) || state.en
      ? `<label class="qchip"><b>영어로 검색</b><input id="enInput" value="${esc(state.en)}" placeholder="영어 이름 직접 입력"></label>`
      : '';
  bar.innerHTML = `<span>검색어</span>
    <span class="qchip"><b>입력</b>${esc(state.orig)}</span>
    ${enPart}
    ${pending ? '' : `<span class="muted">${state.en ? '해외 데이터는 영어 이름으로 찾았어요' : hasHangul(state.orig) ? '영어 이름을 못 찾았어요. 직접 적으면 결과가 훨씬 많아져요' : ''}</span>`}`;
  const inp = $('enInput');
  if (inp) {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); search(state.orig, { en: inp.value.trim() }); }
    });
    inp.addEventListener('change', () => { if (inp.value.trim() !== state.en) search(state.orig, { en: inp.value.trim() }); });
  }
}

function addRecent(q) {
  state.recent = [q, ...state.recent.filter((x) => x !== q)].slice(0, 8);
  store('p3d:recent', state.recent);
  renderRecent();
}

function renderRecent() {
  const el = $('recent');
  el.innerHTML = state.recent.length
    ? '<span>최근</span>' + state.recent.map((r) => `<button data-q="${esc(r)}">${esc(r)}</button>`).join('')
    : '';
}

// ---------------- 라이선스·필터 ----------------

function isFree(lic = '') {
  const l = lic.toLowerCase();
  if (/noncommercial|noderiv|\bnc\b|\bnd\b|editorial|standard|보기 전용/.test(l)) return false;
  return /cc0|public domain|\bpdm\b|cc[ -]?by|attribution|\bmit\b|apache|\bofl\b|\bisc\b|\bbsd\b|gpl|unlicense/.test(l);
}

function filtered(list) {
  const free = $('fFree').checked, dl = $('fDl').checked;
  return list.filter((i) => (!free || isFree(i.license)) && (!dl || i.downloadable));
}

// 출처가 한쪽으로 몰리지 않게 번갈아 섞기
function interleave(list) {
  const by = new Map();
  for (const i of list) { const k = i.source.split(' · ')[0]; if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
  const lanes = [...by.values()];
  const out = [];
  for (let n = 0; lanes.some((l) => l.length > n); n++) for (const l of lanes) if (l[n]) out.push(l[n]);
  return out;
}

const byKind = (k) => interleave([...state.items.values()].filter((i) => i.kind === k));

// ---------------- 화면 그리기 ----------------

const KIND_LABEL = { '3d': '3D', '2d': '2D', vector: '벡터' };
const isSaved = (id) => state.saved.some((s) => s.id === id);

function card(it) {
  const free = isFree(it.license);
  const canView = !!it.viewer;
  return `<article class="item ${it.icon ? 'icon' : ''}" data-id="${esc(it.id)}">
    <div class="ph" data-act="view">
      <img loading="lazy" referrerpolicy="no-referrer" src="${esc(it.thumb || '')}" alt="" onerror="this.style.opacity=.15">
      <span class="badge k${it.kind}">${KIND_LABEL[it.kind]}</span>
      <button class="star ${isSaved(it.id) ? 'on' : ''}" data-act="save" aria-label="담기">${isSaved(it.id) ? '★' : '☆'}</button>
      ${canView ? `<span class="play">${it.kind === '3d' ? '3D 돌려보기' : '크게 보기'}</span>` : ''}
    </div>
    <div class="body">
      <div class="title" title="${esc(it.title)}">${esc(it.title)}</div>
      <div class="meta">${esc(it.source)}${it.author ? ' · ' + esc(it.author) : ''}</div>
      <div class="meta">${esc(it.format || '')}${it.stats ? ' · ' + esc(it.stats) : ''}</div>
      <div class="lic ${free ? 'free' : ''}">${esc(it.license || '라이선스 확인 필요')}${free ? ' · 무료' : ''}</div>
      <div class="acts">
        <a href="${esc(it.page)}" target="_blank" rel="noopener">원본</a>
        ${it.download ? `<a href="${esc(it.download)}" target="_blank" rel="noopener" download>받기</a>` : ''}
      </div>
    </div>
  </article>`;
}

function section(kind, title, sub, list, limit) {
  const shown = filtered(list);
  const more = limit && shown.length > limit;
  return `<div class="section-h"><h2>${title}</h2><small>${sub} · ${shown.length}개</small>
      ${more ? `<button class="more" data-tab-go="${kind}">모두 보기 ›</button>` : ''}</div>
    ${shown.length ? `<div class="grid">${shown.slice(0, limit || 999).map(card).join('')}</div>` : `<div class="none">${loadingAny() ? '찾는 중…' : allFailed() ? '검색 사이트에 연결하지 못했어요. 인터넷 연결을 확인하거나 "더 찾아볼 곳"의 링크를 써 보세요.' : '찾은 결과가 없어요. 영어 이름으로 바꾸거나 "더 찾아볼 곳"을 눌러 보세요.'}</div>`}`;
}

function allFailed() { const v = Object.values(state.status); return v.length > 0 && v.every((s) => s.state === 'err'); }
function loadingAny() { return Object.values(state.status).some((s) => s.state === 'load'); }

function linksHtml(groups) {
  return groups.map((g) => `<div class="section-h"><h2>${esc(g.group)}</h2><small>새 창에서 "${esc(state.en || state.orig)}"로 바로 검색</small></div>
    <div class="links">${g.items.map((l) => `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener"><b>${esc(l.name)}</b><span>${esc(l.desc)}</span></a>`).join('')}</div>`).join('');
}

function render() {
  const all = [...state.items.values()];
  const c = (k) => all.filter((i) => i.kind === k).length;
  $('k3d').textContent = c('3d');
  $('k3dSub').textContent = `다운로드 가능 ${all.filter((i) => i.kind === '3d' && i.downloadable).length}`;
  $('k2d').textContent = c('2d');
  $('kvec').textContent = c('vector');
  $('kdl').textContent = all.filter((i) => i.download).length;
  $('kdlSub').textContent = `그중 무료 라이선스 ${all.filter((i) => i.download && isFree(i.license)).length}`;
  $('savedCount').textContent = state.saved.length;

  $('sources').innerHTML = SOURCES.map((s) => {
    const st = state.status[s.id] || {};
    const cls = st.state === 'load' ? 'load' : st.state === 'err' ? 'err' : '';
    const val = st.state === 'ok' ? st.count : st.state === 'err' ? (/제한/.test(st.error) ? '잠시 후' : '실패') : '';
    return `<span class="src ${cls}" title="${esc(st.error || s.kind)}">${esc(s.name)} <i>${val}</i></span>`;
  }).join('');

  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  $('exportBtn').hidden = state.tab !== 'saved' || !state.saved.length;

  const out = $('results');
  const links = externalLinks(state.en, state.orig);
  switch (state.tab) {
    case 'all':
      out.innerHTML = section('3d', '3D 모델', 'Sketchfab · Poly Haven · Commons STL', byKind('3d'), 8)
        + section('2d', '2D 사진', 'Openverse · Wikimedia Commons', byKind('2d'), 8)
        + section('vector', '도면·벡터·아이콘', 'Commons SVG · Iconify', byKind('vector'), 12)
        + linksHtml(links.slice(0, 2));
      break;
    case '3d': out.innerHTML = section('3d', '3D 모델', 'Sketchfab · Poly Haven · Commons STL', byKind('3d')); break;
    case '2d': out.innerHTML = section('2d', '2D 사진', 'Openverse · Wikimedia Commons', byKind('2d')); break;
    case 'vector': out.innerHTML = section('vector', '도면·벡터·아이콘', 'Commons SVG · Iconify', byKind('vector')); break;
    case 'links': out.innerHTML = linksHtml(links); break;
    case 'saved':
      out.innerHTML = state.saved.length
        ? `<div class="section-h"><h2>담은 항목</h2><small>이 기기에 저장돼요 · ${state.saved.length}개</small></div><div class="grid">${filtered(state.saved).map(card).join('')}</div>`
        : '<div class="none" style="margin-top:14px">결과 카드의 ☆를 누르면 여기에 모아 둘 수 있어요.</div>';
      break;
  }
}

function findItem(id) {
  return state.items.get(id) || state.saved.find((s) => s.id === id);
}

function toggleSave(id) {
  const it = findItem(id);
  if (!it) return;
  if (isSaved(id)) state.saved = state.saved.filter((s) => s.id !== id);
  else state.saved = [{ ...it, savedFor: state.orig }, ...state.saved];
  store('p3d:saved', state.saved);
  render();
}

function exportCsv() {
  const cols = ['검색어', '종류', '제목', '출처', '형식', '라이선스', '작성자', '원본 페이지', '파일 주소'];
  const rows = state.saved.map((s) => [s.savedFor || '', KIND_LABEL[s.kind], s.title, s.source, s.format, s.license, s.author, s.page, s.download || '']);
  const csv = [cols, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
  a.download = `제품데이터_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------- 미리보기 창 ----------------

const dlg = $('viewer');
let viewerMod = null;
const viewer = () => (viewerMod ??= import('./viewer.js'));

function resetViewer() {
  $('vFrame').hidden = true; $('vFrame').src = 'about:blank';
  $('vImg').hidden = true; $('vImg').removeAttribute('src');
  $('vCanvas').hidden = true;
  $('vBusy').hidden = true;
  $('vFoot').innerHTML = '';
}

function openDialog(title, meta) {
  resetViewer();
  $('vTitle').textContent = title;
  $('vMeta').textContent = meta || '';
  if (!dlg.open) dlg.showModal();
}

function dimsHtml(r) {
  const f = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
  return `<span class="dims">크기 <b>${f(r.size[0])} × ${f(r.size[1])} × ${f(r.size[2])}</b> (파일 단위, 보통 mm) · 삼각형 <b>${r.triangles.toLocaleString()}</b></span>`;
}

async function show3DIn(src, ext, footExtra = '') {
  const v = await viewer();
  $('vCanvas').hidden = false;
  $('vBusy').hidden = false;
  try {
    const r = await v.show3D($('vCanvas'), src, ext);
    $('vFoot').innerHTML = dimsHtml(r) + `<button data-vact="snap">이 각도로 PNG 저장 (2D)</button>` + footExtra;
  } catch (e) {
    console.error(e);
    $('vFoot').innerHTML = `<span class="dims" style="color:var(--bad)">미리보기 실패: ${esc(e.message)}</span>` + footExtra;
  } finally {
    $('vBusy').hidden = true;
  }
}

async function openItem(it) {
  if (!it.viewer) { window.open(it.page, '_blank', 'noopener'); return; }
  openDialog(it.title, [it.source, it.author, it.license].filter(Boolean).join(' · '));
  const foot = `<a href="${esc(it.page)}" target="_blank" rel="noopener">원본 페이지 ↗</a>`
    + (it.download ? `<a href="${esc(it.download)}" target="_blank" rel="noopener" download>파일 받기</a>` : '')
    + `<button data-vact="save" data-id="${esc(it.id)}">${isSaved(it.id) ? '★ 담음' : '☆ 담기'}</button>`;
  const v = it.viewer;
  if (v.type === 'iframe') {
    $('vFrame').hidden = false;
    $('vFrame').src = v.url;
    $('vFoot').innerHTML = `<span class="dims">${esc(it.format)}</span>` + foot;
  } else if (v.type === 'image') {
    $('vImg').hidden = false;
    $('vImg').onerror = () => { if (v.fallback && $('vImg').src !== v.fallback) $('vImg').src = v.fallback; };
    $('vImg').src = v.url;
    $('vFoot').innerHTML = `<span class="dims">${esc(it.format)}</span>` + foot;
  } else if (v.type === 'file') {
    await show3DIn({ url: v.url }, v.format, foot);
  } else if (v.type === 'polyhaven') {
    $('vBusy').hidden = false;
    try {
      const url = await polyhavenGltf(v.id);
      await show3DIn({ url }, 'gltf', foot);
    } catch (e) {
      $('vBusy').hidden = true;
      $('vFoot').innerHTML = `<span class="dims" style="color:var(--bad)">${esc(e.message)}</span>` + foot;
    }
  }
}

async function openLocalModel() {
  const m = state.localModel;
  if (!m) return;
  openDialog(m.name, '내가 올린 파일 · 이 기기에서만 열려요');
  await show3DIn({ buffer: m.buffer.slice(0) }, m.ext);
}

dlg.addEventListener('close', async () => {
  resetViewer();
  if (viewerMod) (await viewerMod).stop3D();
});
$('vClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
$('vFoot').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-vact]');
  if (!b) return;
  if (b.dataset.vact === 'save') { toggleSave(b.dataset.id); b.textContent = isSaved(b.dataset.id) ? '★ 담음' : '☆ 담기'; }
  if (b.dataset.vact === 'snap') {
    const a = document.createElement('a');
    a.href = (await viewer()).snapshot();
    a.download = `${($('vTitle').textContent || 'model').replace(/[\\/:*?"<>|]/g, '_')}.png`;
    a.click();
  }
});

// ---------------- 업로드 (사진 · 파일) ----------------

function pills(list, cls = '') {
  return list.map((x) => `<button class="pill ${cls}" data-q="${esc(x.q)}">${esc(x.label || x.q)}${x.score != null ? `<small>${Math.round(x.score * 100)}%</small>` : ''}</button>`).join('');
}

async function handleFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const img = files.find((f) => f.type.startsWith('image/') && extOf(f.name) !== 'svg');
  const model = files.find((f) => MODEL_EXT.includes(extOf(f.name)));
  const list = files.find((f) => ['txt', 'csv'].includes(extOf(f.name)));
  if (img) return handleImage(img);
  if (model) return handleModel(model);
  if (list) return handleList(list);
  return handleOther(files[0]);
}

function uploadBox(thumbHtml, name, lines) {
  const box = $('upload');
  box.hidden = false;
  box.innerHTML = `${thumbHtml}<div class="info"><div class="fname">${esc(name)}</div>${lines}</div>`;
  return box;
}

async function handleImage(file) {
  const url = URL.createObjectURL(file);
  const fromName = nameFromFile(file.name);
  const box = uploadBox(`<img class="thumb" src="${url}" alt="">`, file.name, `
    <div class="line" id="uBarcode" hidden><span>바코드</span></div>
    <div class="line" id="uAi"><span>AI 추정</span><span class="muted" id="uAiState">모델 준비 중…</span><span class="progress"><i id="uAiBar"></i></span></div>
    ${fromName ? `<div class="line"><span>파일 이름</span>${pills([{ q: fromName }])}</div>` : ''}
    <div class="line"><span>같은 제품</span>
      <button class="pill" data-act="lens">Google 렌즈로 찾기</button>
      <a class="pill" href="../photo3d/" target="_blank" rel="noopener" style="text-decoration:none">이 사진으로 3D 영상 만들기</a>
    </div>`);
  box.dataset.kind = 'image';
  state.lastImage = file;

  let searched = false;
  const go = (q) => { if (!searched && q) { searched = true; search(q); } };

  // 1) 바코드 (가장 정확)
  const codes = await readBarcodes(file);
  if (codes.length) {
    const el = $('uBarcode');
    el.hidden = false;
    const names = await Promise.all(codes.map(lookupBarcode));
    const found = codes.map((c, i) => ({ q: names[i] || c, label: names[i] ? `${names[i]} (${c})` : c }));
    el.insertAdjacentHTML('beforeend', pills(found));
    const named = names.find(Boolean);
    if (named) go(named);
  }
  // 2) 파일 이름이 제품명처럼 보이면 그걸로
  if (fromName) go(fromName);

  // 3) AI 사물 인식
  try {
    const labels = await classify(url, (p) => {
      if ($('uAiBar')) $('uAiBar').style.width = `${Math.round(p * 100)}%`;
      if ($('uAiState')) $('uAiState').textContent = '모델 받는 중(처음 한 번)…';
    });
    const ai = $('uAi');
    if (!ai) return;
    ai.innerHTML = `<span>AI 추정</span>${pills(labels.map((l) => ({ q: l.label, score: l.score })))}`
      + '<span class="muted" style="font-size:12px">정확한 모델명은 렌즈로 찾은 뒤 위 칸에 적어 주세요</span>';
    go(labels[0]?.label);
    markActive();
  } catch (e) {
    console.warn(e);
    if ($('uAi')) $('uAi').innerHTML = '<span>AI 추정</span><span class="muted">인식하지 못했어요(인터넷 연결 확인). 이름을 직접 적거나 Google 렌즈를 써 보세요.</span>';
  }
}

async function googleLens() {
  const file = state.lastImage;
  if (!file) return;
  // 휴대폰: 공유 메뉴에서 Google 렌즈(또는 Google 앱)를 고르면 바로 검색됩니다.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: '제품 찾기' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  // PC: 이미지를 클립보드에 복사 → 렌즈 창에서 붙여넣기
  let copied = false;
  try {
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    copied = true;
  } catch (e) { console.warn(e); }
  window.open('https://lens.google.com/', '_blank', 'noopener');
  toast(copied ? '사진을 복사했어요. 열린 Google 렌즈 창에서 Ctrl+V(붙여넣기) 하세요.' : 'Google 렌즈 창에 사진을 끌어다 놓으세요.', 5000);
}

async function handleModel(file) {
  const ext = extOf(file.name);
  const buffer = await file.arrayBuffer();
  state.localModel = { name: file.name, buffer, ext };
  const name = nameFromFile(file.name);
  uploadBox(`<div class="thumb icon">${esc(ext.toUpperCase())}</div>`, `${file.name} · ${(file.size / 1048576).toFixed(1)}MB`, `
    <div class="line"><span>내 3D 파일</span><button class="pill on" data-act="local3d">돌려 보기 · 크기 재기</button></div>
    ${name ? `<div class="line"><span>비슷한 데이터</span>${pills([{ q: name }])}</div>` : '<div class="line muted">파일 이름으로 제품을 알 수 없어요. 위 칸에 제품 이름을 적어 주세요.</div>'}`);
  if (ext === 'gltf') toast('glTF가 텍스처·bin 파일을 따로 쓰면 미리보기가 안 될 수 있어요. 한 파일(.glb)을 권장해요.', 4500);
  openLocalModel();
  if (name) search(name);
}

async function handleList(file) {
  const text = await file.text();
  const names = [...new Set(text.split(/\r?\n/).map((l) => l.split(/[,\t]/)[0].replace(/^"|"$/g, '').trim()).filter((l) => l && l.length < 120))];
  // 첫 줄이 "제품명" 같은 머리글이면 빼기
  if (names.length > 1 && /^(제품|상품|품명|name|product|item)/i.test(names[0])) names.shift();
  if (!names.length) { toast('파일에서 제품 이름을 찾지 못했어요'); return; }
  uploadBox(`<div class="thumb icon">${esc(extOf(file.name).toUpperCase())}</div>`, `${file.name} · 제품 ${names.length}개`, `
    <div class="line"><span>제품 목록</span><span class="muted" style="font-size:12px">하나씩 눌러 검색하세요. 마음에 드는 결과는 ☆로 담고 CSV로 받을 수 있어요.</span></div>
    <div class="list">${pills(names.slice(0, 200).map((q) => ({ q })))}</div>`);
  search(names[0]);
  markActive();
}

function handleOther(file) {
  const ext = extOf(file.name);
  const name = nameFromFile(file.name);
  const isSvg = ext === 'svg';
  const thumb = isSvg ? `<img class="thumb" style="object-fit:contain;background:#fff" src="${URL.createObjectURL(file)}" alt="">` : `<div class="thumb icon">${esc(ext.toUpperCase() || '파일')}</div>`;
  uploadBox(thumb, file.name, name
    ? `<div class="line"><span>파일 이름</span>${pills([{ q: name }])}</div>`
    : '<div class="line muted">파일 이름으로 제품을 알 수 없어요. 위 칸에 제품 이름을 적어 주세요.</div>');
  if (['step', 'stp', 'dxf', 'dwg'].includes(ext)) toast(`.${ext} CAD 파일은 미리보기 대신 파일 이름으로 찾을게요.`, 3500);
  if (name) search(name);
}

// ---------------- 제품 링크 ----------------

let linkToken = 0;

async function handleLink(u) {
  const token = ++linkToken;
  const href = u.href;
  $('q').value = href;
  const c = classifyLink(u);
  const fname = decodeURIComponent(u.pathname.split('/').pop() || 'file');

  // 3D·이미지 파일 주소면 직접 받아서 파일처럼 처리 (사이트가 허용할 때만 가능)
  if (c.kind === 'model' || c.kind === 'image') {
    try {
      const res = await fetch(href);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (token !== linkToken) return;
      const file = new File([blob], fname, { type: blob.type || (c.kind === 'image' ? `image/${c.ext}` : '') });
      if (c.kind === 'model') return handleModel(file);
      return c.ext === 'svg' ? handleOther(file) : handleImage(file);
    } catch (e) {
      console.warn('링크 파일 받기 실패', e);
      toast('그 사이트가 파일을 직접 받는 걸 막아서, 링크 정보로 찾을게요.', 3500);
    }
  }

  const slug = c.name || nameFromUrl(u) || (c.kind !== 'page' ? nameFromFile(fname) : null);
  state.linkItem = c.kind === 'sketchfab' ? {
    id: 'sf:' + c.uid, kind: '3d', source: 'Sketchfab', title: slug || 'Sketchfab 모델', page: href,
    format: '3D', license: '', author: '',
    thumb: '', viewer: { type: 'iframe', url: `https://sketchfab.com/models/${c.uid}/embed?autostart=1&ui_infos=0` },
  } : null;

  uploadBox(`<div class="thumb icon" id="lThumb">LINK</div>`, u.hostname.replace(/^www\./, '') + decodeURIComponent(u.pathname).slice(0, 80), `
    ${state.linkItem ? '<div class="line"><span>3D 모델</span><button class="pill on" data-act="link3d">이 모델 돌려 보기</button></div>' : ''}
    <div class="line" id="lMeta"><span>페이지 정보</span><span class="muted">제목·대표 이미지 가져오는 중…</span></div>
    ${slug ? `<div class="line"><span>주소 속 이름</span>${pills([{ q: slug }])}</div>` : ''}
    <div class="line"><span>링크</span><a class="pill" href="${esc(href)}" target="_blank" rel="noopener" style="text-decoration:none">원래 페이지 열기 ↗</a>
      <span class="muted" style="font-size:12px">페이지 제목은 공개 미리보기 서비스(Microlink)에 링크 주소만 보내서 받아요</span></div>`);
  if (state.linkItem) openItem(state.linkItem);

  const meta = await fetchMeta(href);
  if (token !== linkToken) return;
  const metaEl = $('lMeta');
  let first = null;
  if (meta?.title && !isJunkTitle(cleanTitle(meta.title, meta.publisher), u.hostname)) {
    const clean = cleanTitle(meta.title, meta.publisher);
    const short = shortTitle(clean);
    const codes = modelCodes(clean + ' ' + meta.description);
    const cands = [{ q: short }, ...codes.map((q) => ({ q, label: `모델 번호 ${q}` }))];
    if (clean !== short) cands.push({ q: clean.slice(0, 100), label: '전체 제목' });
    metaEl.innerHTML = `<span>페이지 정보</span>${pills(cands)}`;
    metaEl.insertAdjacentHTML('afterend', `<div class="line muted" style="font-size:12px">${esc(meta.title)}${meta.publisher ? ' · ' + esc(meta.publisher) : ''}</div>`);
    if (meta.image && $('lThumb')) $('lThumb').outerHTML = `<img class="thumb" src="${esc(meta.image)}" referrerpolicy="no-referrer" alt="" onerror="this.style.opacity=.15">`;
    if (state.linkItem && !c.name) state.linkItem.title = clean;
    first = short;
  } else {
    metaEl.innerHTML = `<span>페이지 정보</span><span class="muted">페이지 정보를 못 가져왔어요${slug ? '. 주소 속 이름으로 찾을게요' : '. 위 칸에 제품 이름을 적어 주세요'}</span>`;
  }
  const q = first || slug;
  if (q) { search(q); markActive(); }
}

function submitInput(text) {
  const u = asUrl(text);
  if (u) { handleLink(u); return; }
  // 이름을 직접 적어 찾으면 이전 사진·파일·링크 정보는 닫기
  linkToken++;
  $('upload').hidden = true;
  search(text);
}

function markActive() {
  document.querySelectorAll('#upload .pill[data-q]').forEach((p) => p.classList.toggle('on', p.dataset.q === state.orig));
}

// ---------------- 이벤트 ----------------

$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); submitInput($('q').value); });
$('fileImg').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });
$('fileAny').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });
$('fFree').addEventListener('change', render);
$('fDl').addEventListener('change', render);
$('exportBtn').addEventListener('click', exportCsv);

document.addEventListener('click', (e) => {
  const q = e.target.closest('[data-q]');
  if (q) { search(q.dataset.q); markActive(); return; }
  const tab = e.target.closest('[data-tab],[data-tab-go]');
  if (tab) { state.tab = tab.dataset.tab || tab.dataset.tabGo; render(); if (tab.dataset.tabGo) $('dash').scrollIntoView({ behavior: 'smooth' }); return; }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  const id = act.closest('.item')?.dataset.id;
  if (act.dataset.act === 'save') { e.stopPropagation(); toggleSave(id); }
  else if (act.dataset.act === 'view') { const it = findItem(id); if (it) openItem(it); }
  else if (act.dataset.act === 'lens') googleLens();
  else if (act.dataset.act === 'local3d') openLocalModel();
  else if (act.dataset.act === 'link3d' && state.linkItem) openItem(state.linkItem);
});

// 끌어다 놓기 · 붙여넣기
let dragDepth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; document.body.classList.add('drag'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('drag'); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('drag');
  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  else { const t = e.dataTransfer.getData('text/uri-list').split('\n').find((l) => l && !l.startsWith('#')) || e.dataTransfer.getData('text'); if (t) submitInput(t); }
});
addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); handleFiles(files); return; }
  // 링크를 붙여넣으면 바로 찾기 (다른 입력칸에 붙여넣을 때는 그대로)
  const t = e.clipboardData?.getData('text') || '';
  if (asUrl(t) && (e.target === $('q') || !(e.target instanceof HTMLInputElement))) { e.preventDefault(); handleLink(asUrl(t)); }
});

renderRecent();
const initial = new URLSearchParams(location.search).get('q');
if (initial) submitInput(initial);
