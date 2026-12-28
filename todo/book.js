// 다이어리 한 면을 HTML로 그림. 왼쪽: 월·화·수 / 오른쪽: 목·금·토(아래에 일요일과 Todo 스택)
import { addDays, dayText, durText, fromKey, hourText, toHM, weekday, weekNo, DAY_EN, MONTH_EN, WEEK } from './dates.js';
import * as store from './store.js';

export const REPEAT = { daily: '매일', weekdays: '평일마다', weekly: '매주' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MIN_ROWS = 14, SAT_ROWS = 4, SUN_ROWS = 3, FIRST_HOUR = 8, LAST_HOUR = 20;

const span = (date, min) => Math.max(min, ...store.day(date).map((t) => t.row + 1));
const satRows = (week) => span(addDays(week, 5), SAT_ROWS);
const sunRows = (week) => span(addDays(week, 6), SUN_ROWS);
/** 이 주를 다 그리는 데 필요한 줄 수 (양쪽 면이 같은 높이가 되도록) */
export function rowsFor(week) {
  const weekdays = [0, 1, 2, 3, 4].map((i) => span(addDays(week, i), MIN_ROWS));
  return Math.max(...weekdays, satRows(week) + sunRows(week) + 2 + Math.max(store.stack().length, 1));
}

export function sticker(t, row) {
  const bits = [t.time != null && !t.doneAt && toHM(t.time), t.dur && durText(t.dur), t.repeat && (t.repeat === 'weekly' ? `매주 ${WEEK[t.dow]}` : REPEAT[t.repeat]), t.tag && `#${t.tag}`, t.note && '메모'].filter(Boolean);
  const time = t.doneAt ? hourText(store.minOf(t.doneAt)) : '';
  const label = t.doneAt ? `${toHM(store.minOf(t.doneAt))}에 끝냄, 시간 고치기` : '끝냄으로 표시하고 시간 적기';
  return `<div class="stk c-${t.color}" data-id="${t.id}" style="--r:${row}">
    <button class="txt" data-act="edit"><span class="clip"><span class="ttl${t.star ? ' star' : ''}${t.title.length > 8 ? ' long' : ''}">${esc(t.title)}</span>${bits.length ? ` <small>${esc(bits.join(' '))}</small>` : ''}</span></button>
    <button class="tail" data-act="tail" aria-label="${esc(t.title)}, ${label}" title="${label}">${time}</button></div>`;
}

function dayCol(date, rows, today, target, cls = '') {
  const d = fromKey(date);
  const body = store.day(date).map((t) => sticker(t, t.row)).join('');
  const mark = target?.date === date ? `<div class="target" style="--r:${target.row}"></div>` : '';
  return `<section class="daycol ${cls}${date === today ? ' today' : ''}" aria-label="${dayText(date, today).full}">
    <h2><b>${d.getDate()}</b> ${DAY_EN[weekday(date)]}</h2>
    <div class="slots" data-date="${date}" style="--n:${rows}">${mark}${body}</div></section>`;
}
const hours = () => Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => `<i style="--r:${i}">${FIRST_HOUR + i}</i>`).join('');

export function page(side, week, rows, today, target) {
  const col = (i, n = rows, cls = '') => dayCol(addDays(week, i), n, today, target, cls);
  let cols;
  if (side === 'left') cols = [0, 1, 2].map((i) => col(i)).join('');
  else {
    const sat = satRows(week), sun = sunRows(week), list = store.stack();
    cols = `${col(3)}${col(4)}<div class="weekend">${col(5, sat)}${col(6, sun, 'inline')}
      <section class="daycol inline todo" aria-label="Todo 스택, ${list.length}개"><h2>TODO <b>${list.length || ''}</b></h2>
      <div class="slots" data-stack style="--n:${rows - sat - sun - 2}">${list.map((t, i) => sticker(t, i)).join('')}
      ${list.length ? '' : '<p class="hint">위 칸에 할 일을 적으면 여기에 쌓여요</p>'}</div></section></div>`;
  }
  const foot = side === 'left'
    ? `<button class="corner" data-turn="-1" aria-label="앞으로 넘기기"></button><span>week ${weekNo(week)}</span>`
    : `<span>${MONTH_EN[fromKey(addDays(week, 3)).getMonth()]}</span><button class="corner" data-turn="1" aria-label="다음으로 넘기기"></button>`;
  return `<div class="hours" aria-hidden="true">${hours()}</div><div class="cols">${cols}</div><footer>${foot}</footer>`;
}
