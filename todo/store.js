// 할 일 저장(localStorage)과 스택 조작. 화면과는 무관합니다.
// 할 일은 배열 하나에 담고, 같은 날짜끼리 배열 순서가 곧 스택 순서입니다(앞 = 맨 위).
import { addDays, isKey, weekday } from './dates.js';
import { slotFor } from './plan.js';

export const STORE_KEY = 'todo-stack-v1';
const REPEATS = ['daily', 'weekdays', 'weekly'];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** 저장·백업 파일에서 온 값은 믿지 않고 아는 항목만 골라 씀 */
function clean(t) {
  if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
  const date = isKey(t.date) ? t.date : null;
  return {
    id: typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) ? t.id : newId(),
    title: t.title.trim().slice(0, 300),
    note: typeof t.note === 'string' ? t.note.slice(0, 5000) : '',
    date,
    time: date ? int(t.time, 0, 1439) : null,
    dur: int(t.dur, 1, 1440),
    tag: typeof t.tag === 'string' ? t.tag.trim().replace(/^#/, '').slice(0, 20) : '',
    star: !!t.star,
    repeat: date && REPEATS.includes(t.repeat) ? t.repeat : '',
    dow: int(t.dow, 0, 6) ?? (date ? weekday(date) : null),   // 매주 반복의 기준 요일
    doneAt: Number.isFinite(t.doneAt) ? t.doneAt : null,
    nextId: typeof t.nextId === 'string' ? t.nextId : null,    // 완료하면서 만든 다음 반복
  };
}
export function sanitize(data) {
  if (!data || !Array.isArray(data.tasks)) return null;
  const seen = new Set();
  const tasks = data.tasks.map(clean).filter((t) => t && !seen.has(t.id) && seen.add(t.id));
  const s = data.settings || {};
  return { tasks, settings: { dayStart: int(s.dayStart, 0, 1439) ?? 540, addTo: s.addTo === 'bottom' ? 'bottom' : 'top' } };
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

export const get = (id) => state.tasks.find((t) => t.id === id);
export const stack = (date) => state.tasks.filter((t) => t.date === date && !t.doneAt);
export const overdue = (today) => state.tasks.filter((t) => t.date && t.date < today && !t.doneAt);

/** date 스택의 index번째 자리에 넣음 */
export function place(task, date, index) {
  state.tasks = state.tasks.filter((t) => t !== task);
  task.date = date;
  if (!date) { task.time = null; task.repeat = ''; }
  const list = stack(date);
  const before = list[index];
  if (before) state.tasks.splice(state.tasks.indexOf(before), 0, task);
  else state.tasks.push(task);
}
/** 새로 넣거나 다른 날로 옮길 때: 시각이 있으면 시간에 맞는 자리, 없으면 to 쪽 끝 */
export function drop(task, date, to, startMin) {
  const list = stack(date).filter((t) => t !== task);
  const index = date && task.time != null ? slotFor(task.time, list, startMin) : to === 'top' ? 0 : list.length;
  place(task, date, index);
}
export function add(fields, startMin) {
  const t = clean(fields);
  if (!t) return null;
  drop(t, t.date, state.settings.addTo, startMin);
  return t;
}
export function edit(task, fields) {
  const moved = fields.date !== task.date || fields.repeat !== task.repeat;
  const c = clean({ ...task, ...fields, dow: moved ? null : task.dow });
  if (c) Object.assign(task, c);
}
export function remove(id) { state.tasks = state.tasks.filter((t) => t.id !== id); }

export function nextDate(task, today) {
  let d = addDays(task.date > today ? task.date : today, 1);
  if (task.repeat === 'weekly') while (weekday(d) !== task.dow) d = addDays(d, 1);
  if (task.repeat === 'weekdays') while (weekday(d) % 6 === 0) d = addDays(d, 1);
  return d;
}
/** 완료. 반복이면 다음 할 일을 만들어 둠 */
export function complete(task, today, startMin) {
  task.doneAt = Date.now();
  if (!task.repeat) return null;
  const next = clean({ ...task, id: newId(), doneAt: null, nextId: null, date: nextDate(task, today) });
  task.nextId = next.id;
  drop(next, next.date, 'bottom', startMin);
  return next;
}
export function reopen(task) {
  const next = task.nextId && get(task.nextId);
  if (next && !next.doneAt) remove(next.id);
  task.nextId = null;
  task.doneAt = null;
  place(task, task.date, 0);
}
export function reorder(date, ordered) {
  const rest = state.tasks.filter((t) => !ordered.includes(t));
  state.tasks = [...ordered, ...rest];
}
