// 대본 다듬기: 문장으로 나누고, 한국어 숫자·단위·기호를 읽는 대로 풀어 씁니다. (화면·모델과 무관한 순수 함수)

export const LANGS = [
  { id: 'ko', name: '한국어' },
  { id: 'en', name: 'English' },
  { id: 'ja', name: '日本語' },
  { id: 'es', name: 'Español' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
  { id: 'vi', name: 'Tiếng Việt' },
  { id: 'id', name: 'Indonesia' },
];

// ---- 문장 나누기 ----
// 결과: [{ text, para }]  para = 이 문장 뒤에서 문단(빈 줄/줄바꿈)이 끝나는지
export function splitScript(script, lang = 'ko') {
  const max = lang === 'ko' || lang === 'ja' ? 110 : 260;
  const out = [];
  for (const line of script.replace(/\r/g, '').split('\n')) {
    const t = line.replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(t)) continue; // 기호만 있는 줄은 읽지 않음
    const parts = sentences(t).flatMap((s) => splitLong(s, max));
    parts.forEach((text, i) => out.push({ text, para: i === parts.length - 1 }));
  }
  return out;
}

function sentences(t) {
  // 마침표 뒤에 공백이 있을 때만 끊어서 "3.5", "example.com" 은 그대로 둠
  const raw = t.split(/(?<=[.!?…]["'”’)\]]*)\s+|(?<=[。！？][」』）]*)/u).filter((s) => s.trim());
  const out = [];
  for (const s of raw) {
    // "1. 첫째", "Mr. Kim" 처럼 번호·약어에서 끊겼거나 글자가 없는 조각은 이웃 문장에 붙임
    const prev = out[out.length - 1];
    if (prev && (/^\d+\.$/.test(prev) || /(^|\s)(Mr|Mrs|Ms|Dr|St|vs|No)\.$/.test(prev) || !/[\p{L}\p{N}]/u.test(s))) out[out.length - 1] = `${prev} ${s.trim()}`;
    else out.push(s.trim());
  }
  return out;
}

function splitLong(s, max) {
  const out = [];
  while (s.length > max) {
    const head = s.slice(0, max);
    // 쉼표 → 띄어쓰기 → 그냥 자르기 순서로 자연스러운 곳을 찾음
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('、'), head.lastIndexOf('; ')) + 1;
    if (cut < max * 0.4) cut = head.lastIndexOf(' ');
    if (cut < max * 0.4) cut = max;
    out.push(s.slice(0, cut).trim());
    s = s.slice(cut).trim();
  }
  if (s) out.push(s);
  return out;
}

// ---- 한국어 숫자 읽기 ----
const DIGIT = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL = ['', '십', '백', '천'];
const BIG = ['', '만', '억', '조', '경'];

export function sino(numStr) {
  const s = String(numStr).replace(/^0+(?=\d)/, '');
  if (s === '0') return '영';
  if (s.length > 20) return digits(s);
  const groups = [];
  for (let end = s.length; end > 0; end -= 4) groups.push(s.slice(Math.max(0, end - 4), end));
  let out = '';
  for (let g = groups.length - 1; g >= 0; g--) {
    let part = '';
    [...groups[g]].forEach((c, i, a) => {
      const n = Number(c), pos = a.length - 1 - i;
      if (n) part += (n === 1 && pos > 0 ? '' : DIGIT[n]) + SMALL[pos];
    });
    if (!part) continue;
    out += (part === '일' && g === 1 ? '' : part) + BIG[g]; // 만 (일만 X), 일억 (O)
  }
  return out;
}

const digits = (s) => [...s].map((c) => (c === '0' ? '공' : DIGIT[Number(c)])).join('');

const N1 = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
const N10 = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
export function native(n) {
  n = Number(n);
  if (n < 1 || n > 99) return sino(n);
  if (n === 20) return '스무';
  return N10[Math.floor(n / 10)] + N1[n % 10];
}

// 한 개·두 명처럼 고유어로 세는 단위 (긴 것부터)
const COUNTERS = ['가지', '군데', '마리', '사람', '송이', '그루', '켤레', '조각', '숟갈', '바퀴', '시간', '걸음', '배', '개', '명', '분', '살', '잔', '병', '벌', '대', '권', '장', '곳', '번', '줄', '알', '컵', '채', '달'];
const UNITS = [
  ['km/h', '킬로미터'], ['kcal', '킬로칼로리'], ['km', '킬로미터'], ['cm', '센티미터'], ['mm', '밀리미터'], ['kg', '킬로그램'], ['mg', '밀리그램'],
  ['ml', '밀리리터'], ['mL', '밀리리터'], ['GB', '기가바이트'], ['MB', '메가바이트'], ['TB', '테라바이트'], ['℃', '도'], ['°C', '도'], ['°', '도'],
  ['%', '퍼센트'], ['m', '미터'], ['g', '그램'], ['L', '리터'],
];

function decimal(s) {
  const [a, b] = s.split('.');
  return b === undefined ? sino(a) : `${sino(a)} 점 ${[...b].map((c) => DIGIT[Number(c)]).join('')}`;
}

export function normalizeKorean(t) {
  const NUM = '\\d+(?:\\.\\d+)?';
  t = t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');                                    // 1,000 → 1000
  t = t.replace(/(?<!\d)(0\d{1,2})-(\d{3,4})-(\d{4})(?!\d)/g, (_, a, b, c) => `${digits(a)}, ${digits(b)}, ${digits(c)}`); // 전화번호
  t = t.replace(/(?<!\d)(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)\.?/g, '$1년 $2월 $3일');  // 2026-12-24
  t = t.replace(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g, (_, h, m) => `${h}시${m === '00' ? '' : ` ${Number(m)}분`}`);         // 7:30
  t = t.replace(/₩\s*(\d+)/g, '$1원').replace(new RegExp(`\\$\\s*(${NUM})`, 'g'), '$1달러');
  t = t.replace(/(?<=\d)\s*[~∼〜]\s*(?=\d)/g, '에서 ');                              // 3~5
  t = t.replace(/(?<![\d.])(\d{1,2})월/g, (_, m) => ({ 6: '유월', 10: '시월' }[Number(m)] || `${sino(m)}월`));
  t = t.replace(/(\d{1,2})시(?!간|리즈|즌|급|대)(\s*)(?:(\d{1,2})분)?/g, (_, h, sp, m) => `${Number(h) > 12 || Number(h) === 0 ? sino(h) : native(h)}시${sp}${m ? `${sino(m)}분` : ''}`);
  t = t.replace(/(?<!\d)1\s?번째/g, '첫 번째').replace(/(\d+)\s*대\s*(?=\d)/g, (_, n) => `${sino(n)} 대 `); // 1번째, 2대1
  t = t.replace(/(?<![\p{L}\p{N}])-(?=\d)/gu, '마이너스 ');
  t = t.replace(/(\d+)\s*분(?=\s*(?:이내|동안|만에|만|정도|뒤|후|전|간|이면|짜리|마다|안에|씩|쯤|\d+\s*초))/g, (_, n) => `${sino(n)}분`); // 시간의 '분'은 한자어
  t = t.replace(/(\d+)\s*번(?=\s*(?:째|만|이나|씩|더|넘게|정도))/g, (_, n) => `${n === '1' ? '한' : native(n)} 번`);
  for (const [u, name] of UNITS) {
    t = t.replace(new RegExp(`(${NUM})\\s*${u.replace(/[°/]/g, '\\$&')}(?![A-Za-z/])`, 'g'), (_, n) => `${u === 'km/h' ? '시속 ' : ''}${decimal(n)} ${name}`);
  }
  // 고유어 단위: "3개" → "세 개". '분'(30분), '번'(3번 출구), '대'(20대)는 헷갈려서 작은 수에서만/제외
  t = t.replace(new RegExp(`(?<![\\d.])(\\d{1,2})(\\s?)(${COUNTERS.join('|')})(?!월|러|송|경)`, 'g'), (m, n, sp, c, at, all) => {
    const next = all[at + m.length] || '';
    if (c === '개' && /[국년]/.test(next)) return `${sino(n)}${sp}${c}`;             // 5개국, 3개년
    if (c === '분' || c === '번') return `${sino(n)}${sp}${c}`;
    if (c === '대' && Number(n) % 10 === 0) return `${sino(n)}${sp}${c}`;           // 20대
    if (c === '배' && Number(n) >= 20) return `${sino(n)}${sp}${c}`;
    if (c === '장' && /[은에 ]/.test(next) && /제\s?$/.test(all.slice(0, at))) return `${sino(n)}${sp}${c}`; // 제3장
    return `${native(n)} ${c}`;
  });
  t = t.replace(new RegExp(NUM, 'g'), (n) => (/^0\d/.test(n) && !n.includes('.') ? digits(n) : decimal(n)));
  return t.replace(/&/g, ' 앤 ').replace(/\+/g, ' 플러스 ').replace(/=/g, ' 는 ');
}

// ---- 모델에 넣기 전 정리 ----
const REPLACE = { '–': '-', '‑': '-', '—': ', ', _: ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '…': '...', '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ', '·': ', ', '*': ' ', '~': ' ', '「': '"', '」': '"', '『': '"', '』': '"' };

export function prepare(text, lang) {
  let t = text.replace(/https?:\/\/\S+/g, ' ').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, (c) => (/\d/.test(c) ? c : ' '));
  if (lang === 'ko') t = normalizeKorean(t);
  t = t.replace(/./gsu, (c) => REPLACE[c] ?? c).replace(/[♥☆★♡©®™\\<>{}^]/g, ' ');
  t = t.replace(/ㅋ{2,}|ㅎ{2,}|ㅠ+|ㅜ+/g, ' ');
  t = t.replace(/\(\s*\)/g, ' ').normalize('NFKD').replace(/\s+/g, ' ').replace(/ ([,.!?;:])/g, '$1').replace(/([,!?])\1+/g, '$1').trim();
  if (t && !/[.!?;:,'")}。」』】〉》›»]$/.test(t)) t += '.';
  return t;
}
