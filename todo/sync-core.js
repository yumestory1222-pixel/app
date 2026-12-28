// 기기 연동에서 합치는 규칙. 화면·네트워크와는 무관합니다.
// 할 일과 루틴은 하나씩(t:번호, r:번호), 스택 순서(order)와 단어 링크(links)는 통째로 한 묶음으로 주고받습니다.
import { cleanRoutine, cleanTask } from './store.js';

/** 상태 → Map(이름 → 값). 화면 꾸미기(색·글꼴·크기)는 기기마다 다르게 두려고 뺌 */
export function itemsOf(state) {
  const m = new Map();
  state.tasks.forEach((t) => m.set(`t:${t.id}`, t));
  state.routines.forEach((r) => m.set(`r:${r.id}`, r));
  const order = [...state.tasks.filter((t) => !t.date), ...state.routines].map((x) => x.id);
  if (order.length) m.set('order', order);
  if (state.links.length) m.set('links', Object.fromEntries(state.links.map((l) => [l.word, l.url])));
  return m;
}
/** Map → 상태. 날짜에 붙은 것은 번호 순으로 두어, 자리가 겹쳤을 때 어느 기기에서나 같은 스티커가 밀리게 함 */
export function stateOf(items) {
  const at = new Map((items.get('order') || []).map((id, i) => [id, i]));
  const pick = (k) => [...items].filter(([key]) => key.startsWith(k)).map(([, v]) => v);
  const byOrder = (a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1);
  const tasks = pick('t:');
  return {
    tasks: [...tasks.filter((t) => !t.date).sort(byOrder), ...tasks.filter((t) => t.date).sort((a, b) => (a.id < b.id ? -1 : 1))],
    routines: pick('r:').sort(byOrder),
    links: Object.entries(items.get('links') || {}).map(([word, url]) => ({ word, url })),
  };
}
/** 서버에서 온 값 확인. 못 쓰는 값이면 undefined */
export function cleanItem(key, json) {
  let v;
  try { v = JSON.parse(json); } catch { return undefined; }
  if (key === 'order') return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined;
  if (key === 'links') return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
  const c = key.startsWith('t:') ? cleanTask(v) : key.startsWith('r:') ? cleanRoutine(v) : null;
  return c && key.slice(2) === c.id ? c : undefined;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const PLACE = ['date', 'wait', 'row', 'time', 'doneAt', 'slot', 'nextId'];   // 따로 섞이면 안 되는 항목
/** 마지막으로 맞춘 값(base)에서 이 기기(mine)와 다른 기기(theirs)가 각각 바꾼 것을 합침. null은 없음(지움) */
export function merge(key, base, mine, theirs) {
  if (same(mine, theirs) || same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  if (!mine || !theirs) return mine || theirs;                 // 한쪽은 지우고 한쪽은 고쳤으면 남김
  if (key === 'order') return [...(base ? mine : theirs), ...(base ? theirs : mine).filter((id) => !(base ? mine : theirs).includes(id) && !base?.includes(id))];
  if (!base) return key === 'links' ? { ...mine, ...theirs } : theirs;
  const out = {}, moved = PLACE.some((k) => !same(mine[k], base[k]));
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const local = key.startsWith('t:') && PLACE.includes(k) ? moved : !same(mine[k], base[k]);
    const v = (local ? mine : theirs)[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}
