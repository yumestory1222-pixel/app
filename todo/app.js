'use strict';
// 플래그잇: 포스트잇처럼 붙이고, 중요한 건 깃발을 꽂는 할 일 보드

const KEY = 'flagit-v1';
const COLORS = ['#fff2a8', '#ffd0b5', '#ffc9de', '#cfe8ff', '#c9f0cf', '#e3d5ff'];
const GAP = 16;
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const XMARK = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const MAX_ITEMS_ON_NOTE = 6;

const $ = (s) => document.querySelector(s);
const board = $('#board');
const wrap = $('#boardWrap');
const uid = () => Math.random().toString(36).slice(2, 10);

let notes = load();
let filter = 'all';
let editingId = null;
let topZ = notes.reduce((m, n) => Math.max(m, n.z || 0), 0);

/* ---------- 저장 ---------- */
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) { /* 저장소를 못 쓰는 환경이면 예시로 시작 */ }
  return seed();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch (_) { /* 무시 */ }
}
function seed() {
  const today = new Date();
  const plus = (d) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + d));
  const mk = (title, items, color, extra = {}) => ({
    id: uid(), title, color, flag: false, due: null, created: Date.now(), z: 0, rot: rot(),
    items: items.map((t) => ({ id: uid(), text: t.replace(/^\*/, ''), done: t.startsWith('*') })),
    x: 0, y: 0, ...extra,
  });
  return [
    mk('플래그잇 사용법', ['*메모를 눌러 편집하기', '체크박스를 눌러 완료', '메모를 끌어서 옮기기', '🚩 깃발로 중요 표시'], COLORS[0], { flag: true }),
    mk('장보기', ['우유', '계란 한 판', '*사과', '두부'], COLORS[3], { due: plus(1) }),
    mk('이번 주 마감', ['기획서 초안', '회의 자료 정리'], COLORS[2], { flag: true, due: plus(3) }),
    mk('운동', ['*스트레칭 10분', '*걷기 30분'], COLORS[4]),
  ];
}

/* ---------- 유틸 ---------- */
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function rot() { return +(Math.random() * 4 - 2).toFixed(2); }
function daysLeft(due) {
  if (!due) return null;
  const [y, m, d] = due.split('-').map(Number);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - t) / 86400000);
}
const isComplete = (n) => n.items.length > 0 && n.items.every((i) => i.done);
const isEmpty = (n) => !n.title.trim() && n.items.every((i) => !i.text.trim());
const find = (id) => notes.find((n) => n.id === id);

function matches(n) {
  switch (filter) {
    case 'flag': return n.flag;
    case 'soon': { const d = daysLeft(n.due); return d !== null && d <= 2 && !isComplete(n); }
    case 'active': return !isComplete(n);
    case 'done': return isComplete(n);
    default: return true;
  }
}

/* ---------- 그리기 ---------- */
function noteEl(n) {
  const el = document.createElement('article');
  el.className = 'note';
  el.dataset.id = n.id;
  el.style.setProperty('--c', n.color);
  el.style.setProperty('--rot', `${n.rot}deg`);
  el.style.left = `${n.x}px`;
  el.style.top = `${n.y}px`;
  el.style.zIndex = n.z || 0;
  el.classList.toggle('complete', isComplete(n));
  el.classList.toggle('hide', !matches(n));

  if (n.flag) el.insertAdjacentHTML('beforeend', '<span class="n-flag" aria-label="깃발"></span>');

  const h = document.createElement('h2');
  h.className = 'n-title' + (n.title.trim() ? '' : ' placeholder');
  h.textContent = n.title.trim() || '제목 없음';
  el.append(h);

  const ul = document.createElement('ul');
  ul.className = 'n-items';
  // 안 끝난 것을 위로 보여 주되, 메모 안 순서는 유지
  const shown = [...n.items.filter((i) => !i.done), ...n.items.filter((i) => i.done)]
    .filter((i) => i.text.trim()).slice(0, MAX_ITEMS_ON_NOTE);
  for (const it of shown) {
    const li = document.createElement('li');
    li.className = 'n-item' + (it.done ? ' done' : '');
    li.dataset.item = it.id;
    li.innerHTML = `<span class="box">${CHECK}</span><span class="t"></span>`;
    li.querySelector('.t').textContent = it.text;
    ul.append(li);
  }
  el.append(ul);
  const total = n.items.filter((i) => i.text.trim()).length;
  if (total > shown.length) {
    el.insertAdjacentHTML('beforeend', `<div class="n-more">+ ${total - shown.length}개 더</div>`);
  }

  const done = n.items.filter((i) => i.done && i.text.trim()).length;
  const foot = document.createElement('div');
  foot.className = 'n-foot';
  if (total) foot.innerHTML = `<div class="n-bar"><i style="width:${(done / total) * 100}%"></i></div><span>${done}/${total}</span>`;
  const d = daysLeft(n.due);
  if (d !== null) {
    const label = d === 0 ? 'D-DAY' : d > 0 ? `D-${d}` : `D+${-d}`;
    const cls = d < 0 && !isComplete(n) ? 'over' : d <= 1 && !isComplete(n) ? 'urgent' : '';
    foot.insertAdjacentHTML('beforeend', `<span class="dday ${cls}">${label}</span>`);
  }
  if (foot.childNodes.length) el.append(foot);

  if (isComplete(n)) el.insertAdjacentHTML('beforeend', '<span class="stamp">DONE</span>');
  return el;
}

function render() {
  board.replaceChildren(...notes.map(noteEl));
  sizeBoard();
  const left = notes.reduce((s, n) => s + n.items.filter((i) => !i.done && i.text.trim()).length, 0);
  const flags = notes.filter((n) => n.flag && !isComplete(n)).length;
  $('#stats').textContent = notes.length ? `남은 할 일 ${left}개${flags ? ` · 🚩 ${flags}` : ''}` : '';
  const visible = notes.some(matches);
  const empty = $('#empty');
  empty.hidden = visible;
  empty.querySelector('b').textContent = notes.length ? '여기에 맞는 메모가 없어요' : '아직 메모가 없어요';
  empty.querySelector('span').innerHTML = notes.length
    ? '다른 필터를 눌러 보세요'
    : '오른쪽 아래 <b>+</b> 를 눌러<br>첫 할 일을 붙여 보세요';
}

function sizeBoard() {
  let w = 0, h = 0;
  for (const el of board.children) {
    w = Math.max(w, el.offsetLeft + el.offsetWidth);
    h = Math.max(h, el.offsetTop + el.offsetHeight);
  }
  board.style.width = `${w + 120}px`;
  board.style.height = `${h + 160}px`;
}

/* ---------- 정렬 ---------- */
function arrange(animate = true) {
  const noteW = board.firstElementChild?.offsetWidth || 196;
  const cols = Math.max(1, Math.floor((wrap.clientWidth - GAP) / (noteW + GAP)));
  const startX = Math.max(GAP, (wrap.clientWidth - cols * (noteW + GAP) + GAP) / 2);
  const heights = Array(cols).fill(GAP + 14);
  const score = (n) => {
    const d = daysLeft(n.due);
    return (isComplete(n) ? 1e6 : 0) + (n.flag ? 0 : 1e5) + (d === null ? 9e4 : d * 100);
  };
  const order = [...notes].sort((a, b) => score(a) - score(b) || a.created - b.created);
  for (const n of order) {
    const el = board.querySelector(`[data-id="${n.id}"]`);
    if (el.classList.contains('hide')) continue;
    const c = heights.indexOf(Math.min(...heights));
    n.x = Math.round(startX + c * (noteW + GAP));
    n.y = heights[c];
    heights[c] += el.offsetHeight + GAP + 10;
  }
  save();
  if (!animate) return render();
  for (const el of board.children) {
    el.style.transition = 'left .35s cubic-bezier(.2,.9,.3,1), top .35s cubic-bezier(.2,.9,.3,1)';
    const n = find(el.dataset.id);
    el.style.left = `${n.x}px`;
    el.style.top = `${n.y}px`;
  }
  wrap.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  setTimeout(render, 380);
}

/* ---------- 끌기 / 누르기 ---------- */
let drag = null;
board.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.note');
  if (!el || e.button > 0) return;
  const n = find(el.dataset.id);
  drag = { el, n, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false, pid: e.pointerId, target: e.target };
});
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    drag.el.setPointerCapture?.(drag.pid);
    drag.n.z = ++topZ;
    drag.el.style.zIndex = topZ;
    drag.el.classList.add('dragging');
  }
  drag.n.x = Math.max(4, drag.ox + dx);
  drag.n.y = Math.max(14, drag.oy + dy);
  drag.el.style.left = `${drag.n.x}px`;
  drag.el.style.top = `${drag.n.y}px`;
  autoScroll(e);
});
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

function endDrag(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const { el, n, moved, target } = drag;
  drag = null;
  if (moved) {
    el.classList.remove('dragging');
    save();
    sizeBoard();
    return;
  }
  if (e.type === 'pointercancel') return;
  const itemEl = target.closest('.n-item');
  if (itemEl) {
    const it = n.items.find((i) => i.id === itemEl.dataset.item);
    it.done = !it.done;
    save();
    render();
    if (isComplete(n)) toast(`"${n.title.trim() || '메모'}" 완료! 🎉`);
  } else {
    openEditor(n.id);
  }
}

function autoScroll(e) {
  const r = wrap.getBoundingClientRect();
  const edge = 40, speed = 12;
  if (e.clientX > r.right - edge) wrap.scrollLeft += speed;
  else if (e.clientX < r.left + edge) wrap.scrollLeft -= speed;
  if (e.clientY > r.bottom - edge) wrap.scrollTop += speed;
  else if (e.clientY < r.top + edge) wrap.scrollTop -= speed;
  const w = drag.n.x + drag.el.offsetWidth + 120, h = drag.n.y + drag.el.offsetHeight + 160;
  if (w > board.offsetWidth) board.style.width = `${w}px`;
  if (h > board.offsetHeight) board.style.height = `${h}px`;
}

/* ---------- 새 메모 ---------- */
$('#addBtn').addEventListener('click', () => {
  const used = new Set(notes.slice(-3).map((n) => n.color));
  const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
  const noteW = board.firstElementChild?.offsetWidth || 196;
  const n = {
    id: uid(), title: '', items: [], color, flag: filter === 'flag', due: null,
    created: Date.now(), z: ++topZ, rot: rot(),
    x: Math.round(wrap.scrollLeft + Math.max(GAP, (wrap.clientWidth - noteW) / 2 + (Math.random() * 40 - 20))),
    y: Math.round(wrap.scrollTop + 30 + Math.random() * 30),
  };
  notes.push(n);
  if (!matches(n)) setFilter('all');
  save();
  render();
  openEditor(n.id, true);
});

/* ---------- 편집 시트 ---------- */
const sheetBg = $('#sheetBg');
const titleInput = $('#titleInput');
const itemInput = $('#itemInput');
const editItems = $('#editItems');

COLORS.forEach((c) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.style.setProperty('--c', c);
  b.dataset.color = c;
  b.setAttribute('aria-label', '메모 색');
  $('#colors').append(b);
});

function openEditor(id, isNew = false) {
  editingId = id;
  const n = find(id);
  titleInput.value = n.title;
  $('#dueInput').value = n.due || '';
  itemInput.value = '';
  paintSheet();
  renderEditItems();
  sheetBg.hidden = false;
  setTimeout(() => (isNew ? titleInput : itemInput).focus({ preventScroll: true }), isNew ? 60 : 0);
  if (!isNew) document.activeElement?.blur();
}
function paintSheet() {
  const n = find(editingId);
  $('#sheet').style.setProperty('--c', n.color);
  $('#flagToggle').setAttribute('aria-pressed', String(n.flag));
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.dataset.color === n.color));
}
function renderEditItems(focusId) {
  const n = find(editingId);
  editItems.replaceChildren(...n.items.map((it) => {
    const li = document.createElement('li');
    li.className = 'edit-item' + (it.done ? ' done' : '');
    li.dataset.item = it.id;
    li.innerHTML = `<button type="button" class="chk" aria-label="완료">${CHECK}</button><input type="text" maxlength="120"><button type="button" class="del" aria-label="삭제">${XMARK}</button>`;
    li.querySelector('input').value = it.text;
    return li;
  }));
  if (focusId) {
    const inp = editItems.querySelector(`[data-item="${focusId}"] input`);
    inp?.focus();
    inp?.setSelectionRange(inp.value.length, inp.value.length);
  }
}
function commit() { save(); render(); }

function closeEditor() {
  if (!editingId) return;
  const n = find(editingId);
  n.items = n.items.filter((i) => i.text.trim());
  if (itemInput.value.trim()) n.items.push({ id: uid(), text: itemInput.value.trim(), done: false });
  if (isEmpty(n)) notes = notes.filter((x) => x !== n);
  editingId = null;
  sheetBg.hidden = true;
  commit();
}

titleInput.addEventListener('input', () => { find(editingId).title = titleInput.value; commit(); });
titleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); itemInput.focus(); }
});
$('#addItemForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = itemInput.value.trim();
  if (!text) return;
  find(editingId).items.push({ id: uid(), text, done: false });
  itemInput.value = '';
  renderEditItems();
  commit();
  editItems.lastElementChild?.scrollIntoView({ block: 'nearest' });
});
editItems.addEventListener('input', (e) => {
  const li = e.target.closest('.edit-item');
  find(editingId).items.find((i) => i.id === li.dataset.item).text = e.target.value;
  commit();
});
editItems.addEventListener('click', (e) => {
  const li = e.target.closest('.edit-item');
  if (!li) return;
  const n = find(editingId);
  const it = n.items.find((i) => i.id === li.dataset.item);
  if (e.target.closest('.chk')) {
    it.done = !it.done;
    li.classList.toggle('done', it.done);
    commit();
  } else if (e.target.closest('.del')) {
    n.items = n.items.filter((i) => i !== it);
    li.remove();
    commit();
  }
});
editItems.addEventListener('keydown', (e) => {
  const li = e.target.closest('.edit-item');
  if (!li || e.isComposing) return;
  const n = find(editingId);
  const idx = n.items.findIndex((i) => i.id === li.dataset.item);
  if (e.key === 'Enter') {
    e.preventDefault();
    const it = { id: uid(), text: '', done: false };
    n.items.splice(idx + 1, 0, it);
    renderEditItems(it.id);
  } else if (e.key === 'Backspace' && e.target.value === '') {
    e.preventDefault();
    n.items.splice(idx, 1);
    const prev = n.items[idx - 1];
    renderEditItems(prev?.id);
    if (!prev) titleInput.focus();
    commit();
  }
});
itemInput.addEventListener('keydown', (e) => {
  if (e.key === 'Backspace' && itemInput.value === '' && editItems.lastElementChild) {
    e.preventDefault();
    const inp = editItems.lastElementChild.querySelector('input');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
});

$('#flagToggle').addEventListener('click', () => {
  const n = find(editingId);
  n.flag = !n.flag;
  paintSheet();
  commit();
});
$('#colors').addEventListener('click', (e) => {
  const s = e.target.closest('.swatch');
  if (!s) return;
  find(editingId).color = s.dataset.color;
  paintSheet();
  commit();
});
$('#dueInput').addEventListener('change', (e) => { find(editingId).due = e.target.value || null; commit(); });
$('#dueClear').addEventListener('click', () => { $('#dueInput').value = ''; find(editingId).due = null; commit(); });
$('#doneBtn').addEventListener('click', closeEditor);
sheetBg.addEventListener('click', (e) => { if (e.target === sheetBg) closeEditor(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editingId) closeEditor(); });

$('#deleteBtn').addEventListener('click', () => {
  const idx = notes.findIndex((n) => n.id === editingId);
  const [removed] = notes.splice(idx, 1);
  editingId = null;
  sheetBg.hidden = true;
  commit();
  if (!isEmpty(removed)) {
    toast('메모를 뗐어요', () => { notes.splice(idx, 0, removed); commit(); });
  }
});

/* ---------- 필터 / 정렬 버튼 ---------- */
function setFilter(f) {
  filter = f;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.filter === f));
}
$('#filters').addEventListener('click', (e) => {
  const c = e.target.closest('.chip');
  if (!c) return;
  setFilter(c.dataset.filter);
  render();
});
$('#arrangeBtn').addEventListener('click', () => arrange());

/* ---------- 토스트 ---------- */
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  $('#toastMsg').textContent = msg;
  const btn = $('#toastAction');
  btn.hidden = !undo;
  btn.onclick = () => { undo?.(); t.hidden = true; };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), undo ? 5000 : 2200);
}

/* ---------- 시작 ---------- */
render();
// 처음 실행이거나 위치가 정해지지 않은 메모가 있으면 자동 정렬
if (notes.length && notes.every((n) => n.x === 0 && n.y === 0)) arrange(false);
// 날짜가 바뀌면 D-day 갱신
document.addEventListener('visibilitychange', () => { if (!document.hidden && !drag) render(); });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
