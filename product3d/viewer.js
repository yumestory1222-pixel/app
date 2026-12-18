// 3D 파일 미리보기 (three.js). GLB·glTF·STL·OBJ·PLY를 돌려 보고, 크기(가로×세로×높이)와 면 수를 보여 줍니다.
// three는 index.html의 import map으로 CDN에서 불러옵니다.

let THREE, OrbitControls;
let renderer, scene, camera, controls, current, raf, resizeObs;

async function ensure(canvas) {
  if (!THREE) {
    THREE = await import('three');
    ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
  }
  if (renderer && renderer.domElement === canvas) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16161a);
  camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  canvas.addEventListener('pointerdown', () => { controls.autoRotate = false; }, { once: true });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 2.2));
  const dir = new THREE.DirectionalLight(0xffffff, 2.2);
  dir.position.set(3, 5, 4);
  scene.add(dir);
  const back = new THREE.DirectionalLight(0xffffff, 0.8);
  back.position.set(-4, 2, -3);
  scene.add(back);
  resizeObs = new ResizeObserver(resize);
  resizeObs.observe(canvas.parentElement);
  resize();
  const loop = () => { raf = requestAnimationFrame(loop); if (!renderer.domElement.offsetParent) return; controls.update(); renderer.render(scene, camera); };
  loop();
}

function resize() {
  const el = renderer.domElement.parentElement;
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

async function parse(buf, ext, baseUrl) {
  const mat = () => new THREE.MeshStandardMaterial({ color: 0xc9ccd4, roughness: 0.55, metalness: 0.1, flatShading: false });
  if (ext === 'glb' || ext === 'gltf') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buf, baseUrl || '');
    return gltf.scene;
  }
  if (ext === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    const geo = new STLLoader().parse(buf);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, geo.hasColors ? new THREE.MeshStandardMaterial({ vertexColors: true }) : mat());
    m.rotation.x = -Math.PI / 2; // STL은 보통 Z가 위
    return m;
  }
  if (ext === 'ply') {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    const geo = new PLYLoader().parse(buf);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, geo.hasAttribute('color') ? new THREE.MeshStandardMaterial({ vertexColors: true }) : mat());
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const obj = new OBJLoader().parse(new TextDecoder().decode(buf));
    obj.traverse((o) => { if (o.isMesh) o.material = mat(); });
    return obj;
  }
  throw new Error(`.${ext} 파일은 미리보기를 지원하지 않아요`);
}

function stats(obj) {
  let tris = 0;
  obj.traverse((o) => {
    if (o.isMesh && o.geometry) {
      const g = o.geometry;
      tris += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
    }
  });
  return Math.round(tris);
}

/**
 * 3D 모델을 canvas에 띄웁니다.
 * src: { buffer: ArrayBuffer } 또는 { url }, ext: 'glb' | 'stl' ...
 * 돌려주는 값: { size: [x, y, z], triangles }
 */
export async function show3D(canvas, src, ext) {
  await ensure(canvas);
  let buf = src.buffer;
  let base = '';
  if (!buf) {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`파일을 받지 못했어요 (HTTP ${res.status})`);
    buf = await res.arrayBuffer();
    base = src.url.slice(0, src.url.lastIndexOf('/') + 1);
  }
  const obj = await parse(buf, ext, base);
  if (current) { scene.remove(current); dispose(current); }
  current = new THREE.Group();
  current.add(obj);
  scene.add(current);

  // 가운데로 옮기고 바닥에 놓기
  const box = new THREE.Box3().setFromObject(current);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  obj.position.sub(center).add(new THREE.Vector3(0, size.y / 2, 0));
  const r = Math.max(size.x, size.y, size.z) || 1;
  camera.near = r / 100; camera.far = r * 100; camera.updateProjectionMatrix();
  camera.position.set(r * 1.3, r * 0.9, r * 1.5);
  controls.target.set(0, size.y / 2, 0);
  controls.update();
  return { size: [size.x, size.z, size.y], triangles: stats(obj) };
}

function dispose(o) {
  o.traverse((c) => {
    c.geometry?.dispose?.();
    const m = c.material;
    (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { Object.values(x).forEach((v) => v?.isTexture && v.dispose()); x.dispose(); });
  });
}

export function snapshot() {
  return renderer?.domElement.toDataURL('image/png');
}

export function stop3D() {
  if (current) { scene.remove(current); dispose(current); current = null; }
}
