// 다이어리 한 면을 HTML로 그림. 왼쪽: 월·화·수 / 오른쪽: 목·금·토/일(위아래 절반씩)·Todo 스택
import { addDays, dayText, durText, fromKey, hourText, toHM, weekday, weekNo, MONTH_EN, WEEK } from './dates.js';
import { hexOf } from './colors.js';
import * as store from './store.js';

export const REPEAT = { daily: '매일', weekdays: '평일마다', weekly: '매주' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MIN_ROWS = 15, FIRST_HOUR = 8, LAST_HOUR = 20;

const span = (date) => Math.max(0, ...store.day(date).map((t) => t.row + 1));
/** 이 주를 다 그리는 데 필요한 줄 수. 토·일이 똑같이 나뉘도록(가운데 한 줄은 일요일 제목) 늘 홀수 */
export function rowsFor(week, withTodo) {
  const [weekdays, weekend] = [[0, 1, 2, 3, 4], [5, 6]].map((l) => Math.max(...l.map((i) => span(addDays(week, i)))));
  return Math.max(MIN_ROWS, weekdays, weekend * 2 + 1, withTodo ? store.stack().length : 0) | 1;
}

export function sticker(t, row, col = 0) {
  const bits = [t.time != null && !t.doneAt && toHM(t.time), t.dur && durText(t.dur), t.repeat && (t.repeat === 'weekly' ? `매주 ${WEEK[t.dow]}` : REPEAT[t.repeat]), t.tag && `#${t.tag}`, t.note && '메모'].filter(Boolean);
  const time = t.doneAt ? hourText(store.minOf(t.doneAt)) : '';
  const label = t.doneAt ? `${toHM(store.minOf(t.doneAt))}에 끝냄, 시간 고치기` : '끝냄으로 표시하고 시간 적기';
  return `<div class="stk" data-id="${t.id}" style="--r:${row}; --k:${col}; --c:${hexOf(t.color)}">
    <button class="txt" data-act="edit"><span class="clip"><span class="ttl${t.star ? ' star' : ''}${t.title.length > 8 ? ' long' : ''}">${esc(t.title)}</span>${bits.length ? ` <small>${esc(bits.join(' '))}</small>` : ''}</span></button>
    <button class="tail" data-act="tail" aria-label="${esc(t.title)}, ${label}" title="${label}">${time}</button></div>`;
}

function dayCol(date, rows, today, target, cls = '') {
  const d = fromKey(date);
  const body = store.day(date).map((t) => sticker(t, t.row)).join('');
  const mark = target?.date === date ? `<div class="target" style="--r:${target.row}"></div>` : '';
  return `<section class="daycol ${cls}${date === today ? ' today' : ''}" aria-label="${dayText(date, today).full}">
    <h2><b>${d.getDate()}</b> ${WEEK[weekday(date)]}요일</h2>
    <div class="slots" data-date="${date}" style="--n:${rows}">${mark}${body}</div></section>`;
}
const hours = () => Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => `<i style="--r:${i}">${FIRST_HOUR + i}</i>`).join('');

/** Todo 스택. cols가 1보다 크면 옆으로 먼저 채움 (휴대폰에서 다이어리 위에 놓을 때) */
export function todo(week, rows, cols = 1) {
  const list = store.stack();
  return `<section class="daycol todo" aria-label="Todo 스택, ${list.length}개"><h2>TODO <span>${weekNo(week)}주</span></h2>
    <div class="slots" data-stack data-cols="${cols}" style="--n:${rows}">${list.map((t, i) => sticker(t, Math.floor(i / cols), i % cols)).join('')}
    ${list.length ? '' : '<p class="hint">위 칸에 할 일을 적으면 여기에 쌓여요</p>'}</div></section>`;
}
export const TOP_COLS = 3;
export const todoTop = (week) => todo(week, Math.floor(store.stack().length / TOP_COLS) + 1, TOP_COLS);   // 끝에 놓을 빈자리 하나는 늘 남김

/** 그 면에 있는 날짜들의 월. 달이 바뀌는 주는 "6월–7월" */
const monthOf = (week, from, to) => [...new Set([from, to].map((i) => `${fromKey(addDays(week, i)).getMonth() + 1}월`))].join('–');

export function page(side, week, rows, today, target, withTodo) {
  const col = (i, n = rows, cls = '') => dayCol(addDays(week, i), n, today, target, cls);
  let cols;
  if (side === 'left') cols = [0, 1, 2].map((i) => col(i)).join('');
  else {
    const each = (rows - 1) / 2;
    cols = `${col(3)}${col(4)}<div class="weekend">${col(5, each)}${col(6, each, 'inline')}</div>${withTodo ? todo(week, rows) : ''}`;
  }
  const thu = fromKey(addDays(week, 3));          // 달·해가 바뀌는 주는 목요일 기준 (주차와 같은 기준)
  const foot = side === 'left'
    ? `<button class="corner" data-turn="-1" aria-label="앞으로 넘기기"></button><span>week ${weekNo(week)}</span>`
    : `<span>${MONTH_EN[thu.getMonth()]} ${thu.getFullYear()}</span><button class="corner" data-turn="1" aria-label="다음으로 넘기기"></button>`;
  const left = monthOf(week, 0, 2), month = side === 'left' ? left : monthOf(week, 3, 6);
  return `<div class="month${side === 'right' && month === left ? ' same' : ''}">${month}</div><div class="hours" aria-hidden="true">${hours()}</div><div class="cols">${cols}</div><footer>${foot}</footer>`;
}
