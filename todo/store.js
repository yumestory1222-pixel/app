// 할 일 저장(localStorage)과 조작. 화면과는 무관합니다.
// date가 null이면 아직 안 붙인 Todo 스택(배열 순서 = 스택 순서), 있으면 그 날 row번째 줄에 붙인 스티커입니다.
import { colorId, DEFAULT_COLOR, DEFAULT_QUICK } from './colors.js';
import { fontOf } from './fonts.js';
import { addDays, isKey, toKey, weekday } from './dates.js';

export const STORE_KEY = 'todo-stack-v1';
const REPEATS = ['daily', 'weekdays', 'weekly'];
export const SIZE = { min: 80, max: 150, step: 10 };              // 글씨 크기(%)
/** 가죽색. 실제 색은 style.css의 [data-leather] */
export const LEATHERS = { green: '초록', navy: '네이비', burgundy: '버건디', camel: '카멜', brown: '초콜릿', black: '블랙', rose: '로즈핑크', sky: '스카이블루', lavender: '라벤더' };
/** 종이색. 실제 색은 style.css의 [data-paper] */
export const PAPERS = { white: '화이트', cream: '미색·크림', natural: '내추럴 화이트', pink: '파스텔 분홍', yellow: '파스텔 노랑', green: '파스텔 연두', blue: '파스텔 하늘', purple: '파스텔 보라', kraft: '크라프트' };
const PM_ROW = 6;                                             // 오후에 한 일은 14시 줄부터
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
export const minOf = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };

/** 저장·백업 파일에서 온 값은 믿지 않고 아는 항목만 골라 씀 */
function clean(t) {
  if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
  const doneAt = Number.isFinite(t.doneAt) && t.doneAt > 0 && t.doneAt < 8e15 ? t.doneAt : null;
  const date = isKey(t.date) ? t.date : doneAt ? toKey(new Date(doneAt)) : null;
  return {
    id: typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) ? t.id : newId(),
    title: t.title.trim().slice(0, 300),
    note: typeof t.note === 'string' ? t.note.slice(0, 5000) : '',
    color: colorId(t.color) || DEFAULT_COLOR,
    date,
    row: date ? int(t.row, 0, 200) : null,
    time: date ? int(t.time, 0, 1439) : null,
    dur: int(t.dur, 1, 1440),
    tag: typeof t.tag === 'string' ? t.tag.trim().replace(/^#/, '').slice(0, 20) : '',
    star: !!t.star,
    repeat: date && REPEATS.includes(t.repeat) ? t.repeat : '',
    dow: int(t.dow, 0, 6) ?? (date ? weekday(date) : null),   // 매주 반복의 기준 요일
    doneAt,
    nextId: typeof t.nextId === 'string' ? t.nextId : null,    // 완료하면서 만든 다음 반복
  };
}
export function sanitize(data) {
  if (!data || !Array.isArray(data.tasks)) return null;
  const seen = new Set();
  const tasks = data.tasks.map(clean).filter((t) => t && !seen.has(t.id) && seen.add(t.id));
  settle(tasks);
  const s = data.settings || {};
  const quick = [...new Set([...(Array.isArray(s.quick) ? s.quick : []), ...DEFAULT_QUICK].filter((c) => typeof c === 'string').map(colorId).filter(Boolean))].slice(0, 7);
  const color = colorId(s.color) || DEFAULT_COLOR;
  if (!quick.includes(color)) quick.splice(0, 7, color, ...quick.slice(0, 6));
  return { tasks, settings: { addTo: s.addTo === 'bottom' ? 'bottom' : 'top', color, quick, font: fontOf(s.font) ? s.font : '', size: int(s.size, SIZE.min, SIZE.max) ?? 100, paper: typeof s.paper === 'string' && Object.hasOwn(PAPERS, s.paper) ? s.paper : 'natural', leather: typeof s.leather === 'string' && Object.hasOwn(LEATHERS, s.leather) ? s.leather : 'green' } };
}

const half = (date) => weekday(date) % 6 === 0;                // 토·일은 칸이 짧아 오전·오후를 나누지 않음
const whenOf = (t) => (t.doneAt ? minOf(t.doneAt) : t.time);
function freeRow(tasks, task) {
  const used = new Set(tasks.filter((t) => t !== task && t.date === task.date && t.row != null).map((t) => t.row));
  let r = !half(task.date) && (whenOf(task) ?? 0) >= 780 ? PM_ROW : 0;
  while (used.has(r)) r++;
  return r;
}
/** 줄이 없거나 겹친 스티커에 빈 줄을 정해 줌 */
function settle(tasks) {
  const used = new Set();
  for (const t of tasks) {
    const k = `${t.date}/${t.row}`;
    if (!t.date || t.row == null) continue;
    if (used.has(k)) t.row = null; else used.add(k);
  }
  tasks.filter((t) => t.date && t.row == null).sort((a, b) => (whenOf(a) ?? 0) - (whenOf(b) ?? 0)).forEach((t) => { t.row = freeRow(tasks, t); });
}

export let state = sanitize({ tasks: [] });
export function load() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* 깨진 값이면 빈 상태로 */ }
  state = sanitize(data) || sanitize({ tasks: [] });
}
export function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch { return false; }
}
export const snapshot = () => JSON.stringify(state);
export const restore = (snap) => { state = sanitize(JSON.parse(snap)); };

/** 새 스티커 색. 자주 쓰는 줄에 없던 색이면 맨 앞에 넣고 맨 뒤 색을 뺌 */
export function pickColor(c) {
  const s = state.settings;
  s.color = c;
  if (!s.quick.includes(c)) s.quick = [c, ...s.quick].slice(0, 7);
}
export const get = (id) => state.tasks.find((t) => t.id === id);
export const stack = () => state.tasks.filter((t) => !t.date);
export const day = (date) => state.tasks.filter((t) => t.date === date);
export const overdue = (today) => state.tasks.filter((t) => t.date && t.date < today && !t.doneAt);

/** 스택의 index번째로. 시각·반복·완료 표시는 날짜가 없으면 뜻이 없어 지움 */
export function toStack(task, index) {
  state.tasks = state.tasks.filter((t) => t !== task);
  Object.assign(task, { date: null, row: null, time: null, repeat: '', doneAt: null });
  const before = stack()[index];
  if (before) state.tasks.splice(state.tasks.indexOf(before), 0, task);
  else state.tasks.push(task);
}
/** 날짜의 row번째 줄에 붙임. 이미 있던 스티커는 한 줄씩 밀림. row를 안 주면 알맞은 빈 줄 */
export function stick(task, date, row = null) {
  task.date = date;
  task.row = null;
  if (row == null) { task.row = freeRow(state.tasks, task); return; }
  let push = day(date).find((t) => t !== task && t.row === row);
  task.row = row;
  while (push) {
    const r = push.row + 1, next = day(date).find((t) => t !== task && t !== push && t.row === r);
    push.row = r;
    push = next;
  }
}
export function add(fields, row = null) {
  const t = clean({ ...fields, row: null });
  if (!t) return null;
  if (t.date) { state.tasks.push(t); stick(t, t.date, row); }
  else toStack(t, state.settings.addTo === 'top' ? 0 : Infinity);
  return t;
}
export function edit(task, fields) {
  const moved = fields.date !== task.date, dow = moved || fields.repeat !== task.repeat ? null : task.dow;
  const c = clean({ ...task, ...fields, dow, doneAt: fields.date ? task.doneAt : null });
  if (!c) return;
  Object.assign(task, c);
  if (!moved) return;
  if (task.date) {
    if (task.doneAt) task.doneAt = stamp(task.date, minOf(task.doneAt));
    stick(task, task.date);
  } else toStack(task, 0);
}
export function remove(id) { state.tasks = state.tasks.filter((t) => t.id !== id); }

export function nextDate(task, today) {
  let d = addDays(task.date > today ? task.date : today, 1);
  if (task.repeat === 'weekly') while (weekday(d) !== task.dow) d = addDays(d, 1);
  if (task.repeat === 'weekdays') while (weekday(d) % 6 === 0) d = addDays(d, 1);
  return d;
}
export const stamp = (date, min) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, 0, min).getTime(); };

/** date의 min분에 끝냄. 다른 곳에 있던 스티커면 그 날로 옮겨 붙임. 반복이면 다음 스티커를 만들어 둠 */
export function complete(task, date, min, today) {
  const again = !!task.doneAt;                                 // 이미 끝낸 일의 시간만 고치는 경우
  const next = !again && task.repeat ? clean({ ...task, id: newId(), date: nextDate(task, today), row: null, nextId: null }) : null;
  task.doneAt = stamp(date, min);
  if (task.date !== date) stick(task, date);
  if (next) { task.nextId = next.id; state.tasks.push(next); stick(next, next.date); }
  return next;
}
export function reopen(task) {
  const next = task.nextId && get(task.nextId);
  if (next && !next.doneAt) remove(next.id);
  task.nextId = null;
  task.doneAt = null;
}
