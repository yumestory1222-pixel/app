import { addDays, dayText, durText, fromHM, fromKey, toHM, toKey, weekday, WEEK } from './dates.js';
import { parse } from './parse.js';
import { arrange, durOf, schedule } from './plan.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const REPEAT = { daily: '매일', weekdays: '평일마다', weekly: '매주' };
const GRIP = '<svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg>';
const SOMEDAY = 'someday';                       // 날짜 없는 스택 (저장할 때는 date: null)

let today = toKey(new Date());
let selected = today;
let weekStart = today;                           // 날짜 줄의 첫 날
let skip = new Set();                            // 입력 해석에서 끈 종류
let doneOpen = false;
let lastTop = null;
let undoSnap = null;
let toastTimer = 0;
let editing = null;
let drag = null;

const dateOf = (sel) => (sel === SOMEDAY ? null : sel);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const startOf = (date) => (date === today ? Math.max(nowMin(), store.state.settings.dayStart) : store.state.settings.dayStart);
const clock = (min) => (min >= 1440 ? `다음 날 ${toHM(min)}` : toHM(min));
const dayName = (date) => { if (!date) return '언젠가'; const d = dayText(date, today); return d.near || d.full; };

/* ---------- 화면 ---------- */
function render() {
  renderDays();
  renderOverdue();
  renderMain();
  document.querySelectorAll('[data-addto]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.addto === store.state.settings.addTo));
}

function renderDays() {
  const keys = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const a = fromKey(keys[0]), b = fromKey(keys[6]);
  $('goToday').textContent = weekStart === today ? `${a.getMonth() + 1}/${a.getDate()} – ${b.getMonth() + 1}/${b.getDate()}` : '오늘로 돌아가기';
  $('days').innerHTML = [...keys, SOMEDAY].map((k) => {
    const list = store.stack(dateOf(k));
    const name = k === SOMEDAY ? '언젠가' : k === today ? '오늘' : `${WEEK[weekday(k)]}`;
    const sub = k === SOMEDAY ? '' : `${fromKey(k).getMonth() + 1}/${fromKey(k).getDate()}`;
    const label = k === SOMEDAY ? '언젠가' : dayText(k, today).full;
    return `<button class="day${k === today ? ' today' : ''}${k === SOMEDAY ? ' someday' : ''}" data-day="${k}" aria-current="${k === selected}" aria-label="${label}, 할 일 ${list.length}개">
      <span><b>${name}</b><small>${sub}</small></span>
      <span class="pile">${list.slice(0, 5).map((t) => `<i class="${t.star ? 'star' : ''}"></i>`).join('')}</span>
      <span class="n${list.length ? ' has' : ''}">${list.length}</span></button>`;
  }).join('');
}

function renderOverdue() {
  const n = store.overdue(today).length;
  $('overdue').hidden = !n;
  $('overdue').innerHTML = n ? `<span>지난 날에 못 끝낸 일이 ${n}개 있어요.</span><button class="ghost" data-act="rollover">모두 오늘로 옮기기</button>` : '';
}

function metaHtml(t, plan) {
  const bits = [];
  if (plan && plan.late) bits.push(`<span class="late">${toHM(t.time)} 예정, ${durText(plan.late)} 늦어짐</span>`);
  if (t.star) bits.push('<span class="star">중요</span>');
  if (t.dur) bits.push(`<span>${durText(t.dur)}</span>`);
  if (t.repeat) bits.push(`<span>${REPEAT[t.repeat]}${t.repeat === 'weekly' ? ` ${WEEK[t.dow]}요일` : ''}</span>`);
  if (t.tag) bits.push(`<span>#${esc(t.tag)}</span>`);
  return bits.length ? `<div class="meta">${bits.join('')}</div>` : '';
}
const gripHtml = (t) => `<button class="icon grip" data-grip aria-label="${esc(t.title)} 순서 바꾸기. 위아래 화살표 키로 옮길 수 있어요">${GRIP}</button>`;

function renderMain() {
  const date = dateOf(selected);
  const list = store.stack(date);
  const past = date && date < today;
  const timed = date && !past;                   // 예상 시각은 오늘·앞으로의 날에만
  const plan = timed ? schedule(list, startOf(date)) : [];
  const total = list.reduce((s, t) => s + durOf(t), 0);
  const done = store.state.tasks.filter((t) => t.doneAt && t.date === date).sort((a, b) => b.doneAt - a.doneAt);

  const names = date ? dayText(date, today) : { near: '언젠가', full: '날짜를 정하지 않은 일' };
  const title = names.near ? `${names.near}<span>${names.full}</span>` : names.full;
  const sum = list.length ? `${list.length}개, ${durText(total)}${timed ? ` · ${clock(plan.at(-1).end)}에 끝나요` : ''}` : '';
  let html = `<div class="head"><div><h2>${title}</h2>${sum ? `<p>${sum}</p>` : ''}</div>
    ${timed && list.length > 1 ? '<button class="ghost" data-act="arrange">자동 정리</button>' : ''}</div>`;

  if (!list.length) {
    html += `<div class="empty"><p>${done.length ? '이 스택을 다 비웠어요.' : '아직 쌓인 일이 없어요.'}</p>
      <p class="muted small">위 칸에 적으면 여기에 쌓여요. “금요일 오후 2시 회의 1시간”처럼 날짜와 시각을 같이 적어도 돼요.</p></div>`;
  } else {
    html += '<ul class="stack">' + list.map((t, i) => (i ? itemHtml(t, plan[i]) : firstHtml(t, plan[0], list.length, date))).join('') + '</ul>';
  }
  if (done.length) {
    html += `<details class="donebox"${doneOpen ? ' open' : ''}><summary>끝낸 일 ${done.length}개</summary><ul class="stack">${done.map((t) =>
      `<li data-id="${t.id}"><button class="tick on" data-act="reopen" aria-label="${esc(t.title)} 다시 쌓기"></button><span>${esc(t.title)}</span></li>`).join('')}</ul></details>`;
  }
  $('main').innerHTML = html;
  lastTop = list[0]?.id ?? null;
}

function firstHtml(t, plan, count, date) {
  const label = date === today ? '지금 할 일' : '맨 위';
  const when = plan ? ` · ${clock(plan.start)} – ${clock(plan.end)}` : '';
  const later = !date ? '<button data-act="totoday">오늘로</button>'
    : date < today ? '<button data-act="totoday">오늘로</button>'
      : `<button data-act="tomorrow">${date === today ? '내일로' : '다음 날로'}</button>`;
  return `<li class="task first${lastTop !== t.id ? ' in' : ''}" data-id="${t.id}">
    <div class="face"><div class="row"><div class="body">
      <div class="now">${label}${when}</div>
      <div class="title">${esc(t.title)}</div>${metaHtml(t, plan)}
      ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}</div>${gripHtml(t)}</div>
      <div class="acts"><button class="done" data-act="done">완료</button>
        ${count > 1 ? '<button data-act="bottom">맨 아래로</button>' : ''}${later}<button data-act="edit">수정</button></div>
    </div>${count > 1 ? '<div class="under"></div>' : ''}${count > 2 ? '<div class="under"></div>' : ''}</li>`;
}
function itemHtml(t, plan) {
  return `<li class="task item${plan ? '' : ' notime'}" data-id="${t.id}">
    ${plan ? `<span class="at${t.time != null ? ' fixed' : ''}">${toHM(plan.start)}</span>` : ''}
    <button class="tick" data-act="done" aria-label="${esc(t.title)} 완료"></button>
    <button class="open" data-act="edit"><div class="title">${esc(t.title)}</div>${metaHtml(t, plan)}</button>
    ${gripHtml(t)}</li>`;
}

/* ---------- 바꾸기 + 되돌리기 ---------- */
function toast(msg, undo = false) {
  $('toast').firstElementChild.textContent = msg;
  $('undo').hidden = !undo;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 7000 : 4000);
}
/** 바꾸기 전 상태를 남기고 실행. fn이 돌려준 글이 알림이 됨 */
function change(fn) {
  const before = store.snapshot();
  const msg = fn();
  const ok = store.save();
  render();
  if (!ok) toast('저장 공간이 없어 저장하지 못했어요. 설정·백업에서 백업해 두세요.');
  else if (msg) { undoSnap = before; toast(msg, true); }
  else { undoSnap = null; $('toast').hidden = true; }
}
$('undo').onclick = () => {
  if (undoSnap) { store.restore(undoSnap); undoSnap = null; store.save(); render(); }
  $('toast').hidden = true;
};
const short = (s) => (s.length > 18 ? `${s.slice(0, 18)}…` : s);

/* ---------- 입력 ---------- */
function readInput() {
  const p = parse($('q').value, today, skip);
  if (!p.found.includes('date') && p.date === undefined) p.date = p.time != null || p.repeat ? dateOf(selected) || today : dateOf(selected);
  if (p.date === null && (p.time != null || p.repeat)) p.date = today;
  if (p.date && p.date < today && !p.found.includes('date')) p.date = today;   // 지난 날을 보고 있어도 새 일은 오늘로
  return p;
}
function renderChips() {
  if (!$('q').value.trim()) { $('chips').textContent = `${dayName(readInput().date)} 스택에 쌓여요`; return; }
  const p = readInput();
  const chip = (kind, text) => (p.found.includes(kind)
    ? `<button type="button" class="chip" data-skip="${kind}" aria-label="${esc(text)}, 해석하지 않고 글자로 두기">${esc(text)}</button>`
    : `<span class="chip">${esc(text)}</span>`);
  const d = p.date && dayText(p.date, today);
  $('chips').innerHTML = [
    chip('date', d ? (d.near ? `${d.near} (${WEEK[weekday(p.date)]})` : d.full) : '언젠가'),
    p.time != null && chip('time', toHM(p.time)),
    p.dur && chip('dur', durText(p.dur)),
    p.repeat && chip('repeat', REPEAT[p.repeat]),
    p.tag && chip('tag', `#${p.tag}`),
    p.star && chip('star', '중요'),
  ].filter(Boolean).join('');
}
$('q').oninput = () => { if (!$('q').value.trim()) skip = new Set(); renderChips(); };
$('chips').onclick = (e) => {
  const b = e.target.closest('[data-skip]');
  if (b) { skip.add(b.dataset.skip); renderChips(); $('q').focus(); }
};
$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('q').value.trim();
  if (!raw) return $('q').focus();
  const p = readInput();
  $('q').value = '';
  skip = new Set();
  change(() => {
    const t = store.add({ ...p, title: p.title || raw }, startOf(p.date));
    return t.date === dateOf(selected) ? '' : `${dayName(t.date)} 스택에 쌓았어요`;
  });
  renderChips();
};
document.querySelectorAll('[data-addto]').forEach((b) => {
  b.onclick = () => { store.state.settings.addTo = b.dataset.addto; store.save(); render(); };
});

/* ---------- 할 일 동작 ---------- */
function moveTo(t, date) {
  store.drop(t, date, 'top', startOf(date));
  return `“${short(t.title)}” ${dayName(date)} 스택으로 옮겼어요`;
}
const ACTIONS = {
  done: (t) => change(() => {
    const next = store.complete(t, today, store.state.settings.dayStart);
    return `“${short(t.title)}” 완료${next ? ` · 다음은 ${dayName(next.date)}` : ''}`;
  }),
  reopen: (t) => change(() => { store.reopen(t); }),
  bottom: (t) => change(() => { store.place(t, t.date, store.stack(t.date).length - 1); return '맨 아래로 보냈어요'; }),
  tomorrow: (t) => change(() => moveTo(t, addDays(t.date, 1))),
  totoday: (t) => change(() => moveTo(t, today)),
  edit: openEdit,
  arrange: () => change(() => {
    const date = dateOf(selected), list = store.stack(date), out = arrange(list, startOf(date));
    if (out.every((t, i) => t === list[i])) return '이미 가장 알맞은 순서예요';
    store.reorder(date, out);
    return '시간과 중요도에 맞춰 정리했어요';
  }),
  rollover: () => change(() => {
    const list = store.overdue(today);
    [...list].reverse().forEach((t) => { t.time = null; store.place(t, today, 0); });   // 지난 시각은 의미가 없어 지움
    selected = weekStart = today;
    return `${list.length}개를 오늘로 옮겼어요`;
  }),
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const t = store.get(b.closest('[data-id]')?.dataset.id);
  ACTIONS[b.dataset.act](t);
});
$('main').addEventListener('toggle', (e) => { if (e.target.matches('.donebox')) doneOpen = e.target.open; }, true);

/* ---------- 날짜 이동 ---------- */
function select(day) { selected = day; render(); renderChips(); }
$('days').onclick = (e) => { const b = e.target.closest('[data-day]'); if (b) { select(b.dataset.day); $('days').querySelector('[aria-current=true]')?.focus({ preventScroll: true }); } };
const shiftWeek = (n) => { weekStart = addDays(weekStart, n); select(weekStart); };
$('prevWeek').onclick = () => shiftWeek(-7);
$('nextWeek').onclick = () => shiftWeek(7);
$('goToday').onclick = () => { weekStart = today; select(today); };

/* ---------- 끌어서 옮기기 ---------- */
const clearMarks = () => document.querySelectorAll('.drop-before, .drop-after, .over').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'over'));
function dropTarget(x, y) {
  const el = document.elementFromPoint(x, y);
  const day = el?.closest('[data-day]');
  if (day) return { day, date: dateOf(day.dataset.day) };
  const li = el?.closest('.task');
  if (!li || li.dataset.id === drag.id) return null;
  const r = li.getBoundingClientRect();
  return { li, after: y > r.top + r.height / 2 };
}
$('main').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('[data-grip]');
  if (!grip || e.button || drag) return;
  const li = grip.closest('.task');
  const ghost = document.createElement('div');
  ghost.className = 'ghostcard';
  ghost.textContent = store.get(li.dataset.id).title;
  drag = { id: li.dataset.id, li, ghost, x: e.clientX, y: e.clientY, on: false, pointer: e.pointerId, target: null };
  grip.setPointerCapture(e.pointerId);
});
function dragMove() {
  drag.ghost.style.transform = `translate(${Math.min(drag.x + 12, innerWidth - 200)}px, ${drag.y + 8}px)`;
  clearMarks();
  drag.target = dropTarget(drag.x, drag.y);
  if (drag.target?.day) drag.target.day.classList.add('over');
  else if (drag.target) drag.target.li.classList.add(drag.target.after ? 'drop-after' : 'drop-before');
}
function autoScroll() {                          // 화면 끝에 닿으면 목록이 따라 움직임
  if (!drag?.on) return;
  const v = drag.y < 70 ? -9 : drag.y > innerHeight - 70 ? 9 : 0;
  if (v) { scrollBy(0, v); dragMove(); }
  requestAnimationFrame(autoScroll);
}
$('main').addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    drag.on = true;
    document.body.append(drag.ghost);
    document.body.classList.add('drag');
    drag.li.classList.add('dragging');
    requestAnimationFrame(autoScroll);
  }
  drag.x = e.clientX; drag.y = e.clientY;
  dragMove();
});
function endDrag(commit) {
  if (!drag) return;
  const { id, li, ghost, target, on } = drag;
  drag = null;
  ghost.remove();
  li.classList.remove('dragging');
  document.body.classList.remove('drag');
  clearMarks();
  const t = store.get(id);
  if (!commit || !on || !target || !t) return;
  if (target.day) { if (target.date !== t.date) change(() => moveTo(t, target.date)); return; }
  const rest = store.stack(t.date).filter((x) => x !== t);
  const i = rest.findIndex((x) => x.id === target.li.dataset.id);
  change(() => { store.place(t, t.date, i + (target.after ? 1 : 0)); });
}
$('main').addEventListener('pointerup', (e) => { if (e.pointerId === drag?.pointer) endDrag(true); });
$('main').addEventListener('pointercancel', (e) => { if (e.pointerId === drag?.pointer) endDrag(false); });
$('main').addEventListener('keydown', (e) => {
  const grip = e.target.closest('[data-grip]');
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!grip || !step) return;
  e.preventDefault();
  const t = store.get(grip.closest('.task').dataset.id);
  const i = store.stack(t.date).indexOf(t) + step;
  if (i < 0 || i >= store.stack(t.date).length) return;
  change(() => { store.place(t, t.date, i); });
  $('main').querySelector(`[data-id="${t.id}"] [data-grip]`).focus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') endDrag(false); });

/* ---------- 수정 창 ---------- */
function openEdit(t) {
  editing = t.id;
  const f = $('editForm').elements;
  f.title.value = t.title;
  f.date.value = t.date || '';
  f.time.value = t.time != null ? toHM(t.time) : '';
  f.dur.value = t.dur || '';
  f.repeat.value = t.repeat;
  f.tag.value = t.tag;
  f.note.value = t.note;
  f.star.checked = t.star;
  $('editDlg').showModal();
}
$('editForm').onsubmit = () => {
  const t = store.get(editing), f = $('editForm').elements;
  if (!t || !f.title.value.trim()) return;
  const was = { date: t.date, time: t.time };
  change(() => {
    store.edit(t, {
      title: f.title.value, date: f.date.value || null, time: fromHM(f.time.value), dur: f.dur.value ? +f.dur.value : null,
      repeat: f.repeat.value, tag: f.tag.value, note: f.note.value, star: f.star.checked,
    });
    const moved = t.date !== was.date;
    if (moved || (t.time !== was.time && t.time != null)) store.drop(t, t.date, 'top', startOf(t.date));
    return moved ? `${dayName(t.date)} 스택으로 옮겼어요` : '';
  });
};
$('delTask').onclick = () => {
  const t = store.get(editing);
  $('editDlg').close();
  if (t) change(() => { store.remove(t.id); return `“${short(t.title)}” 삭제했어요`; });
};
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

/* ---------- 설정·백업 ---------- */
$('openSettings').onclick = () => { $('dayStart').value = toHM(store.state.settings.dayStart); $('setDlg').showModal(); };
$('dayStart').onchange = () => {
  const v = fromHM($('dayStart').value);
  if (v != null) { store.state.settings.dayStart = v; store.save(); render(); }
};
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
  change(() => { store.restore(JSON.stringify(data)); return `백업에서 ${data.tasks.length}개를 불러왔어요. 전에 있던 목록은 바뀌었어요`; });
};

/* ---------- 시작 ---------- */
addEventListener('storage', (e) => {              // 다른 탭에서 바꾼 내용 반영
  if (e.key !== store.STORE_KEY && e.key !== null) return;
  endDrag(false);
  undoSnap = null;
  $('toast').hidden = true;
  store.load();
  render();
});
let shownMin = nowMin();
function tick() {                                 // 예상 시각과 날짜가 시간에 맞춰 바뀜
  if (drag || (nowMin() === shownMin && toKey(new Date()) === today)) return;
  shownMin = nowMin();
  const now = toKey(new Date());
  if (now !== today) {
    if (selected === today) selected = now;
    if (weekStart === today) weekStart = now;
    today = now;
    renderChips();
  }
  const act = document.activeElement, id = act?.closest?.('#main [data-id]')?.dataset.id;
  const sel = act?.dataset?.act ? `[data-act="${act.dataset.act}"]` : '[data-grip]';
  render();
  if (id) $('main').querySelector(`[data-id="${id}"] ${sel}`)?.focus({ preventScroll: true });
}
setInterval(tick, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

store.load();
render();
renderChips();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
