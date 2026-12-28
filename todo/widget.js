// 크롬 위젯: 할 일을 바로 적고 끝내는 작은 창. 다이어리와 같은 저장소(localStorage)를 써서 서로 바로 반영됨
import { dayText, durText, hourText, toHM, toKey, WEEK, weekday } from './dates.js';
import { esc, REPEAT } from './book.js';
import { hexOf, PALETTE } from './colors.js';
import { applyFont } from './fonts.js';
import { parse } from './parse.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
let today = toKey(new Date());
let skip = new Set();                            // 입력 해석에서 끈 종류
let undoSnap = null, toastTimer = 0, fresh = null;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const short = (s) => (s.length > 14 ? `${s.slice(0, 14)}…` : s);
const starOn = () => $('star').getAttribute('aria-pressed') === 'true';

function sticker(t) {
  const bits = [t.time != null && toHM(t.time), t.dur && durText(t.dur), t.repeat && (t.repeat === 'weekly' ? `매주 ${WEEK[t.dow]}` : REPEAT[t.repeat]), t.tag && `#${t.tag}`].filter(Boolean).join(' ');
  return `<div class="stk${t.id === fresh ? ' new' : ''}" data-id="${t.id}" style="--c:${hexOf(t.color)}">
    <div class="txt"><span class="ttl${t.star ? ' star' : ''}">${esc(t.title)}</span>${bits ? ` <small>${esc(bits)}</small>` : ''}</div>
    <button class="tail" aria-label="${esc(t.title)}, 끝냄으로 표시" title="끝냄으로 표시"></button></div>`;
}
function render() {
  const { leather, paper, size, font, color, quick } = store.state.settings, root = document.documentElement;
  Object.assign(root.dataset, { leather, paper });
  root.style.setProperty('--fs', size / 100);
  applyFont(font);
  $('writerTail').style.setProperty('--c', hexOf(color));
  $('swatches').innerHTML = quick.map((c) => `<button type="button" style="--c:${hexOf(c)}" data-color="${c}" aria-pressed="${c === color}" aria-label="${PALETTE.get(c).name}"></button>`).join('');
  const pri = store.stack(true), list = store.stack(false);
  const now = store.day(today).filter((t) => !t.doneAt).sort((a, b) => (a.time ?? 1440) - (b.time ?? 1440) || a.row - b.row);
  const part = (name, l) => (l.length ? `<h2>${name}</h2>${l.map(sticker).join('')}` : '');
  $('list').innerHTML = `<section class="box" aria-label="우선순위"><h2>우선순위</h2>${pri.map(sticker).join('') || '<p>먼저 할 일이 없어요</p>'}</section>`
    + part('오늘 할 일', now) + `<h2>TODO</h2>${list.map(sticker).join('') || '<p>위 칸에 적으면 여기에 쌓여요</p>'}` + part('일정대기', store.waiting());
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
  else if (msg) toast(msg, true);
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
function renderChips() {
  const p = readInput();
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
$('star').onclick = () => { $('star').setAttribute('aria-pressed', !starOn()); renderChips(); $('q').focus(); };
$('swatches').onclick = (e) => {
  const b = e.target.closest('[data-color]');
  if (b) { change(() => { store.pickColor(b.dataset.color); return ''; }); $('q').focus(); }
};
$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('q').value.trim();
  if (!raw) return $('q').focus();
  const p = readInput();
  change(() => {
    const t = store.add({ ...p, title: p.title || raw, color: store.state.settings.color });
    fresh = t.id;
    return `“${short(t.title)}” ${t.date ? `${nameOf(t.date)}에 붙였어요` : t.star ? '우선순위 칸에 쌓았어요' : 'Todo 스택에 쌓았어요'}`;
  });
  $('q').value = '';
  skip = new Set();
  $('star').setAttribute('aria-pressed', false);
  renderChips();
  $('q').focus();
};
$('list').onclick = (e) => {
  const id = e.target.closest('.tail')?.closest('[data-id]').dataset.id;
  if (!id) return;
  change(() => {
    const t = store.get(id);
    if (!t || t.doneAt) return '';
    store.complete(t, today, nowMin(), today);
    return `“${short(t.title)}” ${hourText(nowMin())}에 끝냈어요`;
  });
};

addEventListener('storage', (e) => {              // 다이어리에서 바꾼 내용 반영
  if (e.key !== store.STORE_KEY && e.key !== null) return;
  undoSnap = null;
  $('toast').hidden = true;
  store.load();
  render();
});
setInterval(() => {                              // 옆에 고정해 둔 채 자정이 지나면 오늘을 바꿈
  const now = toKey(new Date());
  if (now !== today) { today = now; render(); renderChips(); }
}, 5000);

store.load();
render();
$('q').focus();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
