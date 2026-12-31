import { addDays, dayText, durText, fromHM, fromKey, monday, toHM, toKey, weekday, hourText, WEEK } from './dates.js';
import { dayPage, esc, page, REPEAT, rowsFor, todoTop } from './book.js';
import { hexOf, PALETTE } from './colors.js';
import { ALL, catPills, colorGrid, editor, fillCats, quickColors, tabDrag } from './edit.js';
import { applyFont, FONTS, fontOf } from './fonts.js';
import { parse } from './parse.js';
import * as store from './store.js';
import * as sync from './sync.js';
import { closeTrash, overTrash } from './trash.js';

const $ = (id) => document.getElementById(id);
const FLIP_MS = 750;

let today = toKey(new Date());
let week = monday(today);                        // 펼친 주의 월요일
let day = today;                                 // 휴대폰에서 보이는 날
let target = null;                               // 빈 줄을 눌러 고른 자리 {date, row}, 장바구니면 {cart: true}
let skip = new Set();                            // 입력 해석에서 끈 종류
let undoSnap = null;
let toastTimer = 0;
let editing = null, editColor = '';
let panel = 'todo';                              // 스택 칸에 보이는 것: todo | routine
let when = null;                                 // 루틴을 적을 때 고른 주기 {freq, dows, md}
let cat = '';                                    // 보고 있는 카테고리 탭. 새 스티커에도 붙음. 비었으면 전체
let drag = null, press = null;
let flipping = false;
let arrive = null;                               // 책장이 다 넘어간 뒤 할 일

const single = matchMedia('(max-width: 760px)');  // 휴대폰: 하루씩
const above = matchMedia('(max-width: 1040px)');  // 휴대폰과 세로로 든 태블릿: Todo 스택을 다이어리 위에
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dayName = (date) => { if (!date) return 'Todo 스택'; const d = dayText(date, today); return d.near || d.full; };

/* ---------- 화면 ---------- */
// 넓은 화면은 Todo 스택이 토요일 옆 칸에, 휴대폰과 좁은 태블릿은 다이어리 위에 있음
const withPanel = () => !above.matches && panel;
const rowsOf = (wk) => rowsFor(wk, withPanel(), today);
function paint(which, wk = week, rows = rowsOf(wk)) { $(which).innerHTML = page(which, wk, rows, today, target, withPanel()); }
function render() {
  if (cat && !store.catOf({ tag: cat })) cat = '';   // 그 사이 지우거나 이름을 바꾼 카테고리
  store.show(cat);
  if (single.matches) { $('left').innerHTML = ''; $('right').innerHTML = dayPage(day, today, target); } else { paint('left'); paint('right'); }
  if ($('binDlg').open) renderBin();
  if ($('calDlg').open) renderCal();
  $('goToday').textContent = single.matches ? '오늘' : '이번 주';
  $('todoTop').hidden = !above.matches;
  $('todoTop').innerHTML = above.matches ? todoTop(week, panel, today) : '';
  const n = store.overdue(today).length;
  $('overdue').hidden = !n;
  $('overdue').innerHTML = n ? `<span>지난 날에 못 끝낸 스티커가 ${n}장 있어요.</span><button class="deskbtn small" data-act="rollover">오늘로 옮겨 붙이기</button>` : '';
  const { addTo, color, quick } = store.state.settings;
  $('addTo').hidden = panel === 'routine';
  $('q').placeholder = panel === 'routine' ? '루틴 적기 (예: 물 마시기)' : target?.cart ? '장바구니에 담기 (예: 우유)' : '할 일 적기 (예: 내일 3시 치과 #개인)';
  $('addTo').textContent = addTo === 'top' ? '스택 맨 위에 쌓기' : '스택 맨 아래에 쌓기';
  $('cats').innerHTML = `${catPills(cat)}<button type="button" class="cat more" data-cats title="카테고리 만들고 고치기" aria-label="카테고리 만들고 고치기">+<span> 카테고리</span></button>`;
  paintTail();
  $('swatches').innerHTML = `${quickColors(quick, cat ? '' : color)}<button type="button" class="more" data-palette aria-label="색 모두 보기">+</button>`;
}

/** 적는 중인 스티커의 색을 입력 칸 꼬리에 보임 */
function paintTail() { $('writer').style.setProperty('--c', hexOf(store.colorOf({ tag: (panel !== 'routine' && readInput().tag) || cat, color: store.state.settings.color }))); }

/* ---------- 책장 넘기기 ---------- */
/** date가 있는 곳을 펼침. 넓은 화면은 그 주, 휴대폰은 그 날 */
function goTo(date) {
  const wk = monday(date);
  if (flipping || (single.matches ? date === day : wk === week)) return;
  const dir = date > day ? 1 : -1, old = { week, day };
  const rows = Math.max(rowsOf(week), rowsOf(wk));
  const dayFace = (d) => `<div class="page right">${dayPage(d, today, null)}</div>`;
  const face = (w, s, cls = '') => `<div class="page ${s} ${cls}">${page(s, w, rows, today, null, withPanel())}</div>`;
  week = wk; day = date;
  if (target?.date && (single.matches ? target.date !== day : monday(target.date) !== week)) { target = null; renderChips(); }
  if (calm.matches) return render();

  const leaf = document.createElement('div');
  leaf.className = `leaf ${dir > 0 || single.matches ? 'fwd' : 'back'}`;
  leaf.inert = true;
  let frames;
  if (single.matches) {
    // 하루만 보일 때: 앞으로는 지금 날이 넘어가고, 뒤로는 전날이 다시 덮임
    leaf.innerHTML = dayFace(dir > 0 ? old.day : day);
    frames = dir > 0 ? [0, -100] : [-100, 0];
    if (dir > 0) render();
  } else {
    leaf.innerHTML = dir > 0 ? face(old.week, 'right') + face(wk, 'left', 'rev') : face(old.week, 'left') + face(wk, 'right', 'rev');
    frames = dir > 0 ? [0, -180] : [0, 180];
    paint(dir > 0 ? 'right' : 'left', wk, rows);
    paint(dir > 0 ? 'left' : 'right', old.week, rows);
  }
  leaf.querySelectorAll('.page').forEach((p) => p.insertAdjacentHTML('beforeend', '<div class="shade"></div>'));
  flipping = true;
  $('book').append(leaf);
  const opt = { duration: single.matches ? 480 : FLIP_MS, easing: 'cubic-bezier(.45, .05, .3, 1)', fill: 'forwards' };
  leaf.querySelectorAll('.shade').forEach((s) => s.animate({ opacity: [0, .22, 0] }, opt));
  const anim = leaf.animate({ transform: frames.map((d) => `rotateY(${d}deg)`) }, opt);
  const end = () => { if (!flipping) return; flipping = false; leaf.remove(); render(); arrive?.(); arrive = null; if (drag) { dragMove(); if (drag.released) endDrag(true); } };
  anim.onfinish = end;
  setTimeout(end, opt.duration + 300);           // 화면이 가려져 애니메이션이 멈춰도 끝나도록
}
function turn(dir) {
  goTo(addDays(day, single.matches ? dir : dir * 7));
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-turn]'); if (b) turn(+b.dataset.turn); });
$('goToday').onclick = () => goTo(today);

/* ---------- 달력: 날짜를 누르면 그 날을 펼침 ---------- */
let calMonth = '';                               // 보고 있는 달의 1일
function renderCal() {
  const first = fromKey(calMonth), month = first.getMonth(), from = monday(calMonth);
  const next = toKey(new Date(first.getFullYear(), month + 1, 1)), days = [];
  for (let d = from; d < next || days.length % 7; d = addDays(d, 1)) days.push(d);
  $('calTitle').textContent = `${first.getFullYear()}년 ${month + 1}월`;
  $('calGrid').innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${WEEK[d]}</span>`).join('') + days.map((d) => {
    const list = store.day(d), left = list.filter((t) => !t.doneAt).length;
    const on = single.matches ? d === day : monday(d) === week;       // 지금 펼쳐진 날(넓은 화면은 그 주)
    const cls = [on && 'on', d === today && 'today', fromKey(d).getMonth() !== month && 'out'].filter(Boolean).join(' ');
    return `<button data-day="${d}" class="${cls}"${d === today ? ' aria-current="date"' : ''} aria-label="${dayText(d, today).full}${list.length ? `, 할 일 ${list.length}개${left ? '' : ' 모두 끝냄'}` : ''}">${+d.slice(8)}${list.length ? `<i${left ? '' : ' class="done"'}></i>` : ''}</button>`;
  }).join('');
}
function showDay(date) {
  $('calDlg').close();
  arrive = () => {
    if (above.matches) $('book').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });      // Todo 스택이 위에 있어 다이어리가 아래로 밀려 있음
    if (!single.matches) document.querySelector(live(`[data-date="${date}"]`)).closest('.daycol').animate({ backgroundColor: ['#f5c84a80', '#f5c84a80', '#f5c84a00'] }, 1600);   // 고른 날을 잠깐 표시
  };
  goTo(date);
  if (!flipping) { arrive(); arrive = null; }    // 이미 펼쳐진 주
}
$('openCal').onclick = () => { calMonth = `${(single.matches || monday(today) !== week ? day : today).slice(0, 8)}01`; renderCal(); $('calDlg').showModal(); $('calGrid').querySelector('.today, .on')?.focus(); };
$('calDlg').onclick = (e) => {
  const b = e.target.closest('[data-month], [data-day]');
  if (e.target === $('calToday')) return showDay(today);
  if (b?.dataset.day) return showDay(b.dataset.day);
  if (b) { const d = fromKey(calMonth); calMonth = toKey(new Date(d.getFullYear(), d.getMonth() + +b.dataset.month, 1)); renderCal(); }
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { endDrag(false); if (target) { target = null; render(); renderChips(); } }
  if (e.target.closest('input, textarea, select, dialog') || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowLeft') turn(-1);
  if (e.key === 'ArrowRight') turn(1);
});
single.addEventListener('change', render);
above.addEventListener('change', render);

/* ---------- 바꾸기 + 되돌리기 ---------- */
function toast(msg, undo = false) {
  $('toast').firstElementChild.textContent = msg;
  $('undo').hidden = !undo;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 7000 : 4000);
}
/** 넘어가는 장(.leaf)을 뺀, 지금 펼쳐진 곳에서 찾는 선택자 */
const live = (s) => `#book > .page ${s}, #todoTop ${s}`;
/** 스티커가 옮겨 붙는 모습 */
const rects = () => new Map([...document.querySelectorAll(live('.stk'))].map((n) => [n.dataset.id, n.getBoundingClientRect()]));
function slide(from) {
  if (calm.matches) return;
  for (const [id, r] of rects()) {
    const o = from.get(id);
    if (!o || !o.width || !r.width || (Math.abs(o.x - r.x) < 1 && Math.abs(o.y - r.y) < 1)) continue;
    const el = document.querySelector(live(`[data-id="${id}"]`));
    el.animate([{ transform: `translate(${o.x - r.x}px, ${o.y - r.y}px)`, zIndex: 9 }, { transform: 'none', zIndex: 9 }], { duration: 320, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  }
}
/** 바꾸고 저장. fn이 글을 돌려주면 되돌리기 단추와 함께 알림. 알림은 삭제·휴지통·백업 불러오기에만 씀 */
function change(fn, dropped) {
  const before = store.snapshot();
  const from = rects();
  if (dropped) from.set(dropped.id, dropped.at);  // 놓은 자리에서부터 움직이도록
  const msg = fn();
  const ok = store.save();
  render();
  slide(from);
  if (!ok) toast('저장 공간이 없어 저장하지 못했어요. 백업 버튼으로 백업해 두세요.');
  else if (msg) { undoSnap = before; toast(msg, true); }
  else { undoSnap = null; $('toast').hidden = true; }
}
$('undo').onclick = () => {
  if (undoSnap) { const look = store.state.settings; store.restore(undoSnap); store.state.settings = look; undoSnap = null; store.save(); render(); }
  $('toast').hidden = true;
};
const short = (s) => (s.length > 18 ? `${s.slice(0, 18)}…` : s);

/* ---------- 입력 ---------- */
function readInput() {
  if (target?.cart) return { title: $('q').value.trim(), found: [] };   // 살 것은 적은 그대로
  const p = parse($('q').value, today, skip);
  if (!p.date && !p.found.includes('date')) p.date = target?.date ?? (p.time != null || p.repeat ? today : null);
  if (!p.date && (p.time != null || p.repeat)) p.date = today;
  return p;
}
/** 루틴 스택을 볼 때의 입력: "매주 월요일 9시 분리수거"처럼 적거나 아래 버튼으로 주기를 고름 */
const EVERY_YEAR = /(?<=^|\s)(?:매년|해마다)(?=\s|$)/;
const EVERY = /(?<=^|\s)(?:매일|매년|해마다|평일마다|매주(?: ?[일월화수목금토]요일(?:마다)?)?)(?=\s|$)/;
const firstWhen = () => ({ freq: 'daily', dows: [weekday(today)], md: today.slice(5) });
function readRoutine() {
  const raw = $('q').value, yearly = EVERY_YEAR.test(raw), w = { ...(when || firstWhen()) };
  if (yearly) w.freq = 'yearly';
  const off = new Set([...skip, 'dur', 'tag', 'star']);
  let p = parse(raw.replace(EVERY_YEAR, ' '), today, new Set([...off, 'date']));
  if (p.repeat && !yearly) w.freq = p.repeat === 'daily' ? 'daily' : 'weekly';
  if (w.freq !== 'daily') p = parse(raw.replace(EVERY_YEAR, ' '), today, off);     // 매일이면 "3일" 같은 날짜는 글자로 둠
  if (p.repeat === 'weekdays') w.dows = [1, 2, 3, 4, 5];
  else if (p.date && w.freq === 'weekly') w.dows = [weekday(p.date)];
  else if (p.date && w.freq === 'yearly') w.md = p.date.slice(5);
  return { ...w, title: p.title, time: p.time ?? null, found: p.found };
}
/** 주기 고르는 버튼들. 입력 줄과 수정 창에서 같이 씀 */
const whenPicker = (w) => `<span class="seg" role="group" aria-label="주기">${Object.entries(store.FREQ).map(([id, name]) => `<button type="button" data-freq="${id}" aria-pressed="${id === w.freq}">${name}</button>`).join('')}</span>`
  + (w.freq === 'weekly' ? `<span class="seg" role="group" aria-label="요일">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" data-dow="${d}" aria-pressed="${w.dows.includes(d)}" aria-label="${WEEK[d]}요일">${WEEK[d]}</button>`).join('')}</span>` : '')
  + (w.freq === 'yearly' ? `<input type="date" data-md value="${yearDate(w.md)}" aria-label="매년 하는 날">` : '');
const yearDate = (md) => `${md === '02-29' ? 2024 : today.slice(0, 4)}-${md}`;
/** 버튼을 누른 결과. 매주는 요일이 하나는 남도록 */
function pickWhen(w, b) {
  if (b.dataset.freq) return { ...w, freq: b.dataset.freq };
  const d = +b.dataset.dow, dows = w.dows.includes(d) ? w.dows.filter((x) => x !== d) : [...w.dows, d];
  return dows.length ? { ...w, dows } : w;
}
function setPanel(id) {
  panel = id;
  if (id === 'routine') target = null;
  skip = new Set();
  render();
  renderChips();
}
function renderChips() {
  paintTail();
  $('writer').classList.toggle('pri-on', panel !== 'routine' && !!readInput().star);   // 우선순위로 적는 중이면 빨간 테두리
  if (panel === 'routine') {
    const r = readRoutine();
    $('chips').innerHTML = whenPicker(r) + (r.time != null ? `<button type="button" class="chip" data-skip="time" aria-label="${toHM(r.time)}, 해석하지 않고 글자로 두기">${toHM(r.time)}</button>` : '');
    return;
  }
  const p = readInput();
  if (target?.cart) {
    $('chips').innerHTML = '<button type="button" class="chip" data-untarget aria-label="장바구니에 담기 그만">장바구니에 담아요</button>';
    return;
  }
  if (!$('q').value.trim()) {
    $('chips').innerHTML = target ? `<button type="button" class="chip" data-untarget aria-label="고른 자리 취소">${esc(dayName(target.date))} 빈 줄에 붙여요</button>` : 'Todo 스택에 쌓여요. 빈 줄을 누르면 그 자리에 붙어요.';
    return;
  }
  const chip = (kind, text) => (p.found.includes(kind)
    ? `<button type="button" class="chip" data-skip="${kind}" aria-label="${esc(text)}, 해석하지 않고 글자로 두기">${esc(text)}</button>`
    : `<span class="chip">${esc(text)}</span>`);
  const d = p.date && dayText(p.date, today);
  $('chips').innerHTML = [
    chip('date', d ? (d.near ? `${d.near} (${WEEK[weekday(p.date)]})` : d.full) : 'Todo 스택'),
    p.time != null && chip('time', toHM(p.time)),
    p.dur && chip('dur', durText(p.dur)),
    p.repeat && chip('repeat', REPEAT[p.repeat]),
    p.tag && chip('tag', `#${p.tag}`),
    p.star && chip('star', p.date ? '중요' : '우선순위'),
  ].filter(Boolean).join('');
}
$('q').oninput = () => { if (!$('q').value.trim()) skip = new Set(); renderChips(); };
$('chips').onclick = (e) => {
  const pick = e.target.closest('[data-freq], [data-dow]');
  if (pick) {
    const key = pick.dataset.freq ? `[data-freq=${pick.dataset.freq}]` : `[data-dow="${pick.dataset.dow}"]`;
    const { freq, dows, md, time } = readRoutine();
    when = pickWhen({ freq, dows, md }, pick);
    $('q').value = $('q').value.replace(EVERY, ' ').replace(/\s+/g, ' ').trimStart();   // 적은 주기보다 누른 주기를 따름
    renderChips();
    return $('chips').querySelector(key)?.focus();
  }
  const b = e.target.closest('[data-skip], [data-untarget]');
  if (!b) return;
  if (b.dataset.skip) skip.add(b.dataset.skip); else { target = null; render(); }
  renderChips();
  $('q').focus();
};
$('chips').onchange = (e) => {
  if (!e.target.matches('[data-md]') || !e.target.value) return;
  const { freq, dows } = readRoutine();
  when = { freq, dows, md: e.target.value.slice(5) };
};
$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('q').value.trim();
  if (!raw) return $('q').focus();
  if (panel === 'routine') {
    const r = readRoutine();
    $('q').value = '';
    skip = new Set();
    when = { freq: r.freq, dows: r.dows, md: r.md };   // 같은 주기로 이어서 적기 쉽게
    change(() => { store.saveRoutine({ ...r, title: r.title || raw, tag: cat, color: store.state.settings.color }); return ''; });
    return renderChips();
  }
  const p = readInput(), at = target;
  $('q').value = '';
  skip = new Set();
  if (at?.cart) change(() => { store.add({ title: raw, cart: true, tag: cat, color: store.state.settings.color }); });   // 이어서 담기 쉽게 자리를 그대로 둠
  else target = null, change(() => {
    const here = at?.date === p.date;             // 다른 날짜를 적었으면 고른 자리 대신 그 날에
    reveal(store.add({ ...p, title: p.title || raw, tag: p.tag || cat, color: store.state.settings.color }, at && here ? at.row : null));
  });
  renderChips();
};
$('swatches').onclick = (e) => {
  if (e.target.closest('[data-palette]')) return openPalette();
  const b = e.target.closest('[data-color]');
  if (b) useColor(b.dataset.color);
};
const coarse = matchMedia('(pointer: coarse)');
/** 방금 생긴 것이 보고 있는 탭에 없으면 그 카테고리 탭(없으면 전체)으로 옮겨 보여 줌 */
function reveal(it) { if (it && !store.seen(it)) cat = store.catOf(it)?.name ?? ''; }
function useColor(c) { cat = ''; store.pickColor(c); store.save(); render(); $('q').focus(); }
function openPalette() {
  $('allColors').innerHTML = colorGrid(store.state.settings.color);
  $('colorDlg').showModal();
  $('allColors').querySelector('[aria-pressed=true]').focus();
}
$('writerTail').onclick = openPalette;
$('allColors').onclick = (e) => {
  const b = e.target.closest('[data-color]');
  if (b) { $('colorDlg').close(); useColor(b.dataset.color); }
};
tabDrag($('cats'), (names) => change(() => { store.orderCats(names); }));
$('cats').onclick = (e) => {
  if (e.target.closest('[data-cats]')) { fillCat(); return $('catDlg').showModal(); }
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  cat = b.dataset.cat;
  render();
  if (!coarse.matches) $('q').focus();            // 손가락으로 볼 때 자판이 화면을 가리지 않게
};
$('addTo').onclick = () => { store.state.settings.addTo = store.state.settings.addTo === 'top' ? 'bottom' : 'top'; store.save(); render(); };

/* ---------- 스티커 동작 ---------- */
const finish = (t, date, min) => change(() => { store.complete(t, date, min, today); });
/** 색 꼬리: 안 끝낸 일은 지금 시간을 적고, 끝낸 일이나 지난 날의 일은 시간을 고르게 함 */
function tail(t) {
  if (t.cart) return change(() => { store.buy(t); });
  if (!t.doneAt && !(t.date && t.date < today)) return finish(t, today, nowMin());
  editing = t.id;
  $('hourName').textContent = `${t.title} · ${dayText(t.date, today).full}`;
  $('hourGrid').style.setProperty('--c', hexOf(store.colorOf(t)));
  const cur = t.doneAt ? Math.floor(store.minOf(t.doneAt) / 60) : -1;
  $('hourGrid').innerHTML = [['오전', 0], ['오후', 12]].map(([name, from]) => `<span>${name}</span>` + Array.from({ length: 12 }, (_, i) =>
    `<button data-hour="${from + i}" aria-pressed="${from + i === cur}" aria-label="${name} ${hourText((from + i) * 60)}">${hourText((from + i) * 60)}</button>`).join('')).join('');
  $('reopen').hidden = !t.doneAt;
  $('hourDlg').showModal();
}
$('hourGrid').onclick = (e) => {
  const b = e.target.closest('[data-hour]'), t = store.get(editing);
  if (!b) return;
  $('hourDlg').close();
  if (t) finish(t, t.date, +b.dataset.hour * 60);
};
$('reopen').onclick = () => {
  const t = store.get(editing);
  $('hourDlg').close();
  if (t) change(() => { store.reopen(t); });
};
/** 루틴·미리보기 스티커의 id "r:루틴:날짜"를 풂 */
function routineAt(id) {
  if (!id.startsWith('r:')) return null;
  const [, rid, slot] = id.split(':'), r = store.routine(rid);
  return r && { r, slot, task: store.made(r, slot) };
}
/** 루틴의 색 꼬리: 안 끝냈으면 그 몫의 스티커를 오늘 칸에 만들어 끝냄 */
function routineTail({ r, slot, task }, el) {
  if (task) return tail(task);
  const row = el.classList.contains('plan') && slot === today ? +el.style.getPropertyValue('--r') : null;
  change(() => {
    const t = store.fromRoutine(r, today, row, today, slot);
    store.complete(t, today, nowMin(), today);
  });
}
function rollover() {
  change(() => {
    const list = store.overdue(today);
    list.forEach((t) => { t.time = null; store.stick(t, today); });      // 지난 시각은 뜻이 없어 지움
  });
  goTo(today);
}
let dragEnded = 0;
document.addEventListener('click', (e) => {
  if (Date.now() - dragEnded < 80) return;       // 끌어다 놓은 직후의 클릭은 무시
  const link = e.target.closest('.lnk');
  if (link) return void open(link.dataset.url, '_blank', 'noopener');
  const b = e.target.closest('[data-act]');
  const p = e.target.closest('[data-panel]');
  if (p) {
    const id = p.dataset.panel;
    setPanel(id);
    return document.querySelector([...live(`[data-panel=${id}]`).split(', ')].find((s) => document.querySelector(s))).focus({ preventScroll: true });
  }
  if (b) {
    if (b.dataset.act === 'rollover') return rollover();
    if (b.dataset.act === 'clearcart') return change(() => `산 것 ${store.clearBought()}개를 치웠어요`);
    const el = b.closest('[data-id]'), ro = routineAt(el.dataset.id);
    if (ro) return b.dataset.act === 'edit' ? openRoutine(ro.r) : routineTail(ro, el);
    const t = store.get(el.dataset.id);
    return b.dataset.act === 'edit' ? openEdit(t) : tail(t);
  }
  if (e.target.matches('.slots[data-stack=pri]')) {   // 우선순위 칸의 빈 곳을 누르면 "!"(중요)를 붙여 쓰기
    target = null;
    skip.delete('star');
    if (!readInput().star) $('q').value = `! ${$('q').value}`;
    render(); renderChips();
    $('q').focus({ preventScroll: !single.matches });
    return $('q').setSelectionRange($('q').value.length, $('q').value.length);
  }
  if (e.target.matches('.slots[data-date], .slots[data-cart]')) {   // 빈 줄을 누르면 그 자리에 쓰기
    const { slots, row } = cellAt(e.target, e.clientX, e.clientY), { date } = slots.dataset;
    const at = date ? { date, row } : { cart: true };
    if (panel === 'routine') setPanel('todo');   // 고른 자리에는 할 일을 적음
    target = at;
    render(); renderChips(); $('q').focus({ preventScroll: !single.matches });
  }
});

/* ---------- 끌어서 붙이기 (마우스: 바로, 손가락: 길게 눌러서) + 밀어서 넘기기 ---------- */
function rowAt(slots, y) {
  const r = slots.getBoundingClientRect(), n = +slots.style.getPropertyValue('--n');
  return Math.max(0, Math.min(n - 1, Math.floor((y - r.top) / (r.height / n))));
}
$('stage').addEventListener('pointerdown', (e) => {
  if (e.button || drag || flipping || !e.isPrimary) return;
  const el = e.target.closest('.stk');
  press = { x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', el, pointer: e.pointerId, timer: 0, inBook: $('book').contains(e.target) };
  if (el && press.touch) {
    press.timer = setTimeout(() => startDrag(press.x, press.y), 230);
    // 끄는 동안 화면이 스크롤되지 않게. 책장이 넘어가 원래 스티커가 사라져도 이 요소로 계속 전달됨
    e.target.addEventListener('touchmove', (ev) => { if (drag) ev.preventDefault(); }, { passive: false });
  }
});
function startDrag(x, y) {
  if (!press?.el) return;
  const r = press.el.getBoundingClientRect();
  // 태블릿: 스택 스티커가 요일 칸보다 넓으므로 칸 너비로 줄여, 손끝이 있는 요일에 붙게 함
  const w = above.matches && !single.matches ? Math.min(r.width, document.querySelector(live('[data-date]')).clientWidth) : r.width;
  const ghost = document.createElement('div');   // 면마다 글자·꼬리 크기가 달라 원래 면의 class를 물려줌
  ghost.className = `ghost-stk ${press.el.closest('.right') ? 'right' : 'left'}`;
  ghost.style.cssText = `width:${w}px; height:${r.height}px`;
  ghost.append(press.el.cloneNode(true));
  document.body.append(ghost);
  document.body.classList.add('drag');
  press.el.classList.add('dragging');
  drag = { id: press.el.dataset.id, ghost, dx: (press.x - r.x) * w / r.width, dy: press.y - r.y, w, h: r.height, x, y, on: true, drop: null, edge: 0, edgeTimer: 0, edgeReady: false, released: false, plan: press.el.classList.contains('plan') };
  if (press.touch) navigator.vibrate?.(12);
  dragMove();
  requestAnimationFrame(autoScroll);
}
/** 스티커 한가운데에서 가장 가까운 칸과 줄. 제목·여백·책 바깥 근처에 대충 놓아도 붙고, 책에서 멀리 놓으면 취소 */
const REACH = 90;
function nearest(x, y) {
  let best = null;
  for (const slots of document.querySelectorAll(live('.slots'))) {
    const r = slots.getBoundingClientRect();
    if (!r.width) continue;                      // 휴대폰에서 안 보이는 면
    const gap = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (!best || gap < best.gap) best = { slots, gap };
  }
  if (!best || best.gap > REACH) return null;
  const { slots, row, col, cols } = cellAt(best.slots, x, y);
  return { slots, row: row * cols + col, cols };
}
/** 칸 안에서 가장 가까운 줄과 (여러 칸으로 나뉘면) 가로 자리 */
function cellAt(slots, x, y) {
  const r = slots.getBoundingClientRect(), cols = +slots.dataset.cols || 1;
  return { slots, cols, row: rowAt(slots, y), col: Math.max(0, Math.min(cols - 1, Math.floor((x - r.left) / (r.width / cols)))) };
}
function dragMove() {
  drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(-1.5deg)`;
  document.querySelectorAll('.dropmark').forEach((n) => n.remove());
  drag.drop = null;
  drag.trash = overTrash(drag.x, drag.y);
  const near = flipping || drag.trash ? null : nearest(drag.x - drag.dx + drag.w / 2, drag.y - drag.dy + drag.h / 2);
  if (near && !('routines' in near.slots.dataset) && !(drag.id.startsWith('r:') && !near.slots.dataset.date)) {
    let { slots, row, cols } = near;
    const { date, stack } = slots.dataset, star = stack === 'pri', cart = !date && stack == null;
    if (cart) {                                  // 두 면에 이어진 칸에서 몇 번째인지. 끝보다 뒤에 놓으면 맨 끝으로
      const wide = +slots.dataset.wide, i = Math.min(Math.floor(row / cols) * wide + +slots.dataset.cart + row % cols, store.cart().filter((t) => t.id !== drag.id).length);
      const from = i % wide - i % wide % cols;
      slots = document.querySelector(live(`[data-cart="${from}"]`));
      drag.drop = { date: null, cart, row: i };
      row = Math.floor(i / wide) * cols + i % wide - from;
    } else if (!date) row = Math.min(row, store.stack(star).filter((t) => t.id !== drag.id).length);
    drag.drop ??= { date: date || null, row, star };
    slots.insertAdjacentHTML('beforeend', `<div class="dropmark" style="--r:${Math.floor(row / cols)}; --k:${row % cols}"></div>`);
  }
  // 책 가장자리에 잠시 대고 있으면 넘어감
  const b = $('book').getBoundingClientRect(), m = single.matches ? 22 : 12;
  const edge = drag.trash || drag.y < b.top ? 0 : drag.x < b.left + m ? -1 : drag.x > b.right - m ? 1 : 0;
  if (!edge) drag.edgeReady = true;              // 가장자리에 있던 스티커를 집자마자 넘어가지 않게
  if (drag.edgeReady && edge !== drag.edge) {
    clearTimeout(drag.edgeTimer);
    drag.edge = edge;
    if (edge) armEdge();
  }
}
function armEdge() { drag.edgeTimer = setTimeout(() => { if (drag?.edge) { turn(drag.edge); armEdge(); } }, 750 + (flipping ? FLIP_MS : 0)); }
function autoScroll() {                          // 화면 위아래 끝에 닿으면 따라 움직임
  if (!drag) return;
  const v = drag.trash ? 0 : drag.y < 60 ? -9 : drag.y > innerHeight - 60 ? 9 : 0;
  if (v) { scrollBy(0, v); dragMove(); }
  requestAnimationFrame(autoScroll);
}
document.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.pointer) return;
  if (drag) { drag.x = e.clientX; drag.y = e.clientY; return dragMove(); }
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < (press.touch ? 9 : 5)) return;
  if (press.touch) clearTimeout(press.timer), press.el = null;            // 길게 누르기 전에 움직이면 스크롤·넘기기
  else if (press.el) startDrag(e.clientX, e.clientY);
});
function endDrag(commit) {
  clearTimeout(press?.timer);
  press = null;
  if (!drag) return;
  const { id, ghost, drop, edgeTimer, trash, plan } = drag;
  clearTimeout(edgeTimer);
  drag = null;
  dragEnded = Date.now();
  const at = ghost.getBoundingClientRect();
  ghost.remove();
  document.body.classList.remove('drag');
  closeTrash();
  document.querySelectorAll('.dropmark').forEach((n) => n.remove());
  document.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging'));
  const ro = routineAt(id);
  if (commit && trash) {
    if (plan) return toast('반복되는 루틴의 예정 표시예요. 루틴 칸에서 끌어다 버리면 지울 수 있어요.');
    return change(() => {
      const it = ro ? ro.r : store.get(id);
      if (!it) return '';
      if (ro) store.removeRoutine(it.id); else store.remove(id);
      return `“${short(it.title)}” ${ro ? '루틴을 ' : ''}삭제했어요`;
    });
  }
  if (ro) {                                      // 루틴을 끌어다 놓으면 그 날 할 스티커가 됨
    if (commit && drop?.date) change(() => { store.fromRoutine(ro.r, drop.date, drop.row, today, ro.r.freq === 'daily' || ro.task ? '' : ro.slot); });
    return;
  }
  const t = store.get(id);
  if (!commit || !drop || !t || (drop.date && drop.date === t.date && drop.row === t.row)) return;
  change(() => {
    if (drop.cart) store.toCart(t, drop.row);
    else if (!drop.date) store.toStack(t, drop.row, drop.star);
    else {
      const moved = t.date !== drop.date;
      store.stick(t, drop.date, drop.row);
      if (moved && t.doneAt) t.doneAt = store.stamp(drop.date, store.minOf(t.doneAt));
    }
  }, { id, at });
}
document.addEventListener('pointerup', (e) => {
  if (e.pointerId !== press?.pointer) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (drag && flipping) { drag.released = true; press = null; return; }   // 넘어가는 중에 놓으면 다 넘어간 뒤 붙임
  const swipe = !drag && press.touch && press.inBook && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5;
  endDrag(true);
  if (swipe) { dragEnded = Date.now(); turn(dx < 0 ? 1 : -1); }
});
document.addEventListener('pointercancel', (e) => { if (e.pointerId === press?.pointer) endDrag(false); });
$('stage').addEventListener('contextmenu', (e) => { if (press?.touch || drag) e.preventDefault(); });

/* ---------- 수정 창 (크롬 위젯과 같이 씀) ---------- */
const openEdit = editor(change);
/* ---------- 단어 링크 창: 등록한 단어는 모든 스티커에 자동으로 링크가 달림 ---------- */
let wordWas = null;                              // 고치는 중인 단어
const bare = (url) => esc(url.replace(/^https?:\/\/(www\.)?/, ''));
function renderWords() {
  const all = [...store.state.tasks, ...store.state.routines];
  $('wordList').innerHTML = store.state.links.map((l, i) => `<li${l.word === wordWas ? ' class="on"' : ''}><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.word)}</a><span>${bare(l.url)} · ${all.filter((t) => t.title.includes(l.word)).length}곳</span>
    <button type="button" data-word="${i}" class="fix">고치기</button><button type="button" data-unword="${i}" aria-label="${esc(l.word)} 링크 지우기">×</button></li>`).join('') || '<li class="muted">아직 등록한 단어가 없어요.</li>';
  $('saveWord').textContent = wordWas == null ? '추가' : '저장';
}
function fillWord(l) {
  const f = $('linkForm').elements;
  wordWas = l?.word ?? null;
  f.word.value = l?.word ?? '';
  f.url.value = l?.url ?? '';
  $('wordMsg').textContent = '';
  renderWords();
}
$('openLinks').onclick = () => { fillWord(); $('linkDlg').showModal(); };
$('linkForm').onsubmit = (e) => {
  e.preventDefault();
  const f = $('linkForm').elements, word = f.word.value.trim(), url = store.urlOf(f.url.value);
  const wrong = !word ? [f.word, '링크를 달 단어를 적어 주세요.'] : !url ? [f.url, '주소를 확인해 주세요. 예: naver.com'] : null;
  $('wordMsg').textContent = wrong ? wrong[1] : '';
  if (wrong) return wrong[0].focus();
  change(() => { store.saveLink(word, url, wordWas ?? word); return ''; });
  fillWord();
  f.word.focus();
};
$('linkForm').oninput = () => { $('wordMsg').textContent = ''; };
$('wordList').onclick = (e) => {
  const b = e.target.closest('[data-word], [data-unword]');
  if (!b) return;
  if (b.dataset.word) { fillWord(store.state.links[b.dataset.word]); return $('linkForm').elements.url.focus(); }
  const { word } = store.state.links[b.dataset.unword];
  change(() => { store.removeLink(word); return ''; });
  if (word === wordWas) fillWord(); else renderWords();
  $('linkForm').elements.word.focus();
};

/* ---------- 카테고리 창 ---------- */
let catWas = '', catColor = '', catIcon = '';    // 고치는 중인 카테고리와 고른 색, 이모티콘
const ICONS = [...'💼🏠💪📚👥💰🛒🏥💊🐶👶🎂🍚☕🧹🚗✈️🎬🎮🎨🎵📞💻✏️📌⭐❤️🌱🔥🙏'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(String);
function renderCats() {
  const all = [...store.state.tasks, ...store.state.routines];
  $('catList').innerHTML = store.state.cats.map((c, i) => `<li${c.name === catWas ? ' class="on"' : ''}><i style="--c:${hexOf(c.color)}">${esc(store.markOf(c))}</i><b>${esc(c.name)}</b><span>${all.filter((t) => t.tag === c.name).length}개</span>
    <button type="button" data-fixcat="${i}" class="fix" aria-label="${esc(c.name)} 고치기">고치기</button><button type="button" data-uncat="${i}" aria-label="${esc(c.name)} 카테고리 지우기">×</button></li>`).join('') || '<li class="muted">아직 만든 카테고리가 없어요.</li>';
  $('catColors').innerHTML = colorGrid(catColor);
  $('catIcon').textContent = catIcon || '🙂';
  $('catIcon').classList.toggle('none', !catIcon);
  $('iconList').innerHTML = `<button type="button" data-icon="" aria-pressed="${!catIcon}">없음</button>` + ICONS.map((x) => `<button type="button" data-icon="${x}" aria-pressed="${x === catIcon}">${x}</button>`).join('');
  $('saveCat').textContent = catWas ? '저장' : '추가';
}
function openIcons(on) {
  $('iconBox').hidden = !on;
  $('catIcon').setAttribute('aria-expanded', on);
  $('catForm').elements.icon.value = catIcon && !ICONS.includes(catIcon) ? catIcon : '';
}
function fillCat(c) {
  const used = store.state.cats.map((x) => x.color);
  catWas = c?.name ?? '';
  catIcon = c?.icon ?? '';
  openIcons(false);
  catColor = c?.color ?? [...store.state.settings.quick, ...ALL].find((x) => !used.includes(x)) ?? ALL[0];   // 새 카테고리는 아직 안 쓴 색으로
  $('catForm').elements.name.value = catWas;
  $('catMsg').textContent = '';
  renderCats();
}
$('catForm').onsubmit = (e) => {
  e.preventDefault();
  const f = $('catForm').elements.name, name = f.value.trim().replace(/^#/, '').trim();
  const wrong = !name ? '카테고리 이름을 적어 주세요.' : name !== catWas && store.catOf({ tag: name }) ? '같은 이름의 카테고리가 있어요.' : '';
  $('catMsg').textContent = wrong;
  if (wrong) return f.focus();
  if (cat && cat === catWas) cat = name;
  change(() => { store.saveCat(name, catColor, catWas, catIcon); });
  fillCat();
  f.focus();
};
$('catForm').oninput = (e) => {
  $('catMsg').textContent = '';
  if (e.target.name !== 'icon' || e.isComposing) return;
  const v = e.target.value.trim();
  catIcon = store.iconOf(v);
  if (v && !catIcon) $('catMsg').textContent = '이모티콘을 넣어 주세요. 비워 두면 이름 첫 글자가 보여요.';
  renderCats();
};
$('catIcon').onclick = () => openIcons($('iconBox').hidden);
$('catForm').onclick = (e) => {
  const b = e.target.closest('[data-color], [data-icon], [data-fixcat], [data-uncat]');
  if (!b) return;
  if (b.dataset.icon != null) { catIcon = b.dataset.icon; $('catMsg').textContent = ''; openIcons(false); renderCats(); return $('catIcon').focus(); }
  if (b.dataset.color) { catColor = b.dataset.color; renderCats(); return $('catColors').querySelector(`[data-color=${catColor}]`).focus(); }
  if (b.dataset.fixcat) { fillCat(store.state.cats[b.dataset.fixcat]); return $('catForm').elements.name.focus(); }
  const { name } = store.state.cats[b.dataset.uncat];
  change(() => { store.removeCat(name); });
  if (name === catWas) fillCat(); else renderCats();
  $('catForm').elements.name.focus();
};

/* ---------- 루틴 수정 창 ---------- */
let editWhen = null;
const renderWhen = () => { $('routineWhen').innerHTML = whenPicker(editWhen); };
const renderRoutineColors = () => { $('routineColors').innerHTML = colorGrid(editColor); $('routineColors').hidden = !!store.catOf({ tag: $('routineForm').elements.tag.value }); };
$('routineForm').elements.tag.onchange = renderRoutineColors;
function openRoutine(r) {
  editing = r.id;
  editColor = r.color;
  editWhen = { freq: r.freq, dows: r.dows.length ? r.dows : [weekday(today)], md: r.md || today.slice(5) };
  const f = $('routineForm').elements;
  f.title.value = r.title;
  f.time.value = r.time != null ? toHM(r.time) : '';
  fillCats(f.tag, r.tag);
  renderRoutineColors();
  renderWhen();
  $('routineDlg').showModal();
}
$('routineColors').onclick = (e) => {
  const b = e.target.closest('[data-color]');
  if (b) { editColor = b.dataset.color; renderRoutineColors(); $('routineColors').querySelector(`[data-color=${editColor}]`).focus(); }
};
$('routineWhen').onclick = (e) => {
  const b = e.target.closest('[data-freq], [data-dow]');
  if (!b) return;
  editWhen = pickWhen(editWhen, b);
  renderWhen();
  $('routineWhen').querySelector(b.dataset.freq ? `[data-freq=${b.dataset.freq}]` : `[data-dow="${b.dataset.dow}"]`).focus();
};
$('routineWhen').onchange = (e) => { if (e.target.matches('[data-md]') && e.target.value) editWhen.md = e.target.value.slice(5); };
$('routineForm').onsubmit = () => {
  const f = $('routineForm').elements;
  if (store.routine(editing) && f.title.value.trim()) change(() => { store.saveRoutine({ ...editWhen, title: f.title.value, color: editColor, tag: f.tag.value, time: fromHM(f.time.value) }, editing); return ''; });
};
$('delRoutine').onclick = () => {
  const r = store.routine(editing);
  $('routineDlg').close();
  if (r) change(() => { store.removeRoutine(r.id); return `“${short(r.title)}” 루틴을 삭제했어요`; });
};
/* ---------- 휴지통 보기 ---------- */
function binWhere({ kind, item: t }) {
  if (kind === 'r') return `${store.FREQ[t.freq]} 루틴`;
  return t.date ? `${dayName(t.date)}${t.doneAt ? ', 끝낸 일' : ''}` : t.cart ? '장바구니' : t.star ? '우선순위' : 'Todo 스택';
}
function renderBin() {
  const list = store.binned();
  $('binList').innerHTML = list.map((b) => {
    const d = toKey(new Date(b.at)), when = d === today ? toHM(store.minOf(b.at)) : dayText(d, today).near || dayText(d, today).full;
    return `<li><i style="--c:${hexOf(store.colorOf(b.item))}"></i><div><b>${esc(b.item.title)}</b><small>${esc(binWhere(b))} · ${when}에 지움</small></div><button class="ghost" data-revive="${b.kind}:${b.item.id}" aria-label="${esc(b.item.title)} 되살리기">되살리기</button></li>`;
  }).join('') || '<li class="muted">휴지통이 비어 있어요.</li>';
  $('emptyBin').hidden = !list.length;
}
$('openBin').onclick = () => { $('binMsg').textContent = ''; renderBin(); $('binDlg').showModal(); };
$('binList').onclick = (e) => {
  const b = e.target.closest('[data-revive]');
  if (!b) return;
  const [kind, id] = b.dataset.revive.split(':');
  let msg = '';
  change(() => {
    const it = store.revive(kind, id);
    reveal(it);
    msg = it ? `“${short(it.title)}” ${binWhere({ kind, item: it })}에 되살렸어요` : '';
    return msg;
  });
  $('binMsg').textContent = msg;
  ($('binList').querySelector('button') || $('binDlg').querySelector('[data-close]')).focus();
};
$('emptyBin').onclick = () => {
  $('binDlg').close();
  change(() => { store.emptyBin(); return '휴지통을 비웠어요'; });
};
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

/* ---------- 꾸미기: 커버색·종이색·글씨 크기·글꼴 ---------- */
/** 커버색·종이색: 고르면 <html>의 data 속성이 바뀌고 나머지는 style.css가 처리 */
const LOOKS = { leather: store.LEATHERS, paper: store.PAPERS };
function applyColors() {
  for (const [kind, names] of Object.entries(LOOKS)) {
    const cur = store.state.settings[kind];
    document.documentElement.dataset[kind] = cur;
    $(`${kind}List`).innerHTML = Object.entries(names).map(([id, name]) => `<button data-${kind}="${id}" aria-pressed="${id === cur}"><i></i>${name}</button>`).join('');
  }
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--desk').trim();
}
for (const kind of Object.keys(LOOKS)) $(`${kind}List`).onclick = (e) => {
  const id = e.target.closest('button')?.dataset[kind];
  if (!id) return;
  store.state.settings[kind] = id;
  store.save();
  applyColors();
  $(`${kind}List`).querySelector('[aria-pressed=true]').focus({ preventScroll: true });
};
function applySize() {
  const { size } = store.state.settings, { min, max } = store.SIZE;
  document.documentElement.style.setProperty('--fs', size / 100);
  $('sizeNow').textContent = `${size}%`;
  document.querySelector('[data-size="-1"]').disabled = size <= min;
  document.querySelector('[data-size="1"]').disabled = size >= max;
}
function applyLook() { applyColors(); applySize(); applyFont(store.state.settings.font); }
document.querySelector('.sizer').onclick = (e) => {
  const d = e.target.closest('[data-size]')?.dataset.size, s = store.state.settings, { min, max, step } = store.SIZE;
  if (d == null) return;
  s.size = +d ? Math.min(max, Math.max(min, s.size + d * step)) : 100;
  store.save();
  applySize();
};
const fontNote = (id) => {
  const f = fontOf(id);
  $('fontNote').innerHTML = f && !f.google ? `${esc(f.name)} © ${esc(f.by)}, <a href="https://www.kogl.or.kr" target="_blank" rel="noopener">공공누리</a> 글꼴` : `${f ? 'Gaegu' : 'Noto Sans KR'}, Google Fonts (OFL)`;
};
function renderFonts() {
  const cur = store.state.settings.font;
  const item = (id, name, inner) => `<button data-font="${id}" aria-pressed="${id === cur}" aria-label="${esc(name)}">${inner}</button>`;
  $('fontList').innerHTML = item('', '기본 Noto Sans KR', '<span class="base">Noto Sans KR</span>') + item('gaegu', '손글씨 Gaegu', '<span class="base gaegu">손글씨 Gaegu</span>') + FONTS.map((f) => item(f.id, f.name, `<i style="--i:${f.i}"></i>`)).join('');
}
$('openFonts').onclick = () => {
  renderFonts();
  fontNote(store.state.settings.font);
  $('fontDlg').showModal();
  $('fontList').querySelector('[aria-pressed=true]').focus();
};
$('fontList').onclick = async (e) => {
  const b = e.target.closest('[data-font]');
  if (!b) return;
  const id = b.dataset.font, before = store.state.settings.font;
  store.state.settings.font = id;
  renderFonts();
  $('fontList').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  $('fontNote').textContent = '글꼴을 받는 중이에요…';
  const ok = await applyFont(id);
  if (store.state.settings.font !== id) return;  // 받는 동안 다른 글꼴을 고름
  if (ok) { store.save(); return fontNote(id); }
  store.state.settings.font = before;
  applyFont(before);
  renderFonts();
  $('fontNote').textContent = '글꼴을 받지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요.';
};

/* ---------- 백업 ---------- */
$('openSettings').onclick = () => { readySync(); $('setDlg').showModal(); };
$('exportBtn').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(store.state, null, 2)], { type: 'application/json' }));
  a.download = `todo-stack-${today}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('importFile').onchange = async () => {
  const file = $('importFile').files[0];
  $('importFile').value = '';
  if (!file) return;
  let data = null;
  try { data = store.sanitize(JSON.parse(await file.text())); } catch { /* 아래에서 안내 */ }
  $('setDlg').close();
  if (!data) return toast('할 일 스택 백업 파일이 아니에요. 바뀐 것은 없어요.');
  change(() => { store.restore(JSON.stringify(data)); applyLook(); return `백업에서 ${data.tasks.length + data.routines.length}개를 불러왔어요. 전에 있던 목록은 바뀌었어요${sync.status.kind === 'off' ? '' : ' (연동한 기기도 함께)'}`; });
};

/* ---------- 시작 ---------- */
function refresh() {                              // 다른 탭이나 기기에서 바꾼 내용 반영
  endDrag(false);
  undoSnap = null;
  $('toast').hidden = true;
  applyLook();
  render();
  if ($('linkDlg').open) renderWords();
}
addEventListener('storage', (e) => {
  if (e.key !== store.STORE_KEY && e.key !== null) return;
  store.load();
  refresh();
});

/* ---------- PC·휴대폰 연동 ---------- */
let syncNote = '';                               // 로그인하다 생긴 일
function renderSync() {
  const { kind, text, email } = sync.status, on = kind !== 'off' && kind !== 'login';
  $('syncBox').hidden = !sync.available;
  $('syncText').textContent = syncNote || {
    off: '같은 구글 계정으로 로그인한 기기끼리 할 일이 자동으로 맞춰져요. 이 기기에 있던 할 일은 지워지지 않고 합쳐져요.',
    login: '로그인이 풀려서 연동이 멈췄어요. 다시 로그인해 주세요. 할 일은 이 기기에 그대로 있어요.',
    wait: `${email} 계정과 맞추고 있어요…`,
    ok: `${email} 계정으로 연동 중이에요. 바꾸면 바로 다른 기기에도 나타나요. 커버색·종이색·글꼴·글씨 크기도 함께 맞춰져요.`,
    offline: `${email} 계정으로 연동 중이에요. 지금은 인터넷이 끊겨서, 다시 연결되면 맞출게요.`,
    error: text,
  }[kind];
  $('syncBtn').textContent = on ? '연동 끄기' : '구글로 로그인';
  $('syncBtn').className = on ? 'ghost' : 'primary';
  $('backupText').hidden = on;
}
$('syncBtn').onclick = async () => {
  syncNote = '';
  if (!['off', 'login'].includes(sync.status.kind)) { await sync.logout(); return toast('연동을 껐어요. 할 일은 이 기기에 그대로 있어요.'); }
  try { await sync.login(); } catch (e) {
    syncNote = { 'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'auth/popup-blocked': '로그인 창이 막혔어요. 브라우저에서 팝업을 허용한 뒤 다시 눌러 주세요.', 'auth/network-request-failed': '인터넷 연결을 확인해 주세요.', 'auth/unauthorized-domain': 'Firebase의 승인된 도메인에 이 사이트 주소가 없어요.' }[e.code] ?? `로그인하지 못했어요. (${e.code || '알 수 없는 오류'})`;
  }
  renderSync();
};
/** 창을 열 때 미리 준비해 둠 */
async function readySync() {
  renderSync();
  if (!sync.available) return;
  $('syncBtn').disabled = true;
  try { await sync.prepare(); syncNote = ''; $('syncBtn').disabled = false; } catch { syncNote = '연동 준비를 하지 못했어요. 인터넷 연결을 확인하고 이 창을 다시 열어 주세요.'; }
  renderSync();
}
function tick() {                                 // 자정이 지나면 오늘을 바꿈
  const now = toKey(new Date());
  if (now === today || drag || flipping) return;
  const onToday = single.matches ? day === today : week === monday(today);
  today = now;
  renderChips();
  render();
  if (onToday) goTo(today);
}
setInterval(tick, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

store.load();
applyLook();
render();
renderChips();
sync.start({ changed: refresh, status: renderSync, busy: () => !!drag || flipping });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
