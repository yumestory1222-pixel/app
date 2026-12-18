// B-rep → IGES 5.3 (트림 곡면 144 + NURBS 128/126)
// 면 하나하나를 NURBS 곡면으로 내보냅니다. 받는 CAD에서 "솔리드로 꿰매기(Knit/Sew)"를 켜면 솔리드가 됩니다.

const S2 = Math.SQRT1_2;
// 단위원 9점 유리 2차 NURBS (반시계, 시작 = ref 방향)
const CIRC = [[1, 0, 1], [1, 1, S2], [0, 1, 1], [-1, 1, S2], [-1, 0, 1], [-1, -1, S2], [0, -1, 1], [1, -1, S2], [1, 0, 1]];
const CIRC_KNOTS = [0, 0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1, 1, 1];

const sub = (a, b) => a.map((x, i) => x - b[i]);
const add3 = (a, b) => a.map((x, i) => x + b[i]);
const mul = (a, s) => a.map(x => x * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function real(v) {
  if (Math.abs(v) < 1e-12) v = 0;
  let s = (+v.toPrecision(12)).toString().toUpperCase();
  if (s.includes('E')) { const [m, e] = s.split('E'); s = (m.includes('.') ? m : m + '.') + 'E' + e; }
  else if (!s.includes('.')) s += '.';
  return s;
}
const holl = s => `${s.length}H${s}`;

export function brepToIges(B, name = 'part') {
  const ents = []; // { type, form, params: [..], status }
  const addE = (type, params, form = 0, status = '00000000') => { ents.push({ type, params, form, status }); return ents.length; };
  // DE 포인터 = 2*index-1
  const de = i => 2 * i - 1;

  const nurbsCurve = (pts, w, knots, deg, closed, planarN) => {
    const K = pts.length - 1;
    const poly = w.every(x => Math.abs(x - w[0]) < 1e-12) ? 1 : 0;
    return addE(126, [K, deg, planarN ? 1 : 0, closed ? 1 : 0, poly, 0,
      ...knots.map(real), ...w.map(real), ...pts.flatMap(p => p.map(real)),
      real(knots[0]), real(knots[knots.length - 1]),
      ...(planarN || [0, 0, 0]).map(real)], 0, '00010000');
  };
  const lineCurve = (a, b) => addE(110, [...a, ...b].map(real), 0, '00010000');
  const circleCurve = (center, axis, ref, r) => {
    // 시작점 = center + ref*r, axis 기준 반시계
    const yv = cross(axis, ref);
    const pts = CIRC.map(([x, y]) => add3(center, add3(mul(ref, x * r), mul(yv, y * r))));
    return nurbsCurve(pts, CIRC.map(c => c[2]), CIRC_KNOTS, 2, true, axis);
  };
  const edgeCurve = (e, fwd) => {
    if (e.curve.type === 'line') return fwd ? lineCurve(e.v1.p, e.v2.p) : lineCurve(e.v2.p, e.v1.p);
    const c = e.curve;
    return circleCurve(c.center, fwd ? c.axis : mul(c.axis, -1), c.ref, c.r);
  };

  const surface128 = (ctrl, w, uK, vK, du, dv, closedU) => {
    // ctrl[v][u]
    const K1 = ctrl[0].length - 1, K2 = ctrl.length - 1;
    const poly = w.flat().every(x => Math.abs(x - 1) < 1e-12) ? 1 : 0;
    const P = [K1, K2, du, dv, closedU ? 1 : 0, 0, poly, 0, 0, ...uK.map(real), ...vK.map(real)];
    for (let j = 0; j <= K2; j++) for (let i = 0; i <= K1; i++) P.push(real(w[j][i]));
    for (let j = 0; j <= K2; j++) for (let i = 0; i <= K1; i++) P.push(...ctrl[j][i].map(real));
    P.push(real(uK[0]), real(uK[uK.length - 1]), real(vK[0]), real(vK[vK.length - 1]));
    return addE(128, P, 0, '00010000');
  };

  const faceIds = [];
  for (const f of B.faces) {
    const s = f.surface;
    if (f.natural) {
      // 회전 곡면(원통/원뿔): 원 × 직선, 매개변수 영역 전체가 면
      const { center, p0, p1 } = f.sweep;
      const ctrl = [p0, p1].map(([r, z]) => CIRC.map(([x, y]) => [center[0] + x * r, center[1] + y * r, z]));
      const w = [0, 1].map(() => CIRC.map(c => c[2]));
      const srf = surface128(ctrl, w, CIRC_KNOTS, [0, 0, 1, 1], 2, 1, true);
      faceIds.push(addE(144, [de(srf), 0, 0, 0]));
      continue;
    }
    // 평면: 바깥 법선 방향으로 사각 패치를 만들고 경계 곡선으로 잘라냄
    const n = f.sense ? s.normal : mul(s.normal, -1);
    let ux = s.ref;
    if (Math.abs(dot(ux, n)) > 1e-6) ux = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    ux = sub(ux, mul(n, dot(ux, n))); ux = mul(ux, 1 / Math.hypot(...ux));
    const vy = cross(n, ux);
    const o = s.origin;
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    const take = p => { const d = sub(p, o); const a = dot(d, ux), b = dot(d, vy); umin = Math.min(umin, a); umax = Math.max(umax, a); vmin = Math.min(vmin, b); vmax = Math.max(vmax, b); };
    for (const L of f.loops) for (const [e] of L.edges) {
      take(e.v1.p); take(e.v2.p);
      if (e.curve.type === 'circle') { const c = e.curve; for (const d of [ux, vy]) { take(add3(c.center, mul(d, c.r))); take(sub(c.center, mul(d, c.r))); } }
    }
    const m = Math.max(umax - umin, vmax - vmin) * 0.02 + 1e-3;
    umin -= m; umax += m; vmin -= m; vmax += m;
    const P = (a, b) => add3(o, add3(mul(ux, a), mul(vy, b)));
    const srf = surface128([[P(umin, vmin), P(umax, vmin)], [P(umin, vmax), P(umax, vmax)]], [[1, 1], [1, 1]], [0, 0, 1, 1], [0, 0, 1, 1], 1, 1, false);
    const bounds = f.loops.map(L => {
      const cs = L.edges.map(([e, fwd]) => de(edgeCurve(e, fwd)));
      const comp = cs.length === 1 ? cs[0] : de(addE(102, [cs.length, ...cs], 0, '00010000'));
      return { outer: L.outer, id: addE(142, [0, de(srf), 0, comp, 2], 0, '00010000') };
    });
    const outer = bounds.find(b => b.outer);
    const inner = bounds.filter(b => b !== outer);
    faceIds.push(addE(144, [de(srf), 1, inner.length, de(outer.id), ...inner.map(b => de(b.id))]));
  }

  // ── 파일 조립 ──
  const now = new Date();
  const p2 = x => String(x).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}.${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
  let maxC = 1;
  for (const v of B.vertices) for (const x of v.p) maxC = Math.max(maxC, Math.abs(x));
  const safe = name.replace(/[^\x20-\x7e]/g, '_').replace(/[,;]/g, '_') || 'part';
  const global = ['1H,', '1H;', holl(safe), holl(safe + '.igs'), holl('cad3d'), holl('cad3d 1.0'),
    32, 38, 6, 308, 15, holl(safe), '1.0', 2, holl('MM'), 1, '1.0', holl(stamp), '1.0E-6', real(maxC * 2),
    holl('cad3d'), holl('cad3d'), 11, 0, holl(stamp)];

  const rec = (text, sec, n) => text.padEnd(72).slice(0, 72) + sec + String(n).padStart(7);
  const split = (tokens, width) => {
    const out = []; let cur = '';
    tokens.forEach((t, i) => {
      const piece = t + (i === tokens.length - 1 ? ';' : ',');
      if (cur.length + piece.length > width) {
        if (cur) out.push(cur);
        cur = '';
        let p = piece;
        while (p.length > width) { out.push(p.slice(0, width)); p = p.slice(width); }
        cur = p;
      } else cur += piece;
    });
    if (cur) out.push(cur);
    return out;
  };

  const S = [rec('2D drawing/photo to 3D model (cad3d). Trimmed NURBS surfaces.', 'S', 1)];
  const G = split(global.map(String), 72).map((t, i) => rec(t, 'G', i + 1));
  const D = [], P = [];
  let pLine = 1;
  ents.forEach((e, i) => {
    const deSeq = de(i + 1);
    const plines = split([String(e.type), ...e.params.map(String)], 64);
    const f8 = v => String(v).padStart(8);
    D.push(f8(e.type) + f8(pLine) + f8(0) + f8(0) + f8(0) + f8(0) + f8(0) + f8(0) + e.status + 'D' + String(deSeq).padStart(7));
    D.push(f8(e.type) + f8(0) + f8(0) + f8(plines.length) + f8(e.form) + f8('') + f8('') + f8('') + f8(0) + 'D' + String(deSeq + 1).padStart(7));
    for (const t of plines) { P.push(t.padEnd(64) + String(deSeq).padStart(8) + 'P' + String(pLine).padStart(7)); pLine++; }
  });
  const T = 'S' + String(S.length).padStart(7) + 'G' + String(G.length).padStart(7) + 'D' + String(D.length).padStart(7) + 'P' + String(P.length).padStart(7);
  return [...S, ...G, ...D, ...P, T.padEnd(72) + 'T' + String(1).padStart(7), ''].join('\n');
}
