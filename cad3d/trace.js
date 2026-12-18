// 이미지 → 이진 마스크 → 윤곽(바깥선 + 구멍) → 단순화 / 원 인식 / 수평·수직 정리
import { signedArea, dedupe, removeCollinear } from './model.js';

export function toGray(img) {
  const { data, width, height } = img;
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const a = data[i + 3] / 255;
    // 투명 배경은 흰색으로
    g[j] = Math.round((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a));
  }
  return g;
}

export function otsu(g) {
  const hist = new Float64Array(256);
  for (const v of g) hist[v]++;
  const total = g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; th = t; }
  }
  return th;
}

// 정사각형 구조요소 팽창/침식 (가로·세로 분리, 누적합). 이미지 밖은 무시
function morph(m, W, H, r, dil) {
  if (r <= 0) return m;
  const pass = (src, len, count, idx) => {
    const dst = new Uint8Array(W * H), pre = new Int32Array(len + 1);
    for (let k = 0; k < count; k++) {
      for (let i = 0; i < len; i++) pre[i + 1] = pre[i] + src[idx(k, i)];
      for (let i = 0; i < len; i++) {
        const a = Math.max(0, i - r), b = Math.min(len, i + r + 1), c = pre[b] - pre[a];
        dst[idx(k, i)] = dil ? (c > 0 ? 1 : 0) : (c === b - a ? 1 : 0);
      }
    }
    return dst;
  };
  const t = pass(m, W, H, (y, x) => y * W + x);
  return pass(t, H, W, (x, y) => y * W + x);
}
export const dilate = (m, W, H, r) => morph(m, W, H, r, true);
export const erode = (m, W, H, r) => morph(m, W, H, r, false);

// 선 도면: 선으로 둘러싸인 영역을 안/밖으로 구분 (테두리에서 선을 몇 번 넘었는지)
// 바깥(0) | 외곽선(1) | 재료(2) | 구멍선(3) | 구멍 안(4) | ...  → 선까지 포함해 재료로 보고, 나중에 선 두께 절반만큼 깎음
export function lineDrawingToSolid(line, W, H) {
  const dist = new Int32Array(W * H).fill(-1);
  let cur = [], extra = [];
  const seed = i => (line[i] ? extra : cur).push(i);
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  let d = 0;
  if (!cur.length) { cur = extra; extra = []; d = 1; }
  const stack = [];
  while (cur.length) {
    const nextSet = [];
    for (const s of cur) {
      if (dist[s] !== -1) continue;
      dist[s] = d; stack.push(s);
      const c = line[s];
      while (stack.length) {
        const p = stack.pop();
        const x = p % W, y = (p / W) | 0;
        if (x > 0) visit(p - 1); if (x < W - 1) visit(p + 1); if (y > 0) visit(p - W); if (y < H - 1) visit(p + W);
      }
      function visit(q) {
        if (dist[q] !== -1) return;
        if (line[q] === c) { dist[q] = d; stack.push(q); } else nextSet.push(q);
      }
    }
    cur = nextSet.concat(extra); extra = []; d++;
  }
  const solid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { const m = dist[i] % 4; solid[i] = dist[i] >= 0 && m !== 0 ? 1 : 0; }
  return solid;
}

// 마스크 경계를 따라 닫힌 윤곽들을 만든다 (화면 좌표, y 아래로). 바깥선은 면적 +, 구멍은 -
export function traceLoops(m, W, H) {
  const W1 = W + 1;
  const outs = new Map(); // vertex key → [edge idx]
  const ex0 = [], ey0 = [], ex1 = [], ey1 = [];
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H) ? m[y * W + x] : 0;
  const addEdge = (x0, y0, x1, y1) => {
    const k = y0 * W1 + x0;
    const id = ex0.length;
    ex0.push(x0); ey0.push(y0); ex1.push(x1); ey1.push(y1);
    const a = outs.get(k); if (a) a.push(id); else outs.set(k, [id]);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!m[y * W + x]) continue;
    if (!at(x, y - 1)) addEdge(x, y, x + 1, y);
    if (!at(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) addEdge(x, y + 1, x, y);
  }
  const used = new Uint8Array(ex0.length);
  const loops = [];
  for (let s = 0; s < ex0.length; s++) {
    if (used[s]) continue;
    const pts = [];
    let e = s;
    while (true) {
      used[e] = 1;
      pts.push([ex0[e], ey0[e]]);
      const dx = ex1[e] - ex0[e], dy = ey1[e] - ey0[e];
      const cand = outs.get(ey1[e] * W1 + ex1[e]).filter(i => !used[i]);
      if (!cand.length) break;
      let pick = cand[0];
      if (cand.length > 1) {
        // 오른쪽으로 꺾는 쪽을 우선 (대각선으로 닿은 영역을 분리)
        const rx = -dy, ry = dx;
        pick = cand.find(i => ex1[i] - ex0[i] === rx && ey1[i] - ey0[i] === ry) ?? cand[0];
      }
      e = pick;
    }
    if (pts.length >= 4) loops.push(removeCollinear(pts, 0.01));
  }
  return loops;
}

export function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

// 가장 큰 바깥선 + 그 안의 구멍
export function pickPart(loops, minHoleFrac = 0.0005) {
  let outer = null, oa = 0;
  for (const L of loops) { const a = signedArea(L); if (a > oa) { oa = a; outer = L; } }
  if (!outer) return null;
  const holes = [];
  for (const L of loops) {
    const a = signedArea(L);
    if (a >= 0 || -a < Math.max(9, oa * minHoleFrac)) continue;
    // 구멍 경계의 한 점(화소 모서리)에서 살짝 안쪽 점으로 판정
    const p = [L[0][0] + 0.5, L[0][1] + 0.5];
    if (pointInPoly(p, outer) || pointInPoly(L[0], outer)) holes.push(L);
  }
  return { outer, holes };
}

// 닫힌 다각형 더글라스-포이커
export function simplifyClosed(pts, eps) {
  if (pts.length < 4) return pts.slice();
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > fd) { fd = d; far = i; }
  }
  const a = dp(pts.slice(0, far + 1), eps);
  const b = dp(pts.slice(far).concat([pts[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}
function dp(pts, eps) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop();
    const [x0, y0] = pts[i], [x1, y1] = pts[j];
    const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    let md = -1, mi = -1;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((x1 - x0) * (y0 - pts[k][1]) - (x0 - pts[k][0]) * (y1 - y0)) / L;
      if (d > md) { md = d; mi = k; }
    }
    if (md > eps) { keep[mi] = 1; st.push([i, mi], [mi, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

// 원 맞춤 (Kasa). 대부분의 점이 원 위에 있으면 {c, r} 반환 (중심선 자국 같은 작은 튀어나옴은 무시)
function kasa(P) {
  let sx = 0, sy = 0; for (const [x, y] of P) { sx += x; sy += y; }
  const mx = sx / P.length, my = sy / P.length;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of P) {
    const u = x - mx, v = y - my;
    suu += u * u; svv += v * v; suv += u * v;
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const bu = (suuu + suvv) / 2, bv = (svvv + svuu) / 2;
  const uc = (bu * svv - bv * suv) / det, vc = (suu * bv - suv * bu) / det;
  return { c: [uc + mx, vc + my], r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / P.length) };
}
export function fitCircle(pts, tolPx = 1.5) {
  if (pts.length < 8) return null;
  // 계단 모서리 대신 변의 중점 사용, 변 길이로 가중(촘촘히 나눔)
  const P = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
    for (let k = 0; k < n; k++) P.push([p[0] + (q[0] - p[0]) * (k + 0.5) / n, p[1] + (q[1] - p[1]) * (k + 0.5) / n]);
  }
  let fit = kasa(P);
  if (!fit || !(fit.r > 3)) return null;
  const tol = () => Math.max(tolPx, fit.r * 0.035);
  for (let it = 0; it < 2; it++) {
    const inl = P.filter(([x, y]) => Math.abs(Math.hypot(x - fit.c[0], y - fit.c[1]) - fit.r) <= tol() * 1.5);
    if (inl.length < P.length * 0.6) return null;
    const f2 = kasa(inl); if (!f2) return null;
    fit = f2;
  }
  const inl = P.filter(([x, y]) => Math.abs(Math.hypot(x - fit.c[0], y - fit.c[1]) - fit.r) <= tol());
  // 원 둘레 대부분이 원 위에 있고, 모든 방향을 덮어야 함(반원·장공 제외)
  if (inl.length < P.length * 0.85) return null;
  const bins = new Uint8Array(24);
  for (const [x, y] of inl) bins[Math.floor(((Math.atan2(y - fit.c[1], x - fit.c[0]) + Math.PI) / (2 * Math.PI)) * 24) % 24] = 1;
  if (bins.reduce((a, b) => a + b, 0) < 22) return null;
  // 원 둘레보다 윤곽이 훨씬 길면(톱니·홈) 원이 아님
  const per = P.length, circ = 2 * Math.PI * fit.r;
  if (per > circ * 1.35) return null;
  return fit;
}

// 거의 수평/수직인 변을 정확히 맞춤
export function snapAxis(pts, deg = 3) {
  const t = Math.tan(deg * Math.PI / 180);
  const n = pts.length;
  const out = pts.map(p => p.slice());
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (Math.abs(dy) <= Math.abs(dx) * t) { const y = (a[1] + b[1]) / 2; a[1] = b[1] = y; }
    else if (Math.abs(dx) <= Math.abs(dy) * t) { const x = (a[0] + b[0]) / 2; a[0] = b[0] = x; }
  }
  return out;
}

export function cleanPoly(pts, tol) {
  return removeCollinear(dedupe(pts, tol), tol * 0.01);
}

// Sutherland–Hodgman: y ≥ y0 인 부분만 남김
export function clipAbove(pts, y0) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ina = a[1] >= y0, inb = b[1] >= y0;
    if (ina) out.push(a);
    if (ina !== inb) {
      const t = (y0 - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, y0]);
    }
  }
  return out;
}
