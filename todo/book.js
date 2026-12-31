// 다이어리 한 면을 HTML로 그림. 왼쪽: 월·화·수 / 오른쪽: 목·금·토/일(위아래 절반씩)·Todo 스택
import { addDays, dayText, durText, fromKey, hourText, monday, toHM, toKey, weekday, weekNo, MONTH_EN, WEEK } from './dates.js';
import { hexOf } from './colors.js';
import * as store from './store.js';

export const REPEAT = { daily: '매일', weekdays: '평일마다', weekly: '매주' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MIN_ROWS = 13, FIRST_HOUR = 8, LAST_HOUR = 20;

const span = (date) => Math.max(0, ...store.day(date).map((t) => t.row + store.tall(t)));
/** 그 날의 스티커와 루틴 미리보기가 차지하는 줄 */
const spanAll = (date, today) => Math.max(span(date), ...store.plans(date, today).map((p) => p.row + 1));
/** 이 주를 다 그리는 데 필요한 줄 수. 토·일이 똑같이 나뉘도록(가운데 한 줄은 일요일 제목) 늘 홀수 */
export function rowsFor(week, withTodo, today) {
  const [weekdays, weekend] = [[0, 1, 2, 3, 4], [5, 6]].map((l) => Math.max(...l.map((i) => spanAll(addDays(week, i), today))));
  return Math.max(MIN_ROWS, weekdays, weekend * 2 + 1, withTodo === 'routine' ? routineRows().length : withTodo ? 1 + priRows(1) + store.stack(false).length : 0) | 1;
}

/** 할 일 글자. 링크를 단 단어는 누르면 열리게(data-url) 감쌈. 겹치면 긴 단어가 먼저 */
const CHAIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.2-1.2"/></svg>';
/** 스티커 글자. 스티커 링크가 있으면 앞에 누르면 열리는 아이콘 */
export const titleHtml = (t) => (t.url ? `<span class="lnk go" role="link" data-url="${esc(t.url)}" title="${esc(t.url)}" aria-label="링크 열기">${CHAIN}</span>` : '') + wordsHtml(t);
function wordsHtml(t) {
  const url = store.linksOf(t);
  if (!url.size) return esc(t.title);
  const any = [...url.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return t.title.split(new RegExp(`(${any})`)).map((s) => (url.has(s) ? `<span class="lnk" data-url="${esc(url.get(s))}" title="${esc(url.get(s))}">${esc(s)}</span>` : esc(s))).join('');
}

/** 메모. 비고 칸에서는 흰 카드, 날짜에 붙이면(post) 포스트잇 */
export const memo = (t, row, col, post) => `<div class="stk memo${post ? ' post' : ''}" data-id="${t.id}" style="--r:${row}; --k:${col}; --c:${hexOf(store.colorOf(t))}">
    <button class="txt" data-act="edit" title="메모 수정"><span class="clip"><span class="ttl">${titleHtml(t)}</span></span></button></div>`;
export function sticker(t, row, col = 0) {
  if (t.memo) return memo(t, row, col, true);
  const bits = [t.time != null && !t.doneAt && toHM(t.time), t.dur && durText(t.dur), t.repeat && (t.repeat === 'weekly' ? `매주 ${WEEK[t.dow]}` : REPEAT[t.repeat]), t.tag && !store.catOf(t) && `#${t.tag}`, t.note && '메모'].filter(Boolean);
  const time = !t.doneAt ? '' : hourText(store.minOf(t.doneAt));
  const label = t.doneAt ? `${toHM(store.minOf(t.doneAt))}에 끝냄, 시간 수정` : '끝냄으로 표시하고 시간 적기';
  return `<div class="stk" data-id="${t.id}" style="--r:${row}; --k:${col}; --c:${hexOf(store.colorOf(t))}">
    <button class="txt" data-act="edit"${store.catOf(t) ? ` title="${esc(t.tag)}"` : ''}><span class="clip"><span class="ttl${t.title.length > 8 ? ' long' : ''}">${titleHtml(t)}</span>${bits.length ? ` <small>${esc(bits.join(' '))}</small>` : ''}</span></button>
    <button class="tail" data-act="tail" aria-label="${esc(t.title)}, ${label}" title="${label}">${time}</button></div>`;
}

/** 루틴 언제 하는지: "매일", "매주 월·수", "매년 6/11" */
const whenText = (r, short) => [!short || r.freq === 'daily' ? store.FREQ[r.freq] : '', r.freq === 'weekly' ? (r.dows.length === 7 ? '날마다' : r.dows.map((d) => WEEK[d]).join('·')) : r.freq === 'yearly' ? r.md.split('-').map(Number).join('/') : ''].filter(Boolean).join(' ');
/** 루틴 스티커. id는 r:루틴:날짜. plan이면 다이어리에 미리 보이는 점선 스티커 */
function routineStk(r, row, col, today, plan, short) {
  const { slot, task } = plan ? { slot: plan } : store.turnOf(r, today);
  const at = task?.doneAt && toKey(new Date(task.doneAt));
  const done = !at ? '' : at === today ? hourText(store.minOf(task.doneAt)) : r.freq === 'weekly' ? WEEK[weekday(at)] : `${+at.slice(5, 7)}/${+at.slice(8)}`;
  const bits = [plan ? store.FREQ[r.freq] : short && r.freq === 'daily' ? '' : whenText(r, short), r.time != null && toHM(r.time)].filter(Boolean).join(' ');
  return `<div class="stk ${plan ? 'plan' : 'rtn'}${at ? ' done' : ''}" data-id="r:${r.id}:${slot}" style="--r:${row}; --k:${col}; --c:${hexOf(store.colorOf(r))}">
    <button class="txt" data-act="edit" aria-label="${esc(r.title)}, ${whenText(r)} 루틴 수정"><span class="clip"><span class="ttl${r.title.length > 8 ? ' long' : ''}">${titleHtml(r)}</span>${bits ? ` <small>${esc(bits)}</small>` : ''}</span></button>
    <button class="tail" data-act="tail" aria-label="${esc(r.title)}, ${at ? '끝냄, 시간 수정' : '끝냄으로 표시'}">${done}</button></div>`;
}

function dayCol(date, rows, today, target, cls = '') {
  const d = fromKey(date);
  const body = store.day(date).map((t) => sticker(t, t.row)).join('') + store.plans(date, today).map((p) => routineStk(p.r, p.row, 0, today, date)).join('');
  const mark = target?.date === date ? `<div class="target" style="--r:${target.row}"></div>` : '';
  return `<section class="daycol ${cls}${date === today ? ' today' : ''}" aria-label="${dayText(date, today).full}">
    <h2><b>${d.getDate()}</b> ${WEEK[weekday(date)]}요일</h2>
    <div class="slots" data-date="${date}" style="--n:${rows}">${mark}${body}</div></section>`;
}
const hours = (rows) => Array.from({ length: Math.min(rows, LAST_HOUR - FIRST_HOUR + 1) }, (_, i) => `<i style="--r:${i}">${FIRST_HOUR + i}</i>`).join('');

/** Todo·루틴 스택을 오가는 제목. 숫자는 오늘 남은 루틴 수 */
function tabs(week, on, today) {
  const left = store.leftToday(today);
  const tab = (id, text) => `<button data-panel="${id}" aria-pressed="${id === on}">${text}</button>`;
  return `<h2><span class="switch">${tab('todo', `TODO <span>${weekNo(week)}주</span>`)}${tab('routine', `루틴${left ? ` <b aria-label="오늘 남은 루틴 ${left}개">${left}</b>` : ''}`)}</span></h2>`;
}
/** 루틴 스택의 줄: 제목(매일·매주·매년)과 루틴 */
const routineRows = () => Object.entries(store.FREQ).flatMap(([freq, name]) => { const l = store.routines(freq); return l.length ? [name, ...l] : []; });
function routinePanel(week, rows, cols, today) {
  const list = cols > 1 ? Object.keys(store.FREQ).flatMap(store.routines) : routineRows();
  const n = cols > 1 ? Math.max(1, Math.ceil(list.length / cols)) : rows;
  return `<section class="daycol todo" aria-label="루틴 스택">${tabs(week, 'routine', today)}
    <div class="slots" data-routines style="--n:${n}">${list.map((x, i) => (typeof x === 'string' ? `<h3 class="freq" style="--r:${i}">${x}</h3>` : routineStk(x, Math.floor(i / cols), i % cols, today, '', cols === 1))).join('')}
    ${list.length ? '' : '<p class="hint">위 칸에 적고 매일·매주·매년을 고르면 여기에 쌓여요</p>'}</div></section>`;
}
/** 우선순위 칸의 줄 수. 끝에 놓을 빈자리 하나는 늘 남김 */
const priRows = (cols) => (cols > 1 ? Math.floor(store.stack(true).length / cols) + 1 : Math.max(3, store.stack(true).length + 1));
/** Todo 스택. 맨 위에 빨간 테두리의 우선순위 칸. cols가 1보다 크면 옆으로 먼저 채움 (휴대폰·태블릿에서 다이어리 위에 놓을 때) */
export function todo(week, rows, cols, panel, today) {
  if (panel === 'routine') return routinePanel(week, rows, cols, today);
  const pri = store.stack(true), list = store.stack(false), n = priRows(cols);
  const at = (t, i) => sticker(t, Math.floor(i / cols), i % cols);
  return `<section class="daycol todo" aria-label="Todo 스택, ${pri.length + list.length}개">${tabs(week, 'todo', today)}
    <div class="pri" role="group" aria-label="우선순위, ${pri.length}개"><h3>우선순위</h3>
    <div class="slots" data-stack="pri" data-cols="${cols}" style="--n:${n}">${pri.map(at).join('')}${pri.length ? '' : '<p class="hint">먼저 할 일을 여기로 끌어 놓으세요</p>'}</div></div>
    <div class="slots" data-stack="" data-cols="${cols}" style="--n:${cols > 1 ? rows : rows - 1 - n}">${list.map(at).join('')}
    ${pri.length || list.length ? '' : `<p class="hint">${store.viewing() ? `Todo 스택에 ${esc(store.viewing())} 스티커가 없어요` : '위 칸에 할 일을 적으면 여기에 쌓여요'}</p>`}</div></section>`;
}
export const TOP_COLS = 3;
export const todoTop = (week, panel, today) => todo(week, Math.floor(store.stack(false).length / TOP_COLS) + 1, TOP_COLS, panel, today);   // 끝에 놓을 빈자리 하나는 늘 남김

/** 그 면에 있는 날짜들의 월. 달이 바뀌는 주는 "6월–7월" */
const monthOf = (week, from, to) => [...new Set([from, to].map((i) => `${fromKey(addDays(week, i)).getMonth() + 1}월`))].join('–');

/** 다이어리 아래 비고 칸. 한 줄에 메모 wide개씩이고, 넓은 화면에서는 왼쪽 면(from 0)과 오른쪽 면(from 3)이 한 칸처럼 이어짐. 끝에 빈자리 하나는 늘 남김 */
const MEMO_COLS = 3, MEMO_COLS_PHONE = 2;
function memoBox(from, wide, cols) {
  const list = store.cart(), n = Math.floor(list.length / wide) + 1;
  return `<section class="cart" aria-label="비고${from ? ' 오른쪽' : `, 메모 ${list.length}개`}"><header>${from ? '' : `<h3>비고${list.length ? ` <span>${list.length}</span>` : ''}</h3>`}
    ${from + cols === wide ? '<button data-act="memo">+ 메모</button>' : ''}</header>
    <div class="slots" data-cart="${from}" data-wide="${wide}" data-cols="${cols}" style="--n:${n}; --cols:${cols}">
    ${list.map((t, i) => (i % wide >= from && i % wide < from + cols ? memo(t, Math.floor(i / wide), i % wide - from) : '')).join('')}${list.length || from ? '' : '<p class="hint">메모를 적어 두고 날짜로 끌면 포스트잇이 돼요</p>'}</div></section>`;
}

export function page(side, week, rows, today, target, withTodo) {
  const at = (i) => addDays(week, i), col = (i, n = rows, cls = '') => dayCol(at(i), n, today, target, cls);
  let cols;
  if (side === 'left') cols = [0, 1, 2].map((i) => col(i)).join('');
  else {
    const each = (rows - 1) / 2;
    cols = `${col(3)}${col(4)}<div class="weekend">${col(5, each)}${col(6, each, 'inline')}</div>${withTodo ? todo(week, rows, 1, withTodo, today) : ''}`;
  }
  const thu = fromKey(addDays(week, 3));          // 달·해가 바뀌는 주는 목요일 기준 (주차와 같은 기준)
  const foot = side === 'left'
    ? `<button class="corner" data-turn="-1" aria-label="앞으로 넘기기"></button><span>week ${weekNo(week)}</span>`
    : `<span>${MONTH_EN[thu.getMonth()]} ${thu.getFullYear()}</span><button class="corner" data-turn="1" aria-label="다음으로 넘기기"></button>`;
  const left = monthOf(week, 0, 2), month = side === 'left' ? left : monthOf(week, 3, 6);
  return `<div class="month${side === 'right' && month === left ? ' same' : ''}">${month}</div><div class="hours" aria-hidden="true">${hours(rows)}</div><div class="cols">${cols}</div>${memoBox(side === 'left' ? 0 : MEMO_COLS, MEMO_COLS * 2, MEMO_COLS)}<footer>${foot}</footer>`;
}

/** 휴대폰: 하루만 한 면에. 주말은 PC에서 반 칸이라 줄을 적게 두고, 끝에 빈 줄 하나는 남김 */
export function dayPage(date, today, target) {
  const d = fromKey(date), span = spanAll(date, today) + 1, n = weekday(date) % 6 ? Math.max(MIN_ROWS, span) : Math.max((MIN_ROWS - 1) / 2, span);
  return `<div class="month">${d.getMonth() + 1}월</div><div class="hours" aria-hidden="true">${hours(n)}</div><div class="cols">${dayCol(date, n, today, target)}</div>${memoBox(0, MEMO_COLS_PHONE, MEMO_COLS_PHONE)}
    <footer><span>week ${weekNo(monday(date))} · ${MONTH_EN[d.getMonth()]} ${d.getFullYear()}</span><button class="corner" data-turn="1" aria-label="다음 날로 넘기기"></button></footer>`;
}
