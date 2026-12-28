// 스티커 글꼴. 공공누리(KOGL)로 공개된 지자체·공공기관 글꼴이고, 파일은 눈누(noonnu) 웹 폰트를 jsDelivr에서 받음
// [id, 이름, 저작권자, 크기 보정(%): 글꼴마다 다른 글자 크기를 비슷하게, 파일]
// 순서는 fonts.png(이름 미리보기 그림)의 줄 순서와 같아야 함
const CDN = 'https://cdn.jsdelivr.net/';
export const FONTS = [
  ['library', '국립중앙도서관체', '국립중앙도서관', 86, 'npm/@noonnu/dosuguan@0.1.0/fonts/dosuguan-normal.woff'],
  ['gimhae-b', '김해가야체 B', '김해시', 80, 'gh/projectnoonnu/noonfonts_2202-2@1.0/GimhaeGayaB.woff'],
  ['gimhae-r', '김해가야체 R', '김해시', 80, 'npm/@noonnu/gimhae-gaya-r@0.1.0/fonts/gimhaegayar-normal.woff'],
  ['makgeolli', '막걸리체', '포천시', 107, 'npm/@noonnu/makgeolli@0.1.0/fonts/makgeolli-normal.woff'],
  ['suncheon-b', '순천체 B', '순천시', 85, 'gh/projectnoonnu/noonfonts_2202-2@1.0/SuncheonB.woff'],
  ['suncheon-r', '순천체 R', '순천시', 85, 'npm/@noonnu/suncheon-r@0.1.0/fonts/suncheonr-normal.woff'],
  ['katuri', '안동엄마까투리체', '안동시', 93, 'npm/@noonnu/katuri@0.1.0/fonts/katuri-normal.woff'],
  ['wolyeonggyo', '안동월영교체', '안동시', 87, 'npm/@noonnu/wolyeonggyo@0.1.0/fonts/wolyeonggyo-normal.woff'],
  ['yangpyeong', '양평군체', '양평군', 80, 'npm/@noonnu/3-yang-pyeong-b@0.1.0/fonts/3yangpyeongb-normal.woff'],
  ['oseong-r', '오성과한음체 R', '포천시', 87, 'npm/@noonnu/o-seongand-han-eum@0.1.0/fonts/oseongandhaneum-normal.woff'],
  ['wandosea-b', '완도청정바다체 B', '완도군', 82, 'npm/@noonnu/wandocleansea-b@0.1.0/fonts/wandocleanseab-normal.woff'],
  ['wandosea-r', '완도청정바다체 R', '완도군', 82, 'gh/projectnoonnu/noonfonts_20-10@1.0/WandocleanseaR.woff'],
  ['wandohope-b', '완도희망체 B', '완도군', 93, 'gh/projectnoonnu/noonfonts_20-10@1.0/WandohopeB.woff'],
  ['wandohope-r', '완도희망체 R', '완도군', 93, 'npm/@noonnu/wandohope-r@0.1.0/fonts/wandohoper-normal.woff'],
  ['donggang', '정선동강체', '정선군', 87, 'npm/@noonnu/js-dongkang-regular@0.1.0/fonts/jsdongkang-regular-normal.woff'],
  ['arirang-root', '정선아리랑 뿌리체', '정선군', 104, 'npm/@noonnu/js-arirang-ppuri-regular@0.1.0/fonts/jsarirangppuri-regular-normal.woff'],
  ['arirang-soul', '정선아리랑 혼체', '정선군', 99, 'npm/@noonnu/js-arirang-hon-regular@0.1.0/fonts/jsariranghon-regular-normal.woff'],
  ['arirang', '정선아리랑체', '정선군', 101, 'npm/@noonnu/js-arirang-regular@0.1.0/fonts/jsarirang-regular-normal.woff'],
  ['jeonnam-r', '푸른전남체 R', '전라남도', 86, 'npm/@noonnu/puren-jeonnam@0.1.0/fonts/purenjeonnam-normal.woff'],
  ['hanullim', '한울림체', '한국수력원자력', 87, 'npm/@noonnu/khnphu@0.1.0/fonts/khnphu-normal.woff'],
  ['goheung-b', '행복고흥체 B', '고흥군', 137, 'gh/projectnoonnu/noonfonts_twelve@1.0/행복고흥B.woff'],
  ['goheung-l', '행복고흥체 L', '고흥군', 148, 'npm/@noonnu/haengbokgoheung-l@0.1.0/fonts/l-normal.woff'],
  ['goheung-m', '행복고흥체 M', '고흥군', 144, 'gh/projectnoonnu/noonfonts_twelve@1.0/행복고흥M.woff'],
  ['mapo-goldenpier', 'Mapo금빛나루', '마포구', 80, 'npm/@noonnu/mapo-golden-pier@0.1.0/fonts/mapogoldenpier-normal.woff'],
  ['mapo-flower', 'Mapo꽃섬', '마포구', 85, 'npm/@noonnu/mapo-flower-island@0.1.0/fonts/mapoflowerisland-normal.woff'],
  ['mapo-dppa', 'Mapo당인리발전소', '마포구', 89, 'npm/@noonnu/mapo-dppa@0.1.0/fonts/mapodppa-normal.woff'],
  ['mapo-dacapo', 'Mapo디카포', '마포구', 80, 'npm/@noonnu/mapo-dacapo@0.1.0/fonts/mapodacapo-normal.woff'],
  ['mapo-naru', 'Mapo마포나루', '마포구', 80, 'npm/@noonnu/mapo-maponaru@0.1.0/fonts/mapomaponaru-normal.woff'],
  ['mapo-backpack', 'Mapo배낭여행', '마포구', 95, 'npm/@noonnu/mapo-backpacking@0.1.0/fonts/mapobackpacking-normal.woff'],
  ['mapo-agape', 'Mapo애민', '마포구', 83, 'npm/@noonnu/mapo-agape@0.1.0/fonts/mapoagape-normal.woff'],
  ['mapo-peace', 'Mapo한아름', '마포구', 87, 'npm/@noonnu/mapo-peacefull@0.1.0/fonts/mapopeacefull-normal.woff'],
  ['classic-b', '국립박물관문화재단 클래식체 B', '국립박물관문화재단', 81, 'npm/@noonnu/gukripbakmulgwanmunhwajaedankeulraesik-b@0.1.0/fonts/b-normal.woff'],
  ['classic-l', '국립박물관문화재단 클래식체 L', '국립박물관문화재단', 88, 'gh/projectnoonnu/noonfonts_twelve@1.0/국립박물관문화재단클래식L.woff'],
  ['classic-m', '국립박물관문화재단 클래식체 M', '국립박물관문화재단', 85, 'gh/projectnoonnu/noonfonts_twelve@1.0/국립박물관문화재단클래식M.woff'],
  ['mapo-hongdae', 'Mapo홍대프리덤', '마포구', 84, 'npm/@noonnu/mapo-hongdae-freedom@0.1.0/fonts/mapohongdaefreedom-normal.woff'],
].map(([id, name, by, size, file], i) => ({ id, name, by, size, url: encodeURI(CDN + file), i }));
const GAEGU = { id: 'gaegu', name: '손글씨 (Gaegu)', google: 'Gaegu' };   // index.html에서 Google Fonts로 같이 받음
export const fontOf = (id) => [GAEGU, ...FONTS].find((f) => f.id === id) || null;     // null = 기본(Noto Sans KR)

/** 글꼴을 내려받아 화면에 적용. 못 받으면 false이고 화면은 그대로 */
let wanted = '';
const failed = {};                               // 브라우저가 실패한 주소를 기억해 다시 받지 않으므로, 다시 시도할 때는 주소 끝을 바꿈
export async function applyFont(id) {
  const f = fontOf(id), root = document.documentElement.style;
  wanted = id;
  const use = (family) => {
    if (family) { root.setProperty('--font', family); root.setProperty('--fk', 1); }
    else { root.removeProperty('--font'); root.removeProperty('--fk'); }
    return true;
  };
  if (!f || f.google) return use(f?.google);
  const family = `todo-${f.id}`;
  if (!document.getElementById(family)) {
    const css = document.createElement('style');
    css.id = family;                              // weight 범위를 넓게 잡아 가짜 굵게가 덧씌워지지 않게
    css.textContent = `@font-face { font-family: "${family}"; src: url("${f.url}${failed[id] ? `?retry=${failed[id]}` : ''}") format("woff"); font-weight: 100 900; font-display: swap; size-adjust: ${f.size}%; }`;
    document.head.append(css);
  }
  try {
    if (!(await document.fonts.load(`20px "${family}"`, '한글')).length) throw new Error('no font');
  } catch {
    document.getElementById(family)?.remove();
    failed[id] = (failed[id] || 0) + 1;
    return false;
  }
  if (wanted === id) use(`"${family}"`);   // 받는 동안 다른 글꼴을 골랐으면 그쪽이 이김
  return true;
}
