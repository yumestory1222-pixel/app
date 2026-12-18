// 2D 윤곽 → 3D 솔리드 경계 표현(B-rep) 만들기
// 포맷과 무관한 구조로 만들고, step.js / iges.js 가 각각 파일로 씁니다.
//
// 단위: mm. 3D 좌표는 Z가 위쪽.
// loop  = { type: 'poly', pts: [[x,y], ...] }  또는  { type: 'circle', c: [x,y], r }
// 돌출  = buildExtrude(outer, holes, height)
// 회전  = buildRevolve(profile)   profile: [[r,u], ...]  (r = 반지름, u = 축 방향 위치, Z축 둘레로 회전)

const EPS = 1e-9;

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

class Brep {
  constructor() { this.vertices = []; this.edges = []; this.faces = []; }
  vertex(p) { const v = { id: this.vertices.length, p }; this.vertices.push(v); return v; }
  line(v1, v2) { const e = { id: this.edges.length, v1, v2, curve: { type: 'line' } }; this.edges.push(e); return e; }
  circle(v, center, r, axis = [0, 0, 1], ref = [1, 0, 0]) {
    const e = { id: this.edges.length, v1: v, v2: v, curve: { type: 'circle', center, axis, ref, r } };
    this.edges.push(e); return e;
  }
  face(f) { this.faces.push(f); return f; }
}

function norm(v) { const l = Math.hypot(...v); return v.map(x => x / l); }

// ── 돌출 ────────────────────────────────────────────────
export function buildExtrude(outer, holes, h) {
  if (!(h > 0)) throw new Error('두께는 0보다 커야 합니다');
  const B = new Brep();
  const bottomLoops = [], topLoops = [];
  const loops = [{ L: outer, isOuter: true }, ...holes.map(L => ({ L, isOuter: false }))];

  for (const { L, isOuter } of loops) {
    if (L.type === 'circle') {
      const [cx, cy] = L.c, r = L.r;
      const vb = B.vertex([cx + r, cy, 0]), vt = B.vertex([cx + r, cy, h]);
      const cb = B.circle(vb, [cx, cy, 0], r), ct = B.circle(vt, [cx, cy, h], r);
      const es = B.line(vb, vt);
      B.face({
        surface: { type: 'cylinder', origin: [cx, cy, 0], axis: [0, 0, 1], ref: [1, 0, 0], r },
        sense: isOuter,
        natural: true,
        sweep: { center: [cx, cy], p0: isOuter ? [r, 0] : [r, h], p1: isOuter ? [r, h] : [r, 0] },
        loops: [{ outer: true, edges: isOuter
          ? [[cb, true], [es, true], [ct, false], [es, false]]
          : [[cb, false], [es, true], [ct, true], [es, false]] }],
      });
      bottomLoops.push({ outer: isOuter, edges: [[cb, !isOuter]] });
      topLoops.push({ outer: isOuter, edges: [[ct, isOuter]] });
      continue;
    }
    let pts = L.pts.slice();
    const a = signedArea(pts);
    if ((isOuter && a < 0) || (!isOuter && a > 0)) pts.reverse();
    const n = pts.length;
    if (n < 3) throw new Error('윤곽 점이 너무 적습니다');
    const vb = pts.map(p => B.vertex([p[0], p[1], 0]));
    const vt = pts.map(p => B.vertex([p[0], p[1], h]));
    const eb = [], et = [], ev = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      eb.push(B.line(vb[i], vb[j]));
      et.push(B.line(vt[i], vt[j]));
      ev.push(B.line(vb[i], vt[i]));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = pts[j][0] - pts[i][0], dy = pts[j][1] - pts[i][1];
      const len = Math.hypot(dx, dy);
      B.face({
        surface: { type: 'plane', origin: [pts[i][0], pts[i][1], 0], normal: [dy / len, -dx / len, 0], ref: [dx / len, dy / len, 0] },
        sense: true,
        loops: [{ outer: true, edges: [[eb[i], true], [ev[j], true], [et[i], false], [ev[i], false]] }],
      });
    }
    const bl = [];
    for (let i = n - 1; i >= 0; i--) bl.push([eb[i], false]);
    bottomLoops.push({ outer: isOuter, edges: bl });
    topLoops.push({ outer: isOuter, edges: et.map(e => [e, true]) });
  }
  B.face({ surface: { type: 'plane', origin: [0, 0, 0], normal: [0, 0, -1], ref: [1, 0, 0] }, sense: true, loops: bottomLoops });
  B.face({ surface: { type: 'plane', origin: [0, 0, h], normal: [0, 0, 1], ref: [1, 0, 0] }, sense: true, loops: topLoops });
  return B;
}

// ── 회전 ────────────────────────────────────────────────
// profile: 반평면(r ≥ 0) 위의 닫힌 다각형. 방향은 자동으로 맞춥니다.
export function buildRevolve(profileIn) {
  let pts = cleanProfile(profileIn);
  const B = new Brep();
  const n = pts.length;
  const V = [], C = [];
  for (let i = 0; i < n; i++) {
    const [r, u] = pts[i];
    if (r > EPS) {
      V[i] = B.vertex([r, 0, u]);
      C[i] = B.circle(V[i], [0, 0, u], r);
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [r0, u0] = pts[i], [r1, u1] = pts[j];
    if (r0 <= EPS && r1 <= EPS) continue; // 축 위의 선분 → 면 없음
    const dr = r1 - r0, du = u1 - u0;
    if (Math.abs(du) <= EPS) {
      // 축에 수직인 평면(원판/링)
      const nz = dr > 0 ? -1 : 1;
      const loops = [];
      const big = r0 > r1 ? i : j, small = r0 > r1 ? j : i;
      if (pts[big][0] > EPS) loops.push({ outer: true, edges: [[C[big], big === i]] });
      if (pts[small][0] > EPS) loops.push({ outer: false, edges: [[C[small], small === i]] });
      B.face({ surface: { type: 'plane', origin: [0, 0, u0], normal: [0, 0, nz], ref: [1, 0, 0] }, sense: true, loops });
      continue;
    }
    const L = B.line(V[i], V[j]);
    let surface;
    if (Math.abs(dr) <= EPS) {
      surface = { type: 'cylinder', origin: [0, 0, 0], axis: [0, 0, 1], ref: [1, 0, 0], r: r0 };
    } else {
      const k = dr / du;
      surface = { type: 'cone', origin: [0, 0, u0], axis: [0, 0, k > 0 ? 1 : -1], ref: [1, 0, 0], r: r0, angle: Math.atan(Math.abs(k)) };
    }
    B.face({
      surface, sense: du > 0, natural: true,
      sweep: { center: [0, 0], p0: [r0, u0], p1: [r1, u1] },
      loops: [{ outer: true, edges: [[C[i], true], [L, true], [C[j], false], [L, false]] }],
    });
  }
  return B;
}

// 회전 단면 정리: 축 위 점 정리, 뾰족한 끝(원뿔 꼭짓점)은 아주 작은 평면으로 바꿈, 방향 맞춤
export function cleanProfile(profileIn) {
  let pts = profileIn.map(p => [Math.max(0, p[0]), p[1]]);
  const maxR = Math.max(...pts.map(p => p[0]));
  if (!(maxR > 0)) throw new Error('회전 단면의 반지름이 0입니다');
  const tol = maxR * 1e-6;
  pts = pts.map(p => [p[0] < tol ? 0 : p[0], p[1]]);
  pts = dedupe(pts, tol);
  // 방향: (r 오른쪽, u 위쪽) 평면에서 반시계
  if (signedArea(pts) < 0) pts.reverse();
  // 꼭짓점 처리
  const eps = maxR * 0.005;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const A = pts[i];
    if (A[0] > 0) { out.push(A); continue; }
    const P = pts[(i - 1 + n) % n], N = pts[(i + 1) % n];
    const slanted = Q => Q[0] > 0 && Math.abs(Q[1] - A[1]) > tol;
    const sp = slanted(P), sn = slanted(N);
    if (sp) {
      const pa = [eps, A[1] + (P[1] - A[1]) * (eps / P[0])];
      out.push(pa, [0, pa[1]]);
    }
    if (!sp && !sn) out.push(A);
    if (sn) {
      const na = [eps, A[1] + (N[1] - A[1]) * (eps / N[0])];
      out.push([0, na[1]], na);
    }
  }
  pts = removeCollinear(dedupe(out, tol), tol);
  if (pts.length < 3) throw new Error('회전 단면이 올바르지 않습니다');
  return pts;
}

export function dedupe(pts, tol) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > tol) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= tol) out.pop();
  return out;
}

export function removeCollinear(pts, tol = 1e-9) {
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(cross) / len <= tol && dot >= 0) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

export { norm };
