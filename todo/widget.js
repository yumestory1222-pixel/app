// 크롬 위젯: 할 일을 바로 적고 끝내는 작은 창. 다이어리와 같은 저장소(localStorage)를 써서 서로 바로 반영됨
import { dayText, durText, toHM, toKey, WEEK, weekday } from './dates.js';
import { esc, memo, REPEAT, titleHtml } from './book.js';
import { hexOf } from './colors.js';
import { catPills, editor, paintTail, palette, quickColors, tabDrag } from './edit.js';
import { applyFont } from './fonts.js';
import { parse } from './parse.js';
import * as store from './store.js';
import * as sync from './sync.js';
import { closeTrash, overTrash } from './trash.js';

const $ = (id) => document.getElementById(id);
let today = toKey(new Date());
let cat = '';                                    // 보고 있는 카테고리 탭. 새 스티커에도 붙음. 비었으면 전체
let skip = new Set();                            // 입력 해석에서 끈 종류
let undoSnap = null, toastTimer = 0, fresh = null;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const short = (s) => (s.length > 14 ? `${s.slice(0, 14)}…` : s);
const starOn = () => $('star').getAttribute('aria-pressed') === 'true';

function sticker(t) {
  if (t.memo) return memo(t, 0, 0, !!t.date);
  const bits = [t.time != null && toHM(t.time), t.dur && durText(t.dur), t.repeat && (t.repeat === 'weekly' ? `매주 ${WEEK[t.dow]}` : REPEAT[t.repeat]), t.tag && !store.catOf(t) && `#${t.tag}`, t.note && '메모'].filter(Boolean).join(' ');
  return `<div class="stk${t.id === fresh ? ' new' : ''}" data-id="${t.id}" style="--c:${hexOf(store.colorOf(t))}">
    <button class="txt"><span><span class="ttl">${titleHtml(t)}</span>${bits ? ` <small>${esc(bits)}</small>` : ''}</span></button>
    <button class="tail" aria-label="${esc(t.title)}, 끝냄으로 표시" title="끝냄으로 표시"></button></div>`;
}
function render() {
  const { leather, paper, size, font, color, quick } = store.state.settings, root = document.documentElement;
  Object.assign(root.dataset, { leather, paper });
  root.style.setProperty('--fs', size / 100);
  applyFont(font);
  if (cat && !store.catOf({ tag: cat })) cat = '';
  store.show(cat);
  $('cats').innerHTML = store.state.cats.length ? catPills(cat) : '';   // 위젯에서는 카테고리를 만들 수 없어 없으면 탭도 숨김
  showTail();
  $('swatches').innerHTML = quickColors(quick, cat ? '' : color);
  const pri = store.stack(true), list = store.stack(false);
  const now = store.day(today).filter((t) => !t.doneAt).sort((a, b) => (a.time ?? 1440) - (b.time ?? 1440) || a.row - b.row);
  const part = (id, name, l) => (l.length ? `<section data-zone="${id}" aria-label="${name}"><h2>${name}</h2>${l.map(sticker).join('')}</section>` : '');
  $('list').innerHTML = `<section class="box" data-zone="pri" aria-label="우선순위"><h2>우선순위</h2>${pri.map(sticker).join('') || '<p>먼저 할 일을 여기로 끌어 놓으세요</p>'}</section>`
    + part('day', '오늘 할 일', now) + `<section data-zone="todo" aria-label="TODO"><h2>TODO</h2>${list.map(sticker).join('') || `<p>${store.viewing() ? `${esc(store.viewing())} 스티커가 없어요` : '위 칸에 적으면 여기에 쌓여요'}</p>`}</section>` + `<section data-zone="cart" aria-label="비고"><h2>비고 <button type="button" data-memo>+ 메모</button></h2>${store.cart().map(sticker).join('') || '<p>메모를 적어 두세요. 오늘 할 일로 끌면 포스트잇이 돼요</p>'}</section>`;
  fresh = null;
}
function toast(msg, undo) {
  clearTimeout(toastTimer);
  $('toast').firstElementChild.textContent = msg;
  $('undo').hidden = !undo;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
/** 다이어리 탭에서 바꾼 것을 덮어쓰지 않도록 늘 새로 읽고 나서 바꿈 */
function change(fn) {
  store.load();
  const before = store.snapshot();
  const msg = fn();
  const ok = store.save();
  render();
  undoSnap = ok && msg ? before : null;
  if (!ok) toast('저장하지 못했어요. 크롬에서 이 사이트의 데이터 저장을 허용해 주세요.');
  else if (msg) toast(msg, true);              // 삭제했을 때만
  else $('toast').hidden = true;
}
$('undo').onclick = () => {
  if (undoSnap) { const look = store.state.settings; store.restore(undoSnap); store.state.settings = look; undoSnap = null; store.save(); render(); }
  $('toast').hidden = true;
};

function readInput() {
  const p = parse($('q').value, today, skip);
  if (!p.date && (p.time != null || p.repeat)) p.date = today;
  return { ...p, star: !!p.star || starOn() };
}
const nameOf = (date) => { const d = dayText(date, today); return d.near ? `${d.near} (${WEEK[weekday(date)]})` : d.full; };
const showTail = () => paintTail(store.tagFor(readInput().tag, cat));
function renderChips() {
  showTail();
  const p = readInput();
  document.querySelector('.writer').classList.toggle('pri-on', p.star);
  const chip = (kind, text) => (p.found.includes(kind) ? `<button type="button" class="chip" data-skip="${kind}" aria-label="${esc(text)}, 해석하지 않고 글자로 두기">${esc(text)}</button>` : `<span class="chip">${esc(text)}</span>`);
  $('chips').innerHTML = $('q').value.trim() ? [
    chip('date', p.date ? nameOf(p.date) : p.star ? '우선순위 칸' : 'Todo 스택'),
    p.time != null && chip('time', toHM(p.time)), p.dur && chip('dur', durText(p.dur)),
    p.repeat && chip('repeat', REPEAT[p.repeat]), p.tag && chip('tag', `#${p.tag}`), p.star && p.date && chip('star', '중요'),
  ].filter(Boolean).join('') : '';
}
$('q').oninput = () => { if (!$('q').value.trim()) skip = new Set(); renderChips(); };
$('chips').onclick = (e) => {
  const b = e.target.closest('[data-skip]');
  if (b) { skip.add(b.dataset.skip); renderChips(); $('q').focus(); }
};
// 다시 누를 때까지 켜 둠. 위젯은 다른 곳을 누르면 닫히므로 이 기기에 적어 둠
const STAR_KEY = 'todo-stack-widget-star';
$('star').onclick = () => {
  $('star').setAttribute('aria-pressed', !starOn());
  try { if (starOn()) localStorage.setItem(STAR_KEY, '1'); else localStorage.removeItem(STAR_KEY); } catch { /* 닫으면 꺼짐 */ }
  renderChips();
  $('q').focus();
};
try { $('star').setAttribute('aria-pressed', localStorage.getItem(STAR_KEY) === '1'); } catch { /* 꺼진 채로 */ }
$('swatches').onclick = (e) => {
  const b = e.target.closest('[data-color]');
  if (b) useColor(b.dataset.color);
};
function useColor(c) { cat = ''; change(() => { store.pickColor(c); return ''; }); $('q').focus(); }
palette(useColor);
tabDrag($('cats'), (names) => change(() => { store.orderCats(names); }));
$('cats').onclick = (e) => {
  const b = e.target.closest('[data-cat]');
  if (b) { cat = b.dataset.cat; render(); $('q').focus(); }
};
$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('q').value.trim();
  if (!raw) return $('q').focus();
  const p = readInput();
  change(() => {
    const t = store.add({ ...p, title: p.title || raw, tag: store.tagFor(p.tag, cat), color: store.state.settings.color });
    fresh = t.id;
    if (!store.seen(t)) cat = store.catOf(t)?.name ?? '';      // 다른 카테고리로 적었으면 그 탭으로
  });
  $('q').value = '';
  skip = new Set();
  renderChips();
  $('q').focus();
};
const openEdit = editor(change);
$('list').onclick = (e) => {
  if (dragged) return;
  const link = e.target.closest('.lnk');
  if (link) return void open(link.dataset.url, '_blank', 'noopener');
  if (e.target.closest('[data-memo]')) return openEdit({ memo: true, title: '', tag: store.tagFor('', cat), color: store.state.settings.color });
  const id = e.target.closest('.txt, .tail')?.closest('[data-id]').dataset.id;
  if (!id) return;
  if (e.target.closest('.txt')) return openEdit(store.get(id));
  change(() => {
    const t = store.get(id);
    if (t && !t.doneAt) store.complete(t, today, nowMin(), today);
  });
};

/* ---------- 끌어서 우선순위·TODO로 옮기기 (마우스: 바로, 손가락: 길게 눌러서) ---------- */
let press = null, drag = null, dragged = false;
$('list').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.stk');
  if (!el || e.button) return;
  dragged = false;
  press = { el, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType === 'touch', timer: 0 };
  if (press.touch) press.timer = setTimeout(startDrag, 230);
});
function startDrag() {
  const { el, x, y, id } = press, r = el.getBoundingClientRect(), ghost = el.cloneNode(true);
  ghost.classList.add('held');
  ghost.style.width = `${r.width}px`;
  document.body.append(ghost);
  el.classList.add('dragging');
  document.body.classList.add('drag');
  drag = { el, ghost, dx: x - r.x, dy: y - r.y, x, y, drop: null };
  try { $('list').setPointerCapture(id); } catch { /* 그 사이 손을 뗀 경우 */ }
  moveDrag();
  requestAnimationFrame(autoScroll);
}
function moveDrag() {
  const { el, ghost, dx, dy, x, y } = drag, mid = y - dy + el.offsetHeight / 2;
  ghost.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(-1.5deg)`;
  document.querySelector('.dropline')?.remove();
  document.querySelector('.over')?.classList.remove('over');
  drag.drop = null;
  drag.trash = overTrash(x, y);
  if (drag.trash || x < -30 || x > innerWidth + 30) return;    // 창 밖으로 끌고 나가 놓으면 취소
  const gap = (n) => { const r = n.getBoundingClientRect(); return Math.max(r.top - mid, 0, mid - r.bottom); };
  const zone = [...document.querySelectorAll('[data-zone]')].reduce((a, b) => (gap(b) < gap(a) ? b : a));
  const others = [...zone.querySelectorAll('.stk')].filter((n) => n !== el);
  const before = others.find((n) => { const r = n.getBoundingClientRect(); return mid < r.top + r.height / 2; });
  drag.drop = { zone: zone.dataset.zone, from: el.closest('[data-zone]').dataset.zone, index: before ? others.indexOf(before) : others.length };
  zone.classList.add('over');
  if (zone.dataset.zone === 'day') return;       // 오늘 할 일은 순서를 고르지 않음
  const line = document.createElement('div');
  line.className = 'dropline';
  if (before) before.before(line); else zone.append(line);
}
function autoScroll() {                          // 위아래 끝에 닿으면 따라 움직임
  if (!drag) return;
  const v = drag.trash ? 0 : drag.y < 40 ? -7 : drag.y > innerHeight - 40 ? 7 : 0;
  if (v) { scrollBy(0, v); moveDrag(); }
  requestAnimationFrame(autoScroll);
}
function endDrag(commit) {
  clearTimeout(press?.timer);
  press = null;
  if (!drag) return;
  const { el, ghost, drop, trash } = drag;
  drag = null;
  dragged = true;                                // 놓을 때 색 꼬리가 눌린 것으로 되지 않게
  setTimeout(() => { dragged = false; });
  ghost.remove();
  el.classList.remove('dragging');
  document.body.classList.remove('drag');
  closeTrash();
  document.querySelector('.dropline')?.remove();
  document.querySelector('.over')?.classList.remove('over');
  if (commit && trash) return change(() => {
    const t = store.get(el.dataset.id);
    if (!t) return '';
    store.remove(t.id);
    return `“${short(t.title)}” 삭제했어요`;
  });
  if (!commit || !drop) return;
  const { zone, from, index } = drop;
  if (zone === from && zone === 'day') return;
  change(() => {
    const t = store.get(el.dataset.id);
    if (!t || t.doneAt) return;
    if (zone === 'day') store.stick(t, today);
    else if (zone === 'cart') store.toCart(t, index);
    else store.toStack(t, index, zone === 'pri');
  });
}
document.addEventListener('pointermove', (e) => {
  if (e.pointerId !== press?.id) return;
  if (drag) { drag.x = e.clientX; drag.y = e.clientY; return moveDrag(); }
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < (press.touch ? 10 : 5)) return;
  if (press.touch) { clearTimeout(press.timer); press = null; } else startDrag();   // 손가락을 바로 움직이면 스크롤
});
document.addEventListener('pointerup', (e) => { if (e.pointerId === press?.id) endDrag(true); });
document.addEventListener('pointercancel', (e) => { if (e.pointerId === press?.id) endDrag(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); endDrag(false); } });
$('list').addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
$('list').addEventListener('contextmenu', (e) => { if (press?.touch) e.preventDefault(); });

function refresh() {                              // 다이어리나 다른 기기에서 바꾼 내용 반영
  endDrag(false);
  undoSnap = null;
  $('toast').hidden = true;
  render();
}
addEventListener('storage', (e) => {
  if (e.key !== store.STORE_KEY && e.key !== null) return;
  store.load();
  refresh();
});
setInterval(() => {                              // 옆에 고정해 둔 채 자정이 지나면 오늘을 바꿈
  const now = toKey(new Date());
  if (now !== today && !drag) { today = now; render(); renderChips(); }
}, 5000);

store.load();
render();
$('q').focus();
sync.start({ changed: refresh, busy: () => !!drag });   // 다이어리에서 로그인해 두었으면 위젯도 주고받음
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
