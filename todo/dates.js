// 날짜는 'YYYY-MM-DD'(기기 시간대), 시각은 자정부터 센 분(0~1439)으로 다룹니다.
export const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = (n) => String(n).padStart(2, '0');

export const toKey = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
export const weekday = (k) => fromKey(k).getDay();
export const isKey = (k) => typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && toKey(fromKey(k)) === k;

export const toHM = (min) => `${p2(Math.floor(min / 60) % 24)}:${p2(min % 60)}`;
export const fromHM = (s) => { const m = /^(\d\d):(\d\d)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };

export const monday = (k) => addDays(k, -((weekday(k) + 6) % 7));
export const DAY_EN = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** ISO 주 번호 (그 주 목요일이 속한 해 기준). mon = 월요일 날짜 */
export function weekNo(mon) {
  const thu = addDays(mon, 3);
  const jan4 = monday(`${thu.slice(0, 4)}-01-04`);
  return Math.round((fromKey(mon) - fromKey(jan4)) / 6048e5) + 1;
}
/** 다이어리에 적듯 "10시", "3시" */
export const hourText = (min) => `${Math.floor(min / 60) % 12 || 12}시`;

export function durText(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return [h && `${h}시간`, m && `${m}분`].filter(Boolean).join(' ') || '0분';
}
export function dayText(k, today) {
  const near = { [today]: '오늘', [addDays(today, 1)]: '내일', [addDays(today, 2)]: '모레', [addDays(today, -1)]: '어제' }[k];
  const d = fromKey(k);
  const full = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`;
  return { near, full };
}
