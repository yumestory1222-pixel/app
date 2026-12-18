// B-rep → STEP AP214 (ISO 10303-21) 텍스트
// 대부분의 CAD(솔리드웍스, 인벤터, NX, 카티아, 퓨전360, FreeCAD 등)에서 솔리드로 열립니다.

function real(v) {
  if (Math.abs(v) < 1e-12) v = 0;
  let s = (+v.toPrecision(12)).toString().toUpperCase();
  if (s.includes('E')) { const [m, e] = s.split('E'); s = (m.includes('.') ? m : m + '.') + 'E' + e; }
  else if (!s.includes('.')) s += '.';
  return s;
}
const str = s => "'" + String(s).replace(/'/g, "''").replace(/[^\x20-\x7e]/g, '_') + "'";

export function brepToStep(B, name = 'part') {
  const lines = [];
  let id = 0;
  const add = s => { id++; lines.push(`#${id}=${s};`); return id; };
  const pt = p => add(`CARTESIAN_POINT('',(${p.map(real).join(',')}))`);
  const dir = d => add(`DIRECTION('',(${d.map(real).join(',')}))`);
  const ax3 = (o, z, x) => add(`AXIS2_PLACEMENT_3D('',#${pt(o)},#${dir(z)},#${dir(x)})`);

  // 단위·정밀도
  const mm = add('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )');
  const rad = add('( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )');
  const sr = add('( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )');
  const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#${mm},'distance_accuracy_value','confusion accuracy')`);
  const ctx = add(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${mm},#${rad},#${sr})) REPRESENTATION_CONTEXT('Context3D','3D') )`);

  // 꼭짓점
  const vid = new Map();
  for (const v of B.vertices) vid.set(v, add(`VERTEX_POINT('',#${pt(v.p)})`));

  // 모서리
  const eid = new Map();
  for (const e of B.edges) {
    let curve;
    if (e.curve.type === 'line') {
      const a = e.v1.p, b = e.v2.p;
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const len = Math.hypot(...d);
      const vec = add(`VECTOR('',#${dir(d.map(x => x / len))},${real(len)})`);
      curve = add(`LINE('',#${pt(a)},#${vec})`);
    } else {
      const c = e.curve;
      curve = add(`CIRCLE('',#${ax3(c.center, c.axis, c.ref)},${real(c.r)})`);
    }
    eid.set(e, add(`EDGE_CURVE('',#${vid.get(e.v1)},#${vid.get(e.v2)},#${curve},.T.)`));
  }

  // 면
  const faceIds = [];
  for (const f of B.faces) {
    const s = f.surface;
    let surf;
    if (s.type === 'plane') surf = add(`PLANE('',#${ax3(s.origin, s.normal, s.ref)})`);
    else if (s.type === 'cylinder') surf = add(`CYLINDRICAL_SURFACE('',#${ax3(s.origin, s.axis, s.ref)},${real(s.r)})`);
    else surf = add(`CONICAL_SURFACE('',#${ax3(s.origin, s.axis, s.ref)},${real(s.r)},${real(s.angle)})`);
    const bounds = f.loops.map(L => {
      const oes = L.edges.map(([e, fwd]) => '#' + add(`ORIENTED_EDGE('',*,*,#${eid.get(e)},${fwd ? '.T.' : '.F.'})`));
      const loop = add(`EDGE_LOOP('',(${oes.join(',')}))`);
      return '#' + add(`${L.outer ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',#${loop},.T.)`);
    });
    faceIds.push('#' + add(`ADVANCED_FACE('',(${bounds.join(',')}),#${surf},${f.sense ? '.T.' : '.F.'})`));
  }
  const shell = add(`CLOSED_SHELL('',(${faceIds.join(',')}))`);
  const solid = add(`MANIFOLD_SOLID_BREP(${str(name)},#${shell})`);
  const origin = ax3([0, 0, 0], [0, 0, 1], [1, 0, 0]);
  const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION(${str(name)},(#${solid},#${origin}),#${ctx})`);

  // 제품 정보
  const appCtx = add(`APPLICATION_CONTEXT('core data for automotive mechanical design processes')`);
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
  const pCtx = add(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
  const prod = add(`PRODUCT(${str(name)},${str(name)},'',(#${pCtx}))`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${prod}))`);
  const pdf = add(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
  const pdCtx = add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
  const pd = add(`PRODUCT_DEFINITION('design','',#${pdf},#${pdCtx})`);
  const pds = add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${rep})`);

  const now = new Date().toISOString().slice(0, 19);
  return [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('2D to 3D model'),'2;1');",
    `FILE_NAME(${str(name + '.stp')},'${now}',(''),(''),'cad3d','cad3d','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
}
