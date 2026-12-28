// 한 줄 입력 해석: "내일 3시 치과 1시간 #개인 !" → 날짜·시각·걸리는 시간·태그·중요
import { WEEK, addDays, fromKey, toKey, weekday, isKey } from './dates.js';

const PRE = '(?<=^|\\s)';                                   // 단어의 시작에서만
const POST = '(?:까지|부터|에)?(?=\\s|$|,)';                 // 조사까지 함께 지움
const rx = (s) => new RegExp(PRE + s + POST);
const nextDow = (from, dow) => addDays(from, (dow - weekday(from) + 7) % 7);
const key = (y, m, d) => { const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isKey(k) ? k : null; };

// 규칙마다 [정규식, 처리]. 처리가 false를 돌려주면 글자를 그대로 둡니다. 종류마다 먼저 맞는 규칙 하나만 씁니다.
const RULES = {
  repeat: [
    [rx('매일'), (m, o) => { o.repeat = 'daily'; }],
    [rx('(?:평일마다|평일 매일|매 평일)'), (m, o, t) => { o.repeat = 'weekdays'; o.date = [0, 1, 2].map((n) => addDays(t, n)).find((k) => weekday(k) % 6); }],
    [rx('매주(?: ?([일월화수목금토])요일(?:마다)?)?'), (m, o, t) => { o.repeat = 'weekly'; if (m[1]) o.date = nextDow(t, WEEK.indexOf(m[1])); }],
  ],
  date: [
    [rx('(오늘|내일|모레|글피)'), (m, o, t) => { o.date = addDays(t, ['오늘', '내일', '모레', '글피'].indexOf(m[1])); }],
    [rx('언젠가'), (m, o) => { o.date = null; }],
    [rx('(\\d{1,3})일 ?(?:뒤|후)'), (m, o, t) => { o.date = addDays(t, +m[1]); }],
    [rx('(이번 ?주|다음 ?주|다다음 ?주) ?([일월화수목금토])요일'), (m, o, t) => {
      const monday = addDays(t, -((weekday(t) + 6) % 7));     // 한 주는 월요일부터
      const w = m[1].startsWith('다다음') ? 14 : m[1].startsWith('다음') ? 7 : 0;
      o.date = addDays(monday, w + (WEEK.indexOf(m[2]) + 6) % 7);
    }],
    [rx('다음 ?주'), (m, o, t) => { o.date = addDays(t, 7); }],
    [rx('([일월화수목금토])요일'), (m, o, t) => { o.date = nextDow(t, WEEK.indexOf(m[1])); }],
    [rx('(\\d{4})[-./](\\d{1,2})[-./](\\d{1,2})'), (m, o) => { const k = key(+m[1], +m[2], +m[3]); if (!k) return false; o.date = k; }],
    [rx('(\\d{1,2})(?:월 ?|/)(\\d{1,2})일?'), (m, o, t) => {
      const y = fromKey(t).getFullYear();
      let k = key(y, +m[1], +m[2]);
      if (!k || k < t) k = key(y + 1, +m[1], +m[2]) || k;     // 이미 지난 날짜는 내년으로
      if (!k) return false;
      o.date = k;
    }],
    [rx('(\\d{1,2})일'), (m, o, t) => {
      const d = fromKey(t);
      for (let i = 0; i < 3; i++) {
        const y = d.getFullYear() + Math.floor((d.getMonth() + i) / 12), mo = (d.getMonth() + i) % 12 + 1;
        const k = key(y, mo, +m[1]);
        if (k && k >= t) { o.date = k; return; }
      }
      return false;
    }],
  ],
  time: [
    [rx('(?:(오전|오후|아침|점심|저녁|밤|새벽) ?)?(\\d{1,2})시(?: ?(\\d{1,2})분| ?(반))?'), (m, o, t) => {
      let h = +m[2];
      const min = m[4] ? 30 : +(m[3] || 0), part = m[1];
      if (h > 24 || min > 59) return false;
      if (h === 24 || (h === 12 && part === '밤')) { o.time = min; o.date = addDays(o.date || t, 1); return; }
      if (['오후', '점심', '저녁', '밤'].includes(part)) { if (h < 12 && !(part === '밤' && h < 5) && !(part === '점심' && h > 5)) h += 12; }
      else if (['오전', '새벽', '아침'].includes(part)) { if (h === 12) h = 0; }
      else if (h >= 1 && h <= 6) h += 12;                     // 그냥 "3시"는 오후로 봄
      o.time = h * 60 + min;
    }],
    [rx('(\\d{1,2}):(\\d{2})'), (m, o) => { if (+m[1] > 23 || +m[2] > 59) return false; o.time = +m[1] * 60 + +m[2]; }],
    [rx('정오'), (m, o) => { o.time = 720; }],
  ],
  dur: [
    [rx('(\\d{1,2}(?:\\.\\d)?)시간(?: ?(\\d{1,2})분| ?(반))?(?: ?동안)?'), (m, o) => { return setDur(o, Math.round(+m[1] * 60) + (m[3] ? 30 : +(m[2] || 0))); }],
    [rx('(\\d{1,3})분(?: ?동안)?'), (m, o) => setDur(o, +m[1])],
  ],
  tag: [[new RegExp(PRE + '#([^\\s#]+)'), (m, o) => { o.tag = m[1].slice(0, 20); }]],
  star: [[/(?<=^|\s)!+(?=\s|$)/, (m, o) => { o.star = true; }]],
};
function setDur(o, min) { if (min < 1 || min > 1440) return false; o.dur = min; }

/**
 * @param {string} raw 입력한 글
 * @param {string} today 오늘 날짜
 * @param {Set<string>} [skip] 해석하지 않을 종류 (사용자가 ×로 끈 것)
 * @returns {{title:string, date?:string|null, time?:number, dur?:number, tag?:string, star?:boolean, repeat?:string, found:string[]}}
 */
export function parse(raw, today, skip = new Set()) {
  let s = raw.trim();
  const o = { found: [] };
  for (const [kind, rules] of Object.entries(RULES)) {
    if (skip.has(kind)) continue;
    if (kind === 'date' && o.date) continue;                  // "매주 월요일"에서 이미 정해짐
    for (const [re, fn] of rules) {
      const m = re.exec(s);
      if (!m || fn(m, o, today) === false) continue;
      s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
      o.found.push(kind);
      break;
    }
  }
  o.title = s.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  return o;
}
