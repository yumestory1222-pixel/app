// 이미지 한 장 → 2D 윤곽(mm) → B-rep. 화면(DOM)과 무관해서 테스트하기 쉽게 분리.
import { toGray, otsu, dilate, erode, lineDrawingToSolid, traceLoops, pickPart, simplifyClosed, fitCircle, snapAxis, cleanPoly, clipAbove } from './trace.js';
import { buildExtrude, buildRevolve, cleanProfile } from './model.js';

export const DEFAULTS = {
  kind: 'auto',        // 'auto' 자동 | 'line' 선 도면 | 'fill' 채워진 모양·사진
  invert: false,       // 물체가 배경보다 밝음
  threshold: null,     // null = 자동(Otsu)
  crop: null,          // {x0,y0,x1,y1} (작업 이미지 화소)
  clean: 2,            // 잔선 제거 반경(화소)
  simplify: 1.5,       // 단순화 허용 오차(화소)
  circles: true,       // 원 구멍 인식
  snap: true,          // 수평/수직 정리
  mode: 'extrude',     // 'extrude' 돌출 | 'revolve' 회전
  refAxis: 'w',        // 돌출: 기준 치수 'w' 가로 | 'h' 세로
  refLen: 100,         // 기준 치수(mm) — 회전에서는 축 방향 전체 길이
  thickness: 10,       // 돌출 두께(mm)
  axisDir: 'h',        // 회전축 'h' 가로 | 'v' 세로
  boreD: 0,            // 회전: 가운데 구멍 지름(mm)
  round: 0,            // 치수 반올림 단위(mm), 0 = 안 함
};

export function makeMask(img, o) {
  const W = img.width, H = img.height;
  const g = toGray(img);
  const th = o.threshold ?? otsu(g);
  let dark = new Uint8Array(W * H);
  for (let i = 0; i < g.length; i++) dark[i] = o.invert ? (g[i] > th ? 1 : 0) : (g[i] <= th ? 1 : 0);
  if (o.crop) {
    const { x0, y0, x1, y1 } = o.crop;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < x0 || x >= x1 || y < y0 || y >= y1) dark[y * W + x] = 0;
  }
  let kind = o.kind;
  if (kind === 'auto') {
    // 어두운 화소가 적으면 선 도면, 많으면 채워진 모양(사진·실루엣)
    let n = 0, tot = 0;
    const { x0 = 0, y0 = 0, x1 = W, y1 = H } = o.crop || {};
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { tot++; n += dark[y * W + x]; }
    kind = n / Math.max(1, tot) > 0.12 ? 'fill' : 'line';
  }
  let solid;
  if (kind === 'line') {
    // 끊긴 선을 1화소 이어 붙이고 선 사이 영역 판정
    const line = dilate(dark, W, H, 1);
    solid = lineDrawingToSolid(line, W, H);
  } else solid = dark;
  const r = Math.round(o.clean);
  if (r > 0) {
    solid = erode(dilate(solid, W, H, r), W, H, r);   // 닫기: 가는 틈 메움
    solid = dilate(erode(solid, W, H, r), W, H, r);   // 열기: 가는 선·잡티 제거
  }
  let lineWidth = 0;
  if (kind === 'line') {
    // 선 두께 추정(면적 ÷ 둘레의 절반) → 바깥선·구멍선 모두 선 가운데로 맞추기
    lineWidth = strokeWidth(dilate(dark, W, H, 1), W, H);
    const hw = Math.floor(lineWidth / 2);
    if (hw > 0) solid = erode(solid, W, H, hw);
  }
  return { solid, threshold: th, W, H, lineWidth, kind };
}

function strokeWidth(m, W, H) {
  let area = 0, per = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!m[y * W + x]) continue;
    area++;
    if (x === 0 || !m[y * W + x - 1]) per++;
    if (x === W - 1 || !m[y * W + x + 1]) per++;
    if (y === 0 || !m[(y - 1) * W + x]) per++;
    if (y === H - 1 || !m[(y + 1) * W + x]) per++;
  }
  return per ? (2 * area) / per : 0;
}

export function analyze(img, opts) {
  const o = { ...DEFAULTS, ...opts };
  const { solid, threshold, W, H, lineWidth, kind } = makeMask(img, o);
  const loops = traceLoops(solid, W, H);
  const part = pickPart(loops);
  if (!part) throw new Error('모양을 찾지 못했습니다. 임계값·반전·이미지 종류를 바꿔 보세요.');

  // 화소 단위 윤곽 정리
  const pxLoop = (L, isOuter) => {
    if (o.circles && o.mode === 'extrude') {
      const c = fitCircle(L);
      if (c) return { type: 'circle', c: c.c, r: c.r };
    }
    let pts = simplifyClosed(L, o.simplify);
    if (o.snap) pts = snapAxis(pts);
    pts = cleanPoly(pts, 0.5);
    if (pts.length < 3) return null;
    return { type: 'poly', pts };
  };
  const outerPx = pxLoop(part.outer, true);
  if (!outerPx) throw new Error('윤곽이 너무 단순합니다');
  const holesPx = o.mode === 'extrude' ? part.holes.map(h => pxLoop(h, false)).filter(Boolean) : [];

  // 외곽 범위(화소)
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  if (outerPx.type === 'circle') { bx0 = outerPx.c[0] - outerPx.r; bx1 = outerPx.c[0] + outerPx.r; by0 = outerPx.c[1] - outerPx.r; by1 = outerPx.c[1] + outerPx.r; }
  else for (const [x, y] of outerPx.pts) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  // 선 두께 보정의 남은 소수 부분(δ): 원은 반지름으로, 전체 크기는 범위로 보정
  const dl = lineWidth ? lineWidth / 2 - Math.floor(lineWidth / 2) : 0;
  if (dl) {
    if (outerPx.type === 'circle') outerPx.r -= dl;
    for (const h of holesPx) if (h.type === 'circle') h.r += dl;
    bx0 += dl; by0 += dl; bx1 -= dl; by1 -= dl;
  }
  const wPx = bx1 - bx0, hPx = by1 - by0;

  const result = { W, H, threshold, lineWidth, kind, solid, outerPx, holesPx, bbox: [bx0, by0, bx1, by1], warnings: [] };

  if (o.mode === 'extrude') {
    const s = o.refLen / (o.refAxis === 'w' ? wPx : hPx);
    // 화면 좌표(y 아래) → mm(y 위), 방향 뒤집힘 보정
    const toMM = L => L.type === 'circle'
      ? { type: 'circle', c: [(L.c[0] - bx0) * s, (by1 - L.c[1]) * s], r: L.r * s }
      : { type: 'poly', pts: L.pts.map(([x, y]) => [(x - bx0) * s, (by1 - y) * s]).reverse() };
    let outer = toMM(outerPx), holes = holesPx.map(toMM);
    if (o.round > 0) {
      const q = v => Math.round(v / o.round) * o.round;
      const rl = L => L.type === 'circle' ? { ...L, c: L.c.map(q), r: Math.max(o.round, q(L.r)) } : { ...L, pts: cleanPoly(L.pts.map(p => p.map(q)), 1e-9) };
      outer = rl(outer); holes = holes.map(rl).filter(L => L.type === 'circle' || L.pts.length >= 3);
    }
    result.scale = s;
    result.size = [wPx * s, hPx * s, o.thickness];
    result.outer = outer; result.holes = holes;
    result.brep = buildExtrude(outer, holes, o.thickness);
    if (part.holes.length > holesPx.length) result.warnings.push('너무 작은 구멍 일부는 뺐습니다');
    return result;
  }

  // 회전
  if (outerPx.type !== 'poly') throw new Error('회전 모드에는 옆에서 본 모양이 필요합니다');
  const axisLenPx = o.axisDir === 'h' ? wPx : hPx;
  const s = o.refLen / axisLenPx;
  const mm = outerPx.pts.map(([x, y]) => [(x - bx0) * s, (by1 - y) * s]).reverse();
  const Wmm = wPx * s, Hmm = hPx * s;
  // (u = 축 방향, r = 축에서 거리) — 축은 외곽 범위의 가운데
  const ur = o.axisDir === 'h'
    ? mm.map(([x, y]) => [x, y - Hmm / 2])
    : mm.map(([x, y]) => [y, x - Wmm / 2]);
  const boreR = Math.max(0, o.boreD / 2);
  let half = clipAbove(ur, boreR);              // 축 위쪽 절반
  if (half.length < 3) throw new Error('축 위쪽에 모양이 없습니다');
  let prof = half.map(([u, r]) => [Math.abs(r - boreR) < 1e-9 ? boreR : r, u]);
  if (o.snap) prof = snapAxis(prof);
  if (o.round > 0) prof = prof.map(p => p.map(v => Math.round(v / o.round) * o.round));
  prof = cleanPoly(prof, s * 0.5);
  prof = cleanProfile(prof);
  const maxR = Math.max(...prof.map(p => p[0]));
  if (boreR >= maxR) throw new Error('구멍 지름이 바깥 지름보다 큽니다');
  result.scale = s;
  result.profile = prof;
  result.axis = o.axisDir === 'h' ? { y: (by0 + by1) / 2 } : { x: (bx0 + bx1) / 2 };
  result.size = [maxR * 2, maxR * 2, o.refLen];
  result.brep = buildRevolve(prof);
  if (part.holes.length) result.warnings.push('회전 모드에서는 안쪽 구멍을 쓰지 않습니다 (가운데 구멍은 "구멍 지름"으로 지정)');
  return result;
}
