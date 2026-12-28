// 스티커 색: 파스텔 팔레트 45색. 저장할 때는 'c' + 줄 + 칸 (예: c13 = 첫 줄 세 번째)
const ROWS = [
  ['보라', '#8979ba', '#9b74b3', '#b890cc', '#c5a1d1', '#cdb3d9'],
  ['분홍', '#bf7eb8', '#e085b8', '#ec8ebe', '#e2a5c4', '#dbb4c7'],
  ['살구', '#f497a9', '#f59b9c', '#f8a690', '#f8b28c', '#f2ac86'],
  ['노랑', '#f9bc87', '#fccd7f', '#fbe283', '#fcf69f', '#fff8b2'],
  ['연두', '#9dd87e', '#a6df8e', '#bae1a8', '#c8e7bb', '#ddf7d1'],
  ['초록', '#c7d290', '#b2ca8c', '#93c5a0', '#a1c9a7', '#b5d7be'],
  ['청록', '#82ccb3', '#a2d7c5', '#76caca', '#91dbd4', '#6ec7cf'],
  ['파랑', '#7b89c6', '#72a8dc', '#b0cee8', '#b0cee8', '#c5e3fd'],
  ['빨강', '#e27582', '#e6929a', '#eab6c0', '#f2c9cf', '#ffd7df'],
];
export const PALETTE = new Map(ROWS.flatMap(([name, ...hex], r) => hex.map((h, i) => [`c${r + 1}${i + 1}`, { hex: h, name: `${name} ${i + 1}` }])));
export const DEFAULT_COLOR = 'c51';
export const DEFAULT_QUICK = ['c51', 'c82', 'c63', 'c43', 'c33', 'c22', 'c13'];   // 입력 칸 아래에 처음 보이는 색
const OLD = { lime: 'c61', blue: 'c82', green: 'c63', mauve: 'c92', tan: 'c41', brown: 'c35', lavender: 'c15' };   // 예전 7색
/** 아는 색이면 그대로, 예전 색이면 가까운 색으로, 아니면 null */
export const colorId = (c) => (PALETTE.has(c) ? c : Object.hasOwn(OLD, c) ? OLD[c] : null);
export const hexOf = (c) => PALETTE.get(c).hex;
