// three.js 3D 미리보기 (마우스/손가락으로 돌려 보기)
import * as T from './vendor/three-bundle.min.js';

export function createViewer(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new T.Scene();
  scene.background = new T.Color(0x16161a);
  const camera = new T.PerspectiveCamera(35, 1, 0.1, 100000);
  scene.add(new T.HemisphereLight(0xffffff, 0x334455, 1.6));
  const sun = new T.DirectionalLight(0xffffff, 1.6);
  scene.add(sun);
  const controls = new T.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  const root = new T.Group();
  scene.add(root);
  let grid = null;

  const mat = new T.MeshStandardMaterial({ color: 0x9fb3c8, metalness: 0.35, roughness: 0.45, side: T.DoubleSide });
  const edgeMat = new T.LineBasicMaterial({ color: 0x111111 });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  (function loop() {
    controls.update();
    sun.position.copy(camera.position).add(new T.Vector3(1, 2, 1).multiplyScalar(camera.position.length() * 0.3));
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  })();

  function clear() {
    for (const c of [...root.children]) { root.remove(c); c.traverse(o => { o.geometry?.dispose(); }); }
    if (grid) { scene.remove(grid); grid.geometry.dispose(); grid = null; }
  }

  function shapeFromLoop(L, ShapeCls) {
    const s = new ShapeCls();
    if (L.type === 'circle') s.absarc(L.c[0], L.c[1], L.r, 0, Math.PI * 2, false);
    else { s.moveTo(...L.pts[0]); for (const p of L.pts.slice(1)) s.lineTo(...p); s.closePath(); }
    return s;
  }

  function show(res, opts) {
    clear();
    let geo;
    const g = new T.Group();
    if (res.outer) {
      const shape = shapeFromLoop(res.outer, T.Shape);
      for (const h of res.holes) shape.holes.push(shapeFromLoop(h, T.Path));
      geo = new T.ExtrudeGeometry(shape, { depth: opts.thickness, bevelEnabled: false, curveSegments: 72 });
      const m = new T.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;           // CAD Z-위 → 화면 Y-위
      g.add(m);
      const e = new T.LineSegments(new T.EdgesGeometry(geo, 25), edgeMat); e.rotation.x = -Math.PI / 2; g.add(e);
    } else {
      const pts = res.profile.map(([r, u]) => new T.Vector2(r, u));
      pts.push(pts[0].clone());
      geo = new T.LatheGeometry(pts, 96);
      g.add(new T.Mesh(geo, mat));
      g.add(new T.LineSegments(new T.EdgesGeometry(geo, 25), edgeMat));
    }
    root.add(g);
    const box = new T.Box3().setFromObject(g);
    const size = box.getSize(new T.Vector3()), center = box.getCenter(new T.Vector3());
    const R = Math.max(size.x, size.y, size.z) || 1;
    grid = new T.GridHelper(R * 2, 20, 0x444444, 0x2a2a2a);
    grid.position.set(center.x, box.min.y, center.z);
    scene.add(grid);
    if (!opts.keepCamera) {
      controls.target.copy(center);
      camera.position.copy(center).add(new T.Vector3(1, 0.8, 1.2).normalize().multiplyScalar(R * 2.2));
      camera.near = R / 100; camera.far = R * 100; camera.updateProjectionMatrix();
    }
    resize();
  }

  return { show, clear, resize };
}
