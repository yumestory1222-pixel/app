// 제품 2D·3D 데이터를 찾는 곳들.
// 모두 회원가입·키 없이 브라우저에서 바로 부를 수 있는 공개 API(CORS 허용)만 씁니다.
// 결과 항목 형식:
// { id, kind: '3d' | '2d' | 'vector', title, thumb, page, download?, format, license, author, source, viewer? }

const TIMEOUT = 15000;

async function getJSON(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (res.status === 429) throw new Error('요청이 많아 잠시 제한됐어요. 1~2분 뒤 다시 찾아 주세요');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('응답 시간 초과');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const stripTags = (s = '') => String(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export const hasHangul = (s) => /[\uac00-\ud7a3\u3131-\u318e]/.test(s);

/**
 * 한국어 제품명을 영어로 바꿉니다. (위키백과 한국어 → 영어 문서 제목 연결 이용, 번역 모델 없이 가벼움)
 * 못 찾으면 null.
 */
export async function toEnglish(q) {
  const url = 'https://ko.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', origin: '*',
    generator: 'search', gsrsearch: q, gsrlimit: '1',
    prop: 'langlinks', lllang: 'en',
  });
  const data = await getJSON(url);
  const page = Object.values(data?.query?.pages || {})[0];
  const en = page?.langlinks?.[0]?.['*'];
  return en ? en.replace(/\s*\(.*?\)\s*$/, '') : null;
}

// ---------- 3D ----------

async function sketchfab(q, { downloadable }) {
  const params = { type: 'models', q, count: '24' };
  if (downloadable) params.downloadable = 'true';
  const data = await getJSON('https://api.sketchfab.com/v3/search?' + new URLSearchParams(params));
  return (data.results || []).map((r) => {
    const imgs = (r.thumbnails?.images || []).slice().sort((a, b) => a.width - b.width);
    const thumb = (imgs.find((i) => i.width >= 360) || imgs[imgs.length - 1])?.url;
    return {
      id: 'sf:' + r.uid,
      kind: '3d',
      source: 'Sketchfab',
      title: r.name,
      thumb,
      page: r.viewerUrl,
      format: r.isDownloadable ? '3D · 다운로드 가능(로그인)' : '3D · 보기 전용',
      downloadable: !!r.isDownloadable,
      license: r.license?.label || (r.isDownloadable ? '' : '보기 전용'),
      author: r.user?.displayName || r.user?.username || '',
      stats: [r.faceCount && `${fmtNum(r.faceCount)}면`, r.likeCount && `♥ ${fmtNum(r.likeCount)}`].filter(Boolean).join(' · '),
      viewer: { type: 'iframe', url: `${r.embedUrl}?autostart=1&ui_infos=0&ui_watermark_link=0` },
    };
  });
}

let polyCache = null;
async function polyhaven(q) {
  polyCache ??= getJSON('https://api.polyhaven.com/assets?t=models').catch((e) => { polyCache = null; throw e; });
  const all = await polyCache;
  const words = q.toLowerCase().split(/[\s,/_-]+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const scored = Object.entries(all).map(([id, a]) => {
    const hay = [a.name, id, ...(a.tags || []), ...(a.categories || [])].join(' ').toLowerCase();
    const score = words.reduce((s, w) => s + (hay.includes(w) ? (a.name.toLowerCase().includes(w) ? 2 : 1) : 0), 0);
    return { id, a, score };
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, 12);
  return scored.map(({ id, a }) => ({
    id: 'ph:' + id,
    kind: '3d',
    source: 'Poly Haven',
    title: a.name,
    thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=360&height=360`,
    page: `https://polyhaven.com/a/${id}`,
    format: 'glTF · FBX · Blend',
    downloadable: true,
    license: 'CC0',
    author: Object.keys(a.authors || {}).join(', '),
    viewer: { type: 'polyhaven', id },
  }));
}

/** Poly Haven 모델의 glTF(1k) 주소 */
export async function polyhavenGltf(id) {
  const files = await getJSON(`https://api.polyhaven.com/files/${id}`);
  const g = files?.gltf?.['1k']?.gltf || Object.values(files?.gltf || {})[0]?.gltf;
  if (!g?.url) throw new Error('glTF 파일이 없어요');
  return g.url;
}

// ---------- Wikimedia Commons (2D 사진 · SVG 도면 · STL 3D) ----------

async function commons(q, filter, kind, limit = 24) {
  const url = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', origin: '*',
    generator: 'search', gsrsearch: `${q} ${filter}`, gsrnamespace: '6', gsrlimit: String(limit),
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '400',
  });
  const data = await getJSON(url);
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages.map((p) => {
    const ii = p.imageinfo?.[0];
    if (!ii) return null;
    const md = ii.extmetadata || {};
    const ext = (ii.url.split('.').pop() || '').toLowerCase();
    return {
      id: 'wc:' + p.pageid,
      kind,
      source: 'Wikimedia Commons',
      title: p.title.replace(/^File:/, '').replace(/\.[^.]+$/, '').replace(/_/g, ' '),
      thumb: ii.thumburl || ii.url,
      page: ii.descriptionurl,
      download: ii.url,
      format: ext.toUpperCase() + (ii.width ? ` · ${ii.width}×${ii.height}` : ''),
      downloadable: true,
      license: stripTags(md.LicenseShortName?.value) || '',
      author: stripTags(md.Artist?.value).slice(0, 60),
      viewer: ext === 'stl' ? { type: 'file', url: ii.url, format: 'stl' } : { type: 'image', url: ii.url, fallback: ii.thumburl },
    };
  }).filter(Boolean);
}

// ---------- 2D ----------

async function openverse(q) {
  const data = await getJSON('https://api.openverse.org/v1/images/?' + new URLSearchParams({ q, page_size: '20' }));
  return (data.results || []).map((r) => {
    const ext = (r.filetype || r.url?.split('?')[0].split('.').pop() || '').toLowerCase();
    const lic = r.license === 'cc0' ? 'CC0' : r.license === 'pdm' ? 'Public Domain' : `CC ${String(r.license || '').toUpperCase()} ${r.license_version || ''}`.trim();
    return {
      id: 'ov:' + r.id,
      kind: ext === 'svg' ? 'vector' : '2d',
      source: 'Openverse' + (r.source ? ` · ${r.source}` : ''),
      title: r.title || '(제목 없음)',
      thumb: r.thumbnail || r.url,
      page: r.foreign_landing_url || r.url,
      download: r.url,
      format: (ext ? ext.toUpperCase() : '이미지') + (r.width ? ` · ${r.width}×${r.height}` : ''),
      downloadable: true,
      license: lic,
      author: r.creator || '',
      viewer: { type: 'image', url: r.url, fallback: r.thumbnail },
    };
  });
}

async function iconify(q) {
  const data = await getJSON('https://api.iconify.design/search?' + new URLSearchParams({ query: q, limit: '48' }));
  const cols = data.collections || {};
  return (data.icons || []).map((full) => {
    const [prefix, name] = full.split(':');
    const svg = `https://api.iconify.design/${prefix}/${name}.svg`;
    const col = cols[prefix] || {};
    return {
      id: 'ic:' + full,
      kind: 'vector',
      source: 'Iconify' + (col.name ? ` · ${col.name}` : ''),
      title: name.replace(/-/g, ' '),
      thumb: svg + '?height=96',
      page: `https://icon-sets.iconify.design/${prefix}/${name}/`,
      download: svg + '?download=1',
      format: 'SVG 아이콘',
      downloadable: true,
      license: col.license?.title || col.license?.spdx || '',
      author: col.author?.name || '',
      icon: true,
      viewer: { type: 'image', url: svg + '?height=512' },
    };
  });
}

/** 바로 검색하는 소스 목록 (대시보드의 "출처 상태"에 이 순서로 표시) */
export const SOURCES = [
  { id: 'sketchfab', name: 'Sketchfab', kind: '3D', run: (q, o) => sketchfab(q, o) },
  { id: 'polyhaven', name: 'Poly Haven', kind: '3D', run: (q) => polyhaven(q) },
  { id: 'commons3d', name: 'Commons STL', kind: '3D', run: (q) => commons(q, 'filemime:application/sla', '3d', 12) },
  { id: 'commons2d', name: 'Commons 사진', kind: '2D', run: (q) => commons(q, 'filetype:bitmap', '2d') },
  { id: 'commonsSvg', name: 'Commons 도면·SVG', kind: '벡터', run: (q) => commons(q, 'filetype:drawing', 'vector', 16) },
  { id: 'openverse', name: 'Openverse', kind: '2D', run: (q) => openverse(q) },
  { id: 'iconify', name: 'Iconify', kind: '벡터', run: (q) => iconify(q) },
];

// ---------- API가 없는 곳: 검색 링크 ----------
const e = encodeURIComponent;
const g = (s) => `https://www.google.com/search?q=${e(s)}`;

/** en: 영어 검색어, ko: 원래(한국어) 검색어 */
export function externalLinks(en, ko) {
  const q = en || ko;
  return [
    { group: '3D 모델', items: [
      { name: 'Sketchfab', desc: '3D 모델 최대 커뮤니티', url: `https://sketchfab.com/search?q=${e(q)}&type=models` },
      { name: 'GrabCAD', desc: '공학용 CAD (STEP·SLDPRT)', url: `https://grabcad.com/library?query=${e(q)}` },
      { name: 'TraceParts', desc: '제조사 공식 부품 CAD', url: `https://www.traceparts.com/en/search?Keywords=${e(q)}` },
      { name: '3D Warehouse', desc: 'SketchUp 모델 (가구·건축)', url: `https://3dwarehouse.sketchup.com/search/?q=${e(q)}` },
      { name: 'Thingiverse', desc: '3D 프린팅 STL', url: `https://www.thingiverse.com/search?q=${e(q)}` },
      { name: 'Printables', desc: '3D 프린팅 STL·3MF', url: `https://www.printables.com/search/models?q=${e(q)}` },
      { name: 'Cults3D', desc: '3D 프린팅 모델', url: `https://cults3d.com/en/search?q=${e(q)}` },
      { name: 'CGTrader', desc: '고품질 3D (유료·무료)', url: `https://www.cgtrader.com/3d-models?keywords=${e(q)}` },
      { name: 'TurboSquid', desc: '고품질 3D (주로 유료)', url: `https://www.turbosquid.com/Search/3D-Models/${e(q)}` },
      { name: 'Free3D', desc: '무료 3D 모델', url: `https://free3d.com/3d-models/${e(q.toLowerCase().replace(/\s+/g, '-'))}` },
      { name: 'Google 3D 파일', desc: 'STL·STEP·GLB·OBJ 파일 직접 검색', url: g(`${q} (filetype:stl OR filetype:step OR filetype:stp OR filetype:glb OR filetype:obj)`) },
    ] },
    { group: '도면·치수 (2D)', items: [
      { name: 'Dimensions.com', desc: '제품 치수 도면', url: `https://www.dimensions.com/search?query=${e(q)}` },
      { name: 'Google Patents', desc: '특허 도면 (제품 형상)', url: `https://patents.google.com/?q=${e(q)}` },
      { name: 'Google DXF·DWG', desc: 'CAD 2D 도면 파일', url: g(`${q} (filetype:dxf OR filetype:dwg)`) },
      { name: 'Google PDF 도면', desc: '제품 사양서·도면 PDF', url: g(`${q} (dimensions OR drawing OR datasheet) filetype:pdf`) },
      ...(ko && hasHangul(ko) ? [{ name: 'Google 한국어 도면', desc: '도면·사양서 PDF', url: g(`${ko} (도면 OR 치수 OR 사양) filetype:pdf`) }] : []),
    ] },
    { group: '2D 이미지·벡터', items: [
      { name: 'Google 이미지', desc: '제품 사진', url: `https://www.google.com/search?tbm=isch&q=${e(q)}` },
      { name: '네이버 이미지', desc: '국내 제품 사진', url: `https://search.naver.com/search.naver?where=image&query=${e(ko || q)}` },
      { name: '네이버 쇼핑', desc: '판매 페이지 · 상세 이미지', url: `https://search.shopping.naver.com/search/all?query=${e(ko || q)}` },
      { name: 'Google PNG 투명배경', desc: '배경 없는 제품 이미지', url: `https://www.google.com/search?tbm=isch&tbs=ic:trans&q=${e(q)}` },
      { name: 'Unsplash', desc: '무료 고화질 사진', url: `https://unsplash.com/s/photos/${e(q)}` },
      { name: 'Pixabay', desc: '무료 사진·일러스트', url: `https://pixabay.com/images/search/${e(q)}/` },
      { name: 'Freepik', desc: '벡터·PSD 목업', url: `https://www.freepik.com/search?query=${e(q)}` },
      { name: 'SVG Repo', desc: '무료 SVG', url: `https://www.svgrepo.com/vectors/${e(q)}/` },
      { name: 'Flaticon', desc: '아이콘', url: `https://www.flaticon.com/search?word=${e(q)}` },
      { name: 'Noun Project', desc: '아이콘', url: `https://thenounproject.com/search/icons/?q=${e(q)}` },
    ] },
  ];
}

function fmtNum(n) {
  return n >= 10000 ? (n / 1000).toFixed(0) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
}
