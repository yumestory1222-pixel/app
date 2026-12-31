// 할 일 저장(localStorage)과 조작. 화면과는 무관합니다.
// 루틴은 스티커가 아니라 틀(state.routines)이고, 붙이거나 끝낼 때마다 스티커가 하나씩 생깁니다.
// date가 null이면 아직 안 붙인 Todo 스택(배열 순서 = 스택 순서), 있으면 그 날 row번째 줄에 붙인 스티커입니다.
// cart면 다이어리 아래 비고 칸의 메모(날짜 없음, 배열 순서 = 적은 순서). 예전 장바구니와 같은 항목을 씁니다.
// memo면 메모: 비고 칸에 있거나, 날짜에 붙인 포스트잇(MEMO_ROWS줄을 차지, 끝냄·시각·반복 없음)입니다.
import { colorId, DEFAULT_COLOR, DEFAULT_QUICK } from './colors.js';
import { fontOf } from './fonts.js';
import { addDays, isKey, monday, toKey, weekday } from './dates.js';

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

/** 적은 주소를 http(s) 주소로. "naver.com"처럼 적으면 https://를 붙이고, 열 수 없는 주소면 null */
export function urlOf(text) {
  const s = String(text ?? '').trim();
  if (!s || /\s/.test(s) || s.length > 2000) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : null;
  } catch { return null; }
}
/** 단어에 단 링크 [{word, url}]. title을 주면 거기 없는 단어의 링크는 버림. 같은 단어는 마지막 것만 */
function cleanLinks(links, title, max = 20) {
  const map = new Map();
  for (const l of Array.isArray(links) ? links : []) {
    const word = typeof l?.word === 'string' ? l.word.trim() : '', url = typeof l?.url === 'string' ? urlOf(l.url) : null;
    if (word && word.length <= 300 && url && (title == null || title.includes(word))) { map.delete(word); map.set(word, url); }
  }
  return [...map].slice(-max).map(([word, url]) => ({ word, url }));
}

const tagOf = (v) => (typeof v === 'string' ? v.trim().replace(/^#/, '').slice(0, 20).trim() : '');
const EMOJI = /^(?:\p{RI}{2}|[\d#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\p{EMod}]*[\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{EMod}]*)*)/u;
/** 글 맨 앞의 이모티콘 하나. 없으면 '' */
export const iconOf = (v) => (typeof v === 'string' && v.trim().match(EMOJI)?.[0].slice(0, 40)) || '';
/** 색 버튼에 보일 카테고리 표시: 정한 이모티콘, 없으면 이름의 첫 글자 */
export const markOf = (c) => c.icon || iconOf(c.name) || [...c.name][0].toUpperCase();
/** 카테고리 [{name, color, icon?: 이모티콘}]. 스티커의 tag가 name과 같으면 그 색으로 보임 */
function cleanCats(list) {
  const map = new Map();
  for (const c of Array.isArray(list) ? list : []) { const name = tagOf(c?.name), color = typeof c?.color === 'string' && colorId(c.color); const icon = iconOf(c?.icon); if (name && color && !map.has(name)) map.set(name, { name, color, ...(icon && { icon }) }); }
  return [...map.values()].slice(0, 50);
}

/** 예전 일정대기 칸(wait)에 둔 스티커는 그 날 일정으로. 날짜 없이 가로 6칸이던 때 둔 것은 놓였던 자리의 요일(월~토)로 */
function dated(t) {
  if (t?.wait !== true || t.doneAt) return t;
  const today = toKey(new Date()), cell = int(t.row, 0, 200);
  return { ...t, date: t.date || (cell == null ? today : addDays(monday(today), cell % 6)), row: null };   // 줄은 빈 곳으로
}

/** 저장·백업 파일에서 온 값은 믿지 않고 아는 항목만 골라 씀 */
/** 메모는 길게 쓸 수 있고 3줄만 보임. 포스트잇이 차지하는 줄도 3줄 */
export const MEMO_ROWS = 3;
export const tall = (t) => (t.memo ? MEMO_ROWS : 1);
const lines = (s) => s.replace(/\r\n?/g, '\n').split('\n').map((x) => x.trimEnd()).join('\n').trim();
export const LONG = 20000;                       // 메모 길이. 저장소를 다 채우지 않을 만큼만 막음
/** 할 일의 메모까지 합쳐 비고·포스트잇 메모 하나로 */
const asMemo = (t) => lines([t.title, t.note].filter((x) => typeof x === 'string' && x.trim()).join('\n')).slice(0, LONG).trim();
/** 메모를 할 일로: 첫 줄이 할 일이 되고 나머지는 그 할 일의 메모로 */
function asTask(t) {
  if (!t.memo) return;
  const all = lines(t.title), first = all.split('\n')[0].slice(0, 300);
  t.title = first.trim();
  t.note = all.slice(first.length).trim();
  delete t.memo;
}
const oneLine = (s) => s.replace(/\s*[\r\n]+\s*/g, ' ').trim();
export { clean as cleanTask };
function clean(t) {
  t = dated(t);
  if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
  const cart = t.cart === true && !isKey(t.date), memo = cart || (t.memo === true && isKey(t.date));   // 장바구니에 담았던 것은 메모로
  const name = memo ? asMemo(t) : oneLine(t.title).slice(0, 300).trim(), words = cleanLinks(t.links, name);
  const url = (typeof t.url === 'string' && urlOf(t.url)) || words.find((l) => l.word === name)?.url;   // 예전에 할 일 전체에 단 링크는 스티커 링크로
  const doneAt = !memo && Number.isFinite(t.doneAt) && t.doneAt > 0 && t.doneAt < 8e15 ? t.doneAt : null;
  const date = isKey(t.date) ? t.date : doneAt && !cart ? toKey(new Date(doneAt)) : null;
  return {
    id: typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) ? t.id : newId(),
    title: name,
    links: words.filter((l) => l.word !== name),
    ...(url && { url }),                                       // 스티커 링크. 없으면 항목도 없음
    note: !memo && typeof t.note === 'string' ? t.note.slice(0, LONG) : '',
    color: colorId(t.color) || DEFAULT_COLOR,
    ...(cart && { cart }), ...(memo && { memo }),              // 비고 칸의 메모, 포스트잇에만 항목이 있음
    date, wait: false,                                         // wait는 쓰지 않지만, 없애면 연동에서 모든 스티커가 바뀐 것으로 보임
    row: date ? int(t.row, 0, 200) : null,
    time: date && !memo ? int(t.time, 0, 1439) : null,
    dur: memo ? null : int(t.dur, 1, 1440),
    tag: tagOf(t.tag),                                         // 카테고리 이름. 등록한 카테고리에 없으면 그냥 태그로 보임
    star: !memo && !!t.star,
    repeat: date && !memo && REPEATS.includes(t.repeat) ? t.repeat : '',
    dow: int(t.dow, 0, 6) ?? (date ? weekday(date) : null),   // 매주 반복의 기준 요일
    doneAt,
    routine: date && !memo && typeof t.routine === 'string' && isKey(t.slot) ? t.routine.slice(0, 40) : null,   // 루틴에서 나온 스티커: 어느 루틴의
    slot: date && !memo && typeof t.routine === 'string' && isKey(t.slot) ? t.slot : null,                     // 어느 날 몫인지
    nextId: typeof t.nextId === 'string' ? t.nextId : null,    // 완료하면서 만든 다음 반복
  };
}
export const FREQ = { daily: '매일', weekly: '매주', yearly: '매년' };
/** 루틴 {title, color, freq, dows: 매주 하는 요일들, md: 매년 하는 날 'MM-DD', time} */
export function cleanRoutine(r) {
  if (!r || typeof r.title !== 'string' || !r.title.trim()) return null;
  const freq = typeof r.freq === 'string' && Object.hasOwn(FREQ, r.freq) ? r.freq : 'daily';
  const dows = [...new Set(Array.isArray(r.dows) ? r.dows.filter((d) => int(d, 0, 6) != null) : [])].sort((a, b) => (a + 6) % 7 - (b + 6) % 7);
  const md = typeof r.md === 'string' && isKey(`2024-${r.md}`) ? r.md : null;
  const tag = tagOf(r.tag);
  if ((freq === 'weekly' && !dows.length) || (freq === 'yearly' && !md)) return null;
  return {
    id: typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) ? r.id : newId(),
    title: r.title.trim().slice(0, 300), color: colorId(r.color) || DEFAULT_COLOR, freq, ...(tag && { tag }),
    dows: freq === 'weekly' ? dows : [], md: freq === 'yearly' ? md : null, time: int(r.time, 0, 1439),
  };
}
/** 휴지통: 최근에 지운 것부터 [{at: 지운 때, kind: 't' 할 일 | 'r' 루틴, item}] */
export const BIN_MAX = 10;
const binKey = (b) => `${b.kind}:${b.item.id}`;
export function cleanBin(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((b) => {
    const item = b?.kind === 'r' ? cleanRoutine(b.item) : b?.kind === 't' ? clean(b.item) : null;
    return item && Number.isFinite(b.at) ? { at: b.at, kind: b.kind, item } : null;
  }).filter(Boolean).sort((a, b) => b.at - a.at || (binKey(a) < binKey(b) ? -1 : 1))
    .filter((b) => !seen.has(binKey(b)) && seen.add(binKey(b))).slice(0, BIN_MAX);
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
  const ids = new Set();
  const routines = (Array.isArray(data.routines) ? data.routines : []).map(cleanRoutine).filter((r) => r && !ids.has(r.id) && ids.add(r.id));
  return { tasks, routines, links: cleanLinks(data.links, null, 200), cats: cleanCats(data.cats), bin: cleanBin(data.bin), settings: { addTo: s.addTo === 'bottom' ? 'bottom' : 'top', color, quick, font: fontOf(s.font) ? s.font : '', size: int(s.size, SIZE.min, SIZE.max) ?? 100, paper: typeof s.paper === 'string' && Object.hasOwn(PAPERS, s.paper) ? s.paper : 'natural', leather: typeof s.leather === 'string' && Object.hasOwn(LEATHERS, s.leather) ? s.leather : 'green' } };
}

const half = (date) => weekday(date) % 6 === 0;                // 토·일은 칸이 짧아 오전·오후를 나누지 않음
const whenOf = (t) => (t.doneAt ? minOf(t.doneAt) : t.time);
/** 스티커나 포스트잇이 차지하는 줄들 */
const rowsOf = (t) => Array.from({ length: tall(t) }, (_, i) => t.row + i);
const covered = (list) => new Set(list.flatMap(rowsOf));
function freeRow(tasks, task) {
  const used = covered(tasks.filter((t) => t !== task && t.date === task.date && t.row != null));
  let r = !half(task.date) && (whenOf(task) ?? 0) >= 780 ? PM_ROW : 0;
  while (rowsOf({ ...task, row: r }).some((x) => used.has(x))) r++;
  return r;
}
/** 줄이 없거나 겹친 스티커에 빈 줄을 정해 줌 */
function settle(tasks) {
  const used = new Set();
  for (const t of tasks) {
    if (!t.date || t.row == null) continue;
    const keys = rowsOf(t).map((r) => `${t.date}/${r}`);
    if (keys.some((k) => used.has(k))) t.row = null; else keys.forEach((k) => used.add(k));
  }
  tasks.filter((t) => t.date && t.row == null).sort((a, b) => (whenOf(a) ?? 0) - (whenOf(b) ?? 0)).forEach((t) => { t.row = freeRow(tasks, t); });
}

export let state = sanitize({ tasks: [] });
export function load() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* 깨진 값이면 빈 상태로 */ }
  state = sanitize(data) || sanitize({ tasks: [] });
  if (Array.isArray(data?.tasks) && data.tasks.some((t) => dated(t) !== t)) save();   // 옮긴 자리가 다음에 또 바뀌지 않게
}
export function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { return false; }
  globalThis.dispatchEvent?.(new Event('todo-saved'));        // 연동(sync.js)에 알림
  return true;
}
/** 다른 기기와 합친 내용으로 바꿈 */
export const replace = (data) => { state = sanitize({ ...state, ...data }); };
export const snapshot = () => JSON.stringify(state);
export const restore = (snap) => { state = sanitize(JSON.parse(snap)); };

/** 새 스티커 색. 자주 쓰는 줄에 없던 색이면 맨 앞에 넣고 맨 뒤 색을 뺌 */
export function pickColor(c) {
  const s = state.settings;
  s.color = c;
  if (!s.quick.includes(c)) s.quick = [c, ...s.quick].slice(0, 7);
}
/** 단어 링크(state.links): 모든 스티커와 루틴에서 그 단어에 달림. 스티커에 따로 단 링크가 먼저 */
export const linksOf = (t) => new Map([...state.links, ...(t.links || [])].filter((l) => t.title.includes(l.word)).map((l) => [l.word, l.url]));
/** 단어 링크를 넣거나 고침. was는 수정 전 단어 */
export function saveLink(word, url, was = word) {
  const i = state.links.findIndex((l) => l.word === was), rest = state.links.filter((l) => l.word !== was && l.word !== word);
  if (i < 0) rest.push({ word, url }); else rest.splice(i, 0, { word, url });
  state.links = rest;
}
export function removeLink(word) { state.links = state.links.filter((l) => l.word !== word); }
/** 스티커·루틴이 속한 카테고리와 보일 색 */
export const catOf = (it) => (it.tag ? state.cats.find((c) => c.name === it.tag) : undefined);
/** 새 스티커가 들어갈 카테고리: 적은 #이름, 보고 있는 탭, 고른 색을 쓰는 (첫) 카테고리 순 */
export const tagFor = (typed, tab) => typed || tab || state.cats.find((c) => c.color === state.settings.color)?.name || '';
export const colorOf = (it) => catOf(it)?.color ?? it.color;
/** 카테고리를 넣거나 고침. was는 수정 전 이름. 이름을 바꾸면 거기 속한 것도 따라감. icon을 안 주면 있던 이모티콘 그대로 */
export function saveCat(name, color, was = '', icon = state.cats.find((c) => c.name === (was || name))?.icon) {
  name = tagOf(name);
  if (!name) return '';
  const i = state.cats.findIndex((c) => c.name === (was || name)), rest = state.cats.filter((c) => c.name !== was && c.name !== name);
  rest.splice(i < 0 ? rest.length : i, 0, { name, color, icon });
  state.cats = cleanCats(rest);
  if (was && was !== name) for (const it of [...state.tasks, ...state.routines]) if (it.tag === was) it.tag = name;
  return name;
}
/** 카테고리를 names 순서로 놓음 */
export function orderCats(names) { const at = (c) => names.indexOf(c.name) + 1 || Infinity; state.cats = [...state.cats].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))); }
export function removeCat(name) { state.cats = state.cats.filter((c) => c.name !== name); }
export const get = (id) => state.tasks.find((t) => t.id === id);
/** 보고 있는 카테고리 탭. 비었으면 전체. 저장하지 않음. 아래 목록들은 이 카테고리 것만 주고, 숨은 스티커의 자리와 순서는 그대로 둠 */
let only = '';
export const show = (name) => { only = name; };
export const viewing = () => only;
export const seen = (it) => !only || it.tag === only;
/** Todo 스택. star를 주면 우선순위 칸(true)이나 나머지(false)만. 우선순위 칸 = 중요한 일 */
const allStack = (star) => state.tasks.filter((t) => !t.date && !t.cart && (star == null || t.star === star));
export const stack = (star) => allStack(star).filter(seen);
/** 그 날 일정에 붙인 스티커 */
const allDay = (date) => state.tasks.filter((t) => t.date === date);
export const day = (date) => allDay(date).filter(seen);
/** 비고 칸의 메모 */
const allCart = () => state.tasks.filter((t) => t.cart);
export const cart = () => allCart().filter(seen);
export const overdue = (today) => state.tasks.filter((t) => t.date && t.date < today && !t.doneAt && !t.memo && seen(t));

const UNDATED = { date: null, row: null, time: null, repeat: '', doneAt: null, routine: null, slot: null };
/** 스택의 index번째로. star로 우선순위 칸과 나머지를 오감. 시각·반복·완료 표시는 날짜가 없으면 뜻이 없어 지움 */
export function toStack(task, index, star = task.star) {
  state.tasks = state.tasks.filter((t) => t !== task);
  Object.assign(task, { star, ...UNDATED });
  delete task.cart;
  asTask(task);
  insert(task, (index ? stack(star) : allStack(star))[index]);   // 맨 위는 숨은 것보다도 위
}
/** 비고 칸의 index번째 메모로 */
export function toCart(task, index = Infinity) {
  state.tasks = state.tasks.filter((t) => t !== task);
  Object.assign(task, { ...UNDATED, star: false, dur: null, cart: true, memo: true, title: asMemo(task), note: '' });
  insert(task, (index ? cart() : allCart())[index]);
}
const insert = (task, before) => state.tasks.splice(before ? state.tasks.indexOf(before) : state.tasks.length, 0, task);
/** 날짜의 row번째 줄에 붙임. 메모는 포스트잇이 됨. 이미 있던 스티커는 아래로 밀림. row를 안 주면 알맞은 빈 줄 */
export function stick(task, date, row = null) {
  delete task.cart;
  Object.assign(task, { date, row: null });
  if (row == null) task.row = freeRow(state.tasks, task); else place(allDay(date), task, row);
}
function place(list, task, row) {
  const rest = list.filter((t) => t !== task && t.row != null).sort((a, b) => a.row - b.row);
  task.row = rest.find((t) => t.row < row && t.row + tall(t) > row)?.row ?? row;   // 포스트잇 중간에 놓으면 그 포스트잇 자리에
  let end = task.row + tall(task);
  for (const t of rest) {
    if (t.row < task.row) continue;
    if (t.row >= end) break;                                   // 빈 줄을 만나면 그 아래는 그대로
    t.row = end;
    end += tall(t);
  }
}
export function add(fields, row = null) {
  const t = clean({ ...fields, row: null });
  if (!t) return null;
  if (t.date) { state.tasks.push(t); stick(t, t.date, row); }
  else if (t.cart) toCart(t);
  else toStack(t, state.settings.addTo === 'top' && !t.star ? 0 : Infinity);   // 우선순위 칸에는 적은 순서대로
  return t;
}
export function edit(task, fields) {
  const moved = fields.date !== task.date, starred = !!fields.star !== task.star, dow = moved || fields.repeat !== task.repeat ? null : task.dow;
  const inCart = !!task.cart && !fields.date;
  const c = clean({ ...task, ...fields, cart: inCart, dow, doneAt: fields.date ? task.doneAt : null });
  if (!c) return;
  delete task.cart;
  delete task.url;
  Object.assign(task, c);
  if (!moved) { if (!task.date && !task.cart && starred) toStack(task, task.star ? Infinity : 0); return; }
  if (task.date) {
    if (task.doneAt) task.doneAt = stamp(task.date, minOf(task.doneAt));
    stick(task, task.date);
  } else toStack(task, task.star ? Infinity : 0);
}
/** 기기마다 시계가 조금 달라도 방금 지운 것이 맨 앞에 오게 함 */
const toBin = (kind, item) => { if (item) state.bin = cleanBin([{ at: Math.max(Date.now(), (state.bin[0]?.at ?? 0) + 1), kind, item: structuredClone(item) }, ...state.bin.filter((b) => binKey(b) !== `${kind}:${item.id}`)]); };
export function remove(id) { toBin('t', get(id)); state.tasks = state.tasks.filter((t) => t.id !== id); }
const lives = (b) => (b.kind === 'r' ? routine(b.item.id) : get(b.item.id));
/** 휴지통에 보일 것. 다른 기기에서 되돌려 이미 살아 있는 것은 뺌 */
export const binned = () => state.bin.filter((b) => !lives(b));
/** 지우기 전 자리로 되살림. 그 줄이 찼으면 빈 줄, 스택이면 맨 위 */
export function revive(kind, id) {
  const b = state.bin.find((x) => x.kind === kind && x.item.id === id);
  if (!b) return null;
  state.bin = state.bin.filter((x) => x !== b);
  if (lives(b)) return lives(b);
  const { item } = b;
  if (kind === 'r') state.routines.push(item);
  else if (item.cart) toCart(item);
  else if (!item.date) toStack(item, 0);
  else {
    state.tasks.push(item);
    if (item.row == null || rowsOf(item).some((r) => covered(allDay(item.date).filter((t) => t !== item)).has(r))) item.row = freeRow(state.tasks, item);
  }
  return item;
}
export function emptyBin() { state.bin = []; }

export function nextDate(task, today) {
  let d = addDays(task.date > today ? task.date : today, 1);
  if (task.repeat === 'weekly') while (weekday(d) !== task.dow) d = addDays(d, 1);
  if (task.repeat === 'weekdays') while (weekday(d) % 6 === 0) d = addDays(d, 1);
  return d;
}
/* ---------- 루틴 ---------- */
export const routine = (id) => state.routines.find((r) => r.id === id);
/** 매일 → 매주(요일 순) → 매년(날짜 순). 같으면 만든 순서 */
export const routines = (freq) => allRoutines(freq).filter(seen);
const allRoutines = (freq) => state.routines.filter((r) => r.freq === freq)
  .sort((a, b) => (freq === 'weekly' ? (a.dows[0] + 6) % 7 - (b.dows[0] + 6) % 7 : freq === 'yearly' ? a.md.localeCompare(b.md) : 0) || (a.time ?? 1440) - (b.time ?? 1440));
export function saveRoutine(fields, id) {
  const r = cleanRoutine({ ...(id && routine(id)), ...fields });
  if (!r) return null;
  if (id) { delete routine(id).tag; Object.assign(routine(id), r); } else state.routines.push(r);
  return r;
}
export function removeRoutine(id) { toBin('r', routine(id)); state.routines = state.routines.filter((r) => r.id !== id); }

const yearDay = (r, y) => { const k = `${y}-${r.md}`; return isKey(k) ? k : `${y}-02-28`; };   // 2월 29일은 평년에 28일
const due = (r, date) => (r.freq === 'daily' ? true : r.freq === 'weekly' ? r.dows.includes(weekday(date)) : yearDay(r, date.slice(0, 4)) === date);
/** 그 날 몫으로 이미 붙인(또는 끝낸) 스티커 */
export const made = (r, slot) => { const l = state.tasks.filter((t) => t.routine === r.id && t.slot === slot); return l.find((t) => t.doneAt) || l[0]; };
/** 지금 할 차례 {slot, task}. 매주는 이번 주 안에서 오늘 → 지나간 날 → 남은 날 순으로 안 끝낸 것, 다 끝냈으면 마지막 것 */
export function turnOf(r, today) {
  let slots = [today];
  if (r.freq === 'weekly') {
    const days = r.dows.map((d) => addDays(monday(today), (d + 6) % 7));
    slots = [...days.filter((d) => d === today), ...days.filter((d) => d < today).reverse(), ...days.filter((d) => d > today)];
  } else if (r.freq === 'yearly') {
    const y = +today.slice(0, 4), now = yearDay(r, y);
    // 한 달 넘게 지난 날은 못 한 것으로 두고 내년 차례로
    slots = [now < addDays(today, -30) && !made(r, now)?.doneAt ? yearDay(r, y + 1) : now];
  }
  const all = slots.map((slot) => ({ slot, task: made(r, slot) }));
  return all.find((x) => !x.task?.doneAt) || all.sort((a, b) => b.task.doneAt - a.task.doneAt)[0];
}
/** 오늘 해야 하는데 아직 안 끝낸 루틴 수 */
export const leftToday = (today) => state.routines.filter((r) => seen(r) && due(r, today) && !made(r, today)?.doneAt).length;
/** 다이어리에 미리 보일 매주·매년 루틴 [{r, row}]. 저장하지 않고 스티커가 없는 줄에 그림만 그림. 매일은 칸이 가득 차므로 뺌 */
export function plans(date, today) {
  if (date < today) return [];
  const used = covered(allDay(date));
  return [...allRoutines('weekly'), ...allRoutines('yearly')].filter((r) => due(r, date) && !made(r, date)).map((r) => {
    let row = !half(date) && (r.time ?? 0) >= 780 ? PM_ROW : 0;
    while (used.has(row)) row++;
    used.add(row);
    return { r, row };
  }).filter((p) => seen(p.r));
}
/** 루틴을 date에 붙일 스티커로 만듦. slot을 안 주면 그 날 몫, 그 날이 하는 날이 아니면 지금 차례 몫 */
export function fromRoutine(r, date, row, today, slot) {
  if (!slot) { const now = turnOf(r, today); slot = due(r, date) || now.task ? date : now.slot; }
  return add({ title: r.title, color: r.color, tag: r.tag, time: r.time, date, routine: r.id, slot }, row);
}

export const stamp = (date, min) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, 0, min).getTime(); };

/** date의 min분에 끝냄. 다른 곳에 있던 스티커면 그 날로 옮겨 붙임. 반복이면 다음 스티커를 만들어 둠 */
export function complete(task, date, min, today) {
  const again = !!task.doneAt;                                 // 이미 끝낸 일의 시간만 수정하는 경우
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
