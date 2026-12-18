// 제품 링크(쇼핑몰·제조사·3D 사이트 주소)에서 제품 이름 알아내기.
// - 주소 자체에서: 3D/이미지 파일 주소, Sketchfab 모델 주소, 주소 속 제품 이름(slug)
// - 페이지 정보(제목·대표 이미지): 브라우저는 다른 사이트 페이지를 직접 읽을 수 없어서
//   공개 미리보기 서비스 Microlink(api.microlink.io, 키 없이 하루 50회)에 링크 주소만 보내 받아 옵니다.
import { MODEL_EXT } from './identify.js';

const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'svg'];

/** 입력이 링크처럼 보이면 URL 객체, 아니면 null */
export function asUrl(text) {
  const s = String(text || '').trim();
  if (/\s/.test(s) || !/^(https?:\/\/|www\.)|^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S/i.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    return /\./.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

const fileExt = (u) => (decodeURIComponent(u.pathname).split('/').pop().match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

/**
 * 링크 종류 나누기
 * { kind: 'model', ext } | { kind: 'image' } | { kind: 'sketchfab', uid, name } | { kind: 'page' }
 */
export function classifyLink(u) {
  const ext = fileExt(u);
  if (MODEL_EXT.includes(ext)) return { kind: 'model', ext };
  if (IMAGE_EXT.includes(ext)) return { kind: 'image', ext };
  const sf = u.hostname.endsWith('sketchfab.com') && u.pathname.match(/\/(?:3d-models|models)\/(?:([^/]*?)-)?([0-9a-f]{32})/i);
  if (sf) return { kind: 'sketchfab', uid: sf[2], name: sf[1] ? sf[1].replace(/-/g, ' ') : '' };
  return { kind: 'page' };
}

const SKIP_SEG = /^(dp|gp|p|pd|product|products|item|items|goods|detail|details|vp|catalog|shop|ko|kr|en|us|ko-kr|en-us|ko_kr|en_us|www|html?|index|view|i|m|s|ref.*|smartstore|brand|search|category|categories|3d-models|models|thing|model)$/i;

/** 주소 경로 속 제품 이름 뽑기. 예) ikea.com/kr/ko/p/poang-armchair-birch-s19240800/ → "poang armchair birch" */
export function nameFromUrl(u) {
  // 주소에 상품 이름이 없는 곳 (스토어 이름이나 번호뿐)
  if (/(^|\.)(smartstore|brand|shopping)\.naver\.com$|(^|\.)coupang\.com$|(^|\.)11st\.co\.kr$|(^|\.)gmarket\.co\.kr$|(^|\.)auction\.co\.kr$/.test(u.hostname)) return null;
  const segs = decodeURIComponent(u.pathname).split('/').filter(Boolean).map((s) => s.replace(/\.[a-z0-9]{2,5}$/i, ''));
  const words = (seg) => seg.split(/[-_+]+|%20|\s+/)
    .filter((w) => w && !/^\d{5,}$/.test(w) && !/^[a-z]?\d{5,}[a-z]?$/i.test(w) && !/^[0-9a-f]{12,}$/i.test(w) && !/^B0[0-9A-Z]{8}$/.test(w));
  const cands = segs.filter((s) => !SKIP_SEG.test(s) && /[a-z\uac00-\ud7a3]/i.test(s))
    .map((s) => words(s))
    .filter((w) => w.length >= 2 || (w.length === 1 && w[0].length >= 4 && /[a-z\uac00-\ud7a3]/i.test(w[0])));
  if (!cands.length) {
    // 쿼리 속 이름 (예: ?productName=..., ?q=...)
    for (const [k, v] of u.searchParams) if (/name|title|query|keyword|^q$/i.test(k) && v.trim()) return v.trim();
    return null;
  }
  // 긴 것을, 길이가 비슷하면 주소 뒤쪽(보통 상품)을 고르기
  const best = cands.map((w, i) => ({ w, score: w.join(' ').length + i * 4 })).sort((a, b) => b.score - a.score)[0].w;
  return best.slice(0, 10).join(' ');
}

/** 링크 페이지의 제목·설명·대표 이미지 (Microlink). 실패하면 null */
export async function fetchMeta(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch('https://api.microlink.io/?' + new URLSearchParams({ url }), { signal: ctrl.signal });
    const d = await res.json();
    if (d.status !== 'success' || !d.data) return null;
    const { title, description, image, logo, publisher } = d.data;
    return { title: title || '', description: description || '', image: image?.url || logo?.url || '', publisher: publisher || '' };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** 쇼핑몰 제목에서 사이트 이름·광고 문구 떼기 */
export function cleanTitle(title, publisher = '') {
  let s = String(title || '');
  s = s.replace(/^\s*Amazon\.[a-z.]+\s*:\s*/i, '')
    .replace(/\s*[|:·\-–—]\s*(쿠팡|coupang|네이버.*|naver.*|11번가|g마켓|gmarket|옥션|auction|ssg.*|롯데ON|위메프|티몬|무신사|오늘의집|amazon.*|ebay|aliexpress.*|alibaba.*|ikea.*|이케아.*|walmart.*|best buy.*|target|교보문고|yes24|알라딘|다나와|에누리)\s*!?$/i, '');
  if (publisher) s = s.replace(new RegExp(`\\s*[|:·\\-–—]\\s*${publisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  s = s.replace(/\[[^\]]*\]|【[^】]*】|\((?:무료배송|당일발송|정품|공식|국내정품|best|new|sale|특가|최저가)[^)]*\)/gi, ' ')
    .replace(/(무료배송|당일발송|정품|국내정품|공식판매처|최저가|특가|할인|사은품)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return s;
}

/** 긴 상품명 → 검색하기 좋은 짧은 이름 (앞쪽 핵심 단어 몇 개, 쉼표·옵션 앞까지) */
export function shortTitle(s) {
  const head = s.split(/\s*[,/|]\s*|\s+-\s+|\s+\(/)[0];
  const words = head.split(' ').filter(Boolean);
  return words.slice(0, words.length > 5 ? 4 : 5).join(' ');
}

/** 봇 차단·오류 페이지 등 쓸모없는 제목인지 */
export function isJunkTitle(title, hostname = '') {
  const t = String(title || '').trim();
  if (t.length < 3) return true;
  const host = hostname.replace(/^www\./, '').split('.')[0];
  if (host && t.toLowerCase().replace(/[^a-z0-9가-힣]/g, '') === host.toLowerCase()) return true;
  return /^(products?|items?|shop|store|home|홈|search|검색|login|log in|sign in|로그인|error|오류|404|403|not found|page not found|페이지를 찾을 수 없|access denied|접근.*거부|just a moment|attention required|are you a robot|robot check|captcha|보안 문자|잠시만 기다려|untitled|쿠팡!?|네이버 쇼핑|amazon\.com)\b/i.test(t);
}

/** 모델 번호처럼 보이는 것 (예: MTJV3KH/A, WH-1000XM5, SM-S928N) */
export function modelCodes(s) {
  const out = String(s || '').match(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{3,}[A-Z0-9](?:\/[A-Z])?\b/g) || [];
  return [...new Set(out)].filter((c) => !/^\d+[A-Z]{1,2}$/.test(c)).slice(0, 3); // "256GB", "4K" 같은 건 빼기
}
