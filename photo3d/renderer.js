// 깊이 지도로 사진을 3D 그물(mesh)로 세우고, 가상 카메라를 움직여 그리는 WebGL 렌더러.
// 그리는 순서: ① 사진 그물(깊이 효과: 아웃포커스·안개·빛 스캔) → ② 3D 입자(눈·비·꽃잎·빛망울) → ③ 색감 보정(화면 전체)

const D = 2; // 기본 카메라 거리 (사진 평면 높이 = 2)

export const MOTIONS = [
  { id: 'zoom', name: '줌 인' },
  { id: 'zoomout', name: '줌 아웃' },
  { id: 'boomerang', name: '줌 인·아웃' },
  { id: 'circle', name: '원형' },
  { id: 'swing', name: '좌우' },
  { id: 'vertical', name: '상하' },
  { id: 'truck', name: '옆으로 이동' },
  { id: 'arc', name: '호 그리기' },
  { id: 'spiral', name: '나선' },
  { id: 'dolly', name: '돌리 줌' },
  { id: 'rise', name: '올라가며 줌' },
  { id: 'crane', name: '내려오며 줌' },
  { id: 'roll', name: '회전 줌' },
  { id: 'handheld', name: '핸드헬드' },
];

// 효과는 묶음(group)마다 하나씩 고를 수 있고, 다른 묶음끼리는 함께 쓸 수 있어요.
export const EFFECTS = [
  { id: 'dof', name: '아웃포커스', group: 'lens' },
  { id: 'rack', name: '초점 이동', group: 'lens' },
  { id: 'dream', name: '몽환 빛번짐', group: 'lens' },
  { id: 'fog', name: '안개', group: 'air' },
  { id: 'scan', name: '빛 스캔', group: 'air' },
  { id: 'snow', name: '눈', group: 'particle' },
  { id: 'rain', name: '비', group: 'particle' },
  { id: 'petal', name: '꽃잎', group: 'particle' },
  { id: 'bokeh', name: '빛망울', group: 'particle' },
  { id: 'firefly', name: '반딧불', group: 'particle' },
];

export const GRADES = [
  { id: 'none', name: '원본' },
  { id: 'cinema', name: '시네마', sat: 0.9, contrast: 1.12, shadow: [-0.03, 0.03, 0.07], highlight: [0.07, 0.02, -0.05], vignette: 0.4, bars: true },
  { id: 'film', name: '필름', sat: 0.85, contrast: 0.95, fade: 0.06, highlight: [0.05, 0.02, -0.03], vignette: 0.3, grain: 0.08 },
  { id: 'vivid', name: '선명', sat: 1.35, contrast: 1.08 },
  { id: 'warm', name: '노을', sat: 1.1, gain: [1.08, 0.98, 0.84], highlight: [0.05, 0.01, -0.03], vignette: 0.25 },
  { id: 'cool', name: '새벽', sat: 0.95, gain: [0.92, 1.0, 1.1], shadow: [0, 0.02, 0.06] },
  { id: 'pastel', name: '파스텔', sat: 0.8, fade: 0.1, gain: [1.04, 1.0, 1.06], contrast: 0.9 },
  { id: 'mono', name: '흑백', mono: 1, contrast: 1.18, vignette: 0.35, grain: 0.05 },
  { id: 'retro', name: '레트로', sat: 0.7, fade: 0.08, gain: [1.08, 1.0, 0.82], vignette: 0.45, grain: 0.1 },
];

// 입자: 초당 떨어지는 바퀴 수(fall, 음수면 올라감), 흔들림, 크기, 개수, 색, 모양(0 둥근 눈, 1 빗줄기, 2 꽃잎, 3 빛망울), 더하기 블렌딩 여부
const PARTICLES = {
  snow: { count: 900, fall: 0.18, drift: 1.0, size: 0.022, color: [1, 1, 1], alpha: 0.9, shape: 0 },
  rain: { count: 1200, fall: 1.2, drift: 0.05, size: 0.09, color: [0.92, 0.95, 1.0], alpha: 0.75, shape: 1 },
  petal: { count: 220, fall: 0.12, drift: 1.6, size: 0.05, color: [1.0, 0.72, 0.8], alpha: 0.95, shape: 2 },
  bokeh: { count: 110, fall: -0.04, drift: 0.6, size: 0.12, color: [1.0, 0.8, 0.45], alpha: 0.55, shape: 3, add: true },
  firefly: { count: 180, fall: -0.03, drift: 1.4, size: 0.05, color: [0.9, 1.0, 0.35], alpha: 1.0, shape: 3, add: true },
};

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const TAU = 2 * Math.PI;

/**
 * t(0~1)에서 카메라 위치/바라보는 곳/화각 배율/기울기
 * A: 움직임 세기(0~1), S: 깊이 폭, F: 초점(주인공) 깊이, o: 결과 화면 가로/세로
 */
function cameraAt(id, t, A, S, F, o) {
  const target = [0, 0, -F];
  const r = 0.34 * A;
  const e = ease(t);
  const lateral = (k) => k * r * S / D; // 옆으로 움직일 때 가장자리가 드러나지 않게 더 확대할 양
  let eye = [0, 0, D], fov = 1, cover = 1.02, roll = 0;
  switch (id) {
    case 'zoom':
      eye = [0, 0.04 * A * e, D - 0.75 * A * e];
      target[1] = 0.04 * A * e;
      break;
    case 'zoomout':
      eye = [0, 0, D - 0.75 * A * (1 - e)];
      break;
    case 'boomerang': {
      const b = 0.5 - 0.5 * Math.cos(TAU * t);
      eye = [0, 0, D - 0.7 * A * b];
      break;
    }
    case 'circle':
      eye = [r * Math.sin(TAU * t), 0.6 * r * Math.cos(TAU * t), D];
      cover += lateral(1.35);
      break;
    case 'swing':
      eye = [1.15 * r * Math.sin(TAU * t), 0, D];
      cover += lateral(1.5);
      break;
    case 'vertical':
      eye = [0, 0.75 * r * Math.sin(TAU * t), D];
      cover += lateral(1.1);
      break;
    case 'truck': { // 한쪽에서 반대쪽으로 쭉 (바라보는 곳도 같이 이동)
      const x = 1.2 * r * (2 * e - 1);
      eye = [x, 0, D];
      target[0] = x * 0.55;
      cover += lateral(1.6);
      break;
    }
    case 'arc': { // 주인공을 중심으로 호를 그리며 살짝 다가감
      const s = 2 * e - 1;
      eye = [1.25 * r * s, 0.1 * r, D - 0.35 * A * (1 - s * s)];
      cover += lateral(1.6);
      break;
    }
    case 'spiral': {
      const rr = r * (1 - 0.6 * e);
      eye = [rr * Math.sin(TAU * t), 0.6 * rr * Math.cos(TAU * t), D - 0.6 * A * e];
      cover += lateral(1.35);
      break;
    }
    case 'dolly': { // 주인공 크기는 그대로, 배경만 멀어지는 효과
      const dz = 1.1 * A * e;
      eye = [0, 0, D - dz];
      fov = (D + F) / (D + F - dz);
      cover += 0.25 * A * S;
      break;
    }
    case 'rise':
      eye = [0, -0.5 * r + r * e, D - 0.45 * A * e];
      cover += lateral(0.8);
      break;
    case 'crane':
      eye = [0, 0.6 * r - 1.2 * r * e, D - 0.4 * A * e];
      target[1] = 0.25 * r - 0.5 * r * e;
      cover += lateral(1.2);
      break;
    case 'roll': { // 줌 인 하면서 화면이 살짝 기울어짐
      roll = (0.1 * A) * (2 * e - 1);
      eye = [0, 0, D - 0.6 * A * e];
      const k = Math.max(o, 1 / o);
      cover = Math.cos(Math.abs(roll)) + Math.sin(Math.abs(roll)) * k + 0.02;
      break;
    }
    case 'handheld': { // 손으로 든 듯한 자연스러운 흔들림 (정수배 주파수라 반복 재생도 매끄러움)
      const s = 0.22 * r;
      eye = [s * (Math.sin(TAU * 2 * t + 1) + 0.5 * Math.sin(TAU * 5 * t + 2)),
        s * (Math.sin(TAU * 3 * t + 0.5) + 0.4 * Math.sin(TAU * 7 * t)), D - 0.05 * A];
      roll = 0.012 * A * Math.sin(TAU * 2 * t + 2.2);
      cover = 1.05 + lateral(0.5) + Math.abs(roll) * Math.max(o, 1 / o);
      break;
    }
  }
  return { eye, target, fov: fov / cover, roll };
}

const HP = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const MESH_VS = `
attribute vec3 aPos; attribute vec2 aUv;
uniform mat4 uMVP; varying vec2 vUv;
void main(){ vUv = aUv; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const MESH_FS = HP + `
varying vec2 vUv;
uniform sampler2D uTex; uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform float uShowDepth, uBlur, uFocus, uDream, uScan;
uniform vec4 uFog;
vec3 disk(vec2 uv, float r) {
  vec3 acc = texture2D(uTex, uv).rgb;
  for (int i = 0; i < 20; i++) {
    float fi = float(i) + 0.5;
    float a = fi * 2.39996;
    acc += texture2D(uTex, uv + vec2(cos(a), sin(a)) * sqrt(fi / 20.0) * r * uTexel).rgb;
  }
  return acc / 21.0;
}
void main(){
  float d = texture2D(uDepth, vUv).r;
  vec3 c = texture2D(uTex, vUv).rgb;
  if (uBlur > 0.0) {
    float r = uBlur * clamp(abs(d - uFocus) * 2.4 - 0.06, 0.0, 1.0);
    if (r > 0.6) c = disk(vUv, r);
  }
  if (uDream > 0.0) {
    vec3 b = disk(vUv, uDream);
    c = mix(c, b, 0.4);
    c = 1.0 - (1.0 - c) * (1.0 - pow(b, vec3(4.0)) * 0.4); // 밝은 곳만 은은하게 번짐
  }
  if (uFog.a > 0.0) c = mix(c, uFog.rgb, uFog.a * pow(1.0 - d, 1.5));
  if (uScan >= 0.0) {
    float x = d - uScan;
    c += vec3(0.35, 0.85, 1.0) * (exp(-x * x * 2500.0) * 1.1 + exp(-x * x * 90.0) * 0.18);
    c *= 0.85 + 0.15 * smoothstep(0.0, 0.05, x);
  }
  vec3 dc = mix(vec3(0.05, 0.05, 0.25), vec3(1.0, 0.85, 0.3), d);
  gl_FragColor = vec4(mix(c, dc, uShowDepth), 1.0);
}`;

const PART_VS = `
attribute vec4 aSeed;
uniform mat4 uMVP; uniform float uT, uFall, uDrift, uSize, uPx, uMaxPx;
uniform vec3 uBoxMin, uBoxSize;
varying float vW; varying float vRot; varying float vTw;
void main(){
  vec3 p = aSeed.xyz;
  float w = aSeed.w;
  float k = uFall * (1.0 + floor(w * 3.0));          // 정수 바퀴 → 끝과 처음이 이어짐
  p.y = fract(p.y - uT * k);
  p.x += uDrift * 0.025 * sin(6.2832 * (uT * 2.0 + w * 3.0));
  p.z += uDrift * 0.015 * cos(6.2832 * (uT * 3.0 + w * 5.0));
  vec4 clip = uMVP * vec4(uBoxMin + p * uBoxSize, 1.0);
  gl_Position = clip;
  gl_PointSize = min(uMaxPx, uSize * (0.55 + w) * uPx / max(clip.w, 0.05));
  vW = w;
  vRot = w * 6.2832 + uT * 6.2832 * 2.0 * (w > 0.5 ? 1.0 : -1.0);
  vTw = 0.55 + 0.45 * sin(6.2832 * (uT * 4.0 + w * 7.0));
}`;
const PART_FS = HP + `
uniform vec3 uColor; uniform float uAlpha, uShape;
varying float vW; varying float vRot; varying float vTw;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float a;
  vec3 col = uColor;
  if (uShape < 0.5) {            // 눈
    a = smoothstep(0.5, 0.15, length(q));
  } else if (uShape < 1.5) {     // 빗줄기
    a = smoothstep(0.09, 0.0, abs(q.x + q.y * 0.12)) * smoothstep(0.5, 0.1, abs(q.y));
  } else if (uShape < 2.5) {     // 꽃잎 (회전하는 타원)
    float cs = cos(vRot), sn = sin(vRot);
    vec2 r = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
    a = smoothstep(0.5, 0.4, length(r * vec2(1.0, 2.2)));
    col = mix(col, vec3(1.0, 0.92, 0.95), 0.35 * vW);
  } else {                       // 빛망울 / 반딧불
    float l = length(q);
    a = smoothstep(0.5, 0.38, l) * (0.55 + 0.45 * smoothstep(0.25, 0.47, l)) * vTw;
    col = mix(col, vec3(1.0, 0.95, 0.85), 0.4 * vW);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a * uAlpha);
}`;

const POST_VS = `
attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const POST_FS = HP + `
varying vec2 vUv;
uniform sampler2D uScene;
uniform vec3 uGain, uShadow, uHighlight;
uniform float uSat, uContrast, uFade, uMono, uVig, uGrain, uBars, uSeed;
void main(){
  vec3 c = texture2D(uScene, vUv).rgb * uGain;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSat);
  c = mix(c, vec3(l), uMono);
  c = (c - 0.5) * uContrast + 0.5;
  c += uShadow * (1.0 - smoothstep(0.0, 0.6, l)) + uHighlight * smoothstep(0.4, 1.0, l);
  c = c * (1.0 - uFade) + uFade;
  c *= 1.0 - uVig * smoothstep(0.45, 1.05, length(vUv - 0.5) * 1.414);
  if (uGrain > 0.0) {
    float n = fract(sin(dot(floor(gl_FragCoord.xy) + uSeed, vec2(12.9898, 78.233))) * 43758.5453);
    c += (n - 0.5) * uGrain;
  }
  if (vUv.y < uBars || vUv.y > 1.0 - uBars) c = vec3(0.0);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = { antialias: false, preserveDrawingBuffer: true, alpha: false };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('이 기기/브라우저는 WebGL을 지원하지 않아요.');
    this.gl = gl;
    this.uint32 = !!gl.getExtension('OES_element_index_uint');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    this.mesh = this.program(MESH_VS, MESH_FS);
    this.part = this.program(PART_VS, PART_FS);
    this.post = this.program(POST_VS, POST_FS);
    gl.useProgram(this.mesh.p);
    gl.uniform1i(this.mesh.u.uTex, 0);
    gl.uniform1i(this.mesh.u.uDepth, 1);
    this.posBuf = gl.createBuffer(); this.uvBuf = gl.createBuffer(); this.idxBuf = gl.createBuffer();
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.seedBuf = gl.createBuffer();
    const seeds = new Float32Array(1200 * 4);
    let s = 12345; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.seedBuf);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    this.tex = this.makeTex(); this.depthTex = this.makeTex();
    this.showDepth = false;
    this.strength = 0.55;
  }

  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, a = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n);
    }
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
      const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n);
    }
    return { p, u, a };
  }

  makeTex() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  // 화면 크기에 맞춘 중간 그림판(색감 보정 전 장면을 그려 둘 곳)
  ensureTarget(w, h) {
    const gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    if (!this.fbo) { this.fbo = gl.createFramebuffer(); this.fboTex = this.makeTex(); this.fboDepth = gl.createRenderbuffer(); }
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboW = w; this.fboH = h;
  }

  /** image: 사진 canvas, depth: {width,height,data} */
  setScene(image, depth) {
    const gl = this.gl;
    this.aspect = image.width / image.height;
    this.texW = image.width; this.texH = image.height;
    this.depth = depth;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    const bytes = new Uint8Array(depth.data.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(depth.data[i] * 255);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, depth.width, depth.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
    // 주인공(초점) 깊이: 화면 가운데 영역의 깊이 평균
    let s = 0, n = 0;
    for (let y = Math.floor(depth.height * 0.3); y < depth.height * 0.7; y++)
      for (let x = Math.floor(depth.width * 0.3); x < depth.width * 0.7; x++) { s += depth.data[y * depth.width + x]; n++; }
    this.focusDepth = n ? s / n : 0.5;
    this.buildMesh();
  }

  setStrength(v) { this.strength = v; if (this.depth) this.buildMesh(); }

  get S() { return 0.25 + 1.0 * this.strength; } // 가장 가까운 곳 ~ 가장 먼 곳 사이 거리
  get F() { return this.S * (1 - this.focusDepth); }

  buildMesh() {
    const gl = this.gl, dep = this.depth, a = this.aspect, S = this.S;
    const long = this.uint32 ? 320 : 180;
    const cols = a >= 1 ? long : Math.max(8, Math.round(long * a));
    const rows = a >= 1 ? Math.max(8, Math.round(long / a)) : long;
    const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2);
    const sample = (u, v) => {
      const x = u * (dep.width - 1), y = v * (dep.height - 1);
      const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(dep.width - 1, x0 + 1), y1 = Math.min(dep.height - 1, y0 + 1);
      const fx = x - x0, fy = y - y0, w = dep.width, d = dep.data;
      return (d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx) * (1 - fy) + (d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx) * fy;
    };
    let p = 0, q = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1), v = j / (rows - 1);
      const z = -(1 - sample(u, v)) * S;
      const k = (D - z) / D; // 멀리 있는 점은 크게 → 처음 화면에서는 원본 사진과 똑같이 보임
      pos[p++] = (u * 2 - 1) * a * k; pos[p++] = (1 - v * 2) * k; pos[p++] = z;
      uv[q++] = u; uv[q++] = v;
    }
    const Idx = this.uint32 ? Uint32Array : Uint16Array;
    const idx = new Idx((cols - 1) * (rows - 1) * 6);
    let t = 0;
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const v0 = j * cols + i, v1 = v0 + 1, v2 = v0 + cols, v3 = v2 + 1;
      idx[t++] = v0; idx[t++] = v2; idx[t++] = v1; idx[t++] = v1; idx[t++] = v2; idx[t++] = v3;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.count = idx.length;
  }

  /**
   * t: 0~1 진행도
   * o: { motion, amount(0~1), outAspect(가로/세로), seconds, effects(Set of id), grade(id) }
   */
  render(t, o) {
    const gl = this.gl, c = this.canvas;
    if (!this.count) return;
    const fx = o.effects || new Set();
    const has = (id) => fx.has(id);
    this.ensureTarget(c.width, c.height);

    // ① 장면을 중간 그림판에
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const cam = cameraAt(o.motion, t, o.amount, this.S, this.F, o.outAspect);
    // 사진이 결과 화면을 꽉 채우도록(cover) 기본 화각 계산
    const halfH = o.outAspect > this.aspect ? this.aspect / o.outAspect : 1;
    const tanHalf = (halfH / D) * cam.fov;
    const proj = perspective(tanHalf, o.outAspect, 0.05, 20);
    const view = lookAt(cam.eye, cam.target, [Math.sin(cam.roll), Math.cos(cam.roll), 0]);
    const mvp = mul(proj, view);

    const m = this.mesh, u = m.u;
    gl.useProgram(m.p);
    gl.uniformMatrix4fv(u.uMVP, false, mvp);
    gl.uniform1f(u.uShowDepth, this.showDepth ? 1 : 0);
    gl.uniform2f(u.uTexel, 1 / this.texW, 1 / this.texH);
    const blurPx = 0.011 * Math.max(this.texW, this.texH);
    let focus = this.focusDepth;
    if (has('rack')) focus = 0.08 + (this.focusDepth - 0.08) * ease(Math.min(1, t * 1.6)); // 배경 → 주인공으로 초점 이동
    gl.uniform1f(u.uBlur, has('dof') || has('rack') ? blurPx : 0);
    gl.uniform1f(u.uFocus, focus);
    gl.uniform1f(u.uDream, has('dream') ? blurPx * 1.6 : 0);
    gl.uniform4f(u.uFog, 0.82, 0.86, 0.9, has('fog') ? 0.8 : 0);
    const scanCycles = Math.max(1, Math.round((o.seconds || 5) / 2.5));
    gl.uniform1f(u.uScan, has('scan') ? ((t * scanCycles) % 1) * 1.15 - 0.05 : -1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(m.a.aPos); gl.vertexAttribPointer(m.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.enableVertexAttribArray(m.a.aUv); gl.vertexAttribPointer(m.a.aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.count, this.uint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(m.a.aPos); gl.disableVertexAttribArray(m.a.aUv);

    // ② 3D 입자 (주인공보다 뒤에 있는 입자는 가려짐)
    const pid = [...fx].find((id) => PARTICLES[id]);
    if (pid && !this.showDepth) this.drawParticles(PARTICLES[pid], mvp, t, o.seconds || 5);

    // ③ 색감 보정해서 화면에
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, c.width, c.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const g = this.showDepth ? GRADES[0] : (GRADES.find((x) => x.id === o.grade) || GRADES[0]);
    const pu = this.post.u;
    gl.useProgram(this.post.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.uniform1i(pu.uScene, 0);
    gl.uniform3fv(pu.uGain, g.gain || [1, 1, 1]);
    gl.uniform3fv(pu.uShadow, g.shadow || [0, 0, 0]);
    gl.uniform3fv(pu.uHighlight, g.highlight || [0, 0, 0]);
    gl.uniform1f(pu.uSat, g.sat ?? 1);
    gl.uniform1f(pu.uContrast, g.contrast ?? 1);
    gl.uniform1f(pu.uFade, g.fade || 0);
    gl.uniform1f(pu.uMono, g.mono || 0);
    gl.uniform1f(pu.uVig, g.vignette || 0);
    gl.uniform1f(pu.uGrain, g.grain || 0);
    gl.uniform1f(pu.uBars, g.bars ? Math.min(0.11, Math.max(0, (1 - o.outAspect / 2.39) / 2)) : 0);
    gl.uniform1f(pu.uSeed, Math.floor(t * 997) % 97);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(this.post.a.aPos);
    gl.vertexAttribPointer(this.post.a.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(this.post.a.aPos);
  }

  drawParticles(P, mvp, t, seconds) {
    const gl = this.gl, pr = this.part, u = pr.u, c = this.canvas, S = this.S, a = this.aspect;
    gl.useProgram(pr.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, P.add ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    // 입자가 떠다니는 상자: 가장 먼 배경(-S)부터 카메라 앞(0.55D)까지
    const zMin = -S, zMax = D * 0.55, spread = (D + S) / D * 1.25;
    gl.uniform3f(u.uBoxMin, -a * spread, -spread, zMin);
    gl.uniform3f(u.uBoxSize, 2 * a * spread, 2 * spread, zMax - zMin);
    gl.uniformMatrix4fv(u.uMVP, false, mvp);
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uFall, Math.round(P.fall * seconds) || Math.sign(P.fall)); // 영상 길이 동안 정수 바퀴
    gl.uniform1f(u.uDrift, P.drift);
    gl.uniform1f(u.uSize, P.size);
    gl.uniform1f(u.uPx, c.height);
    gl.uniform1f(u.uMaxPx, Math.min(this.maxPoint, c.height * 0.12));
    gl.uniform3fv(u.uColor, P.color);
    gl.uniform1f(u.uAlpha, P.alpha);
    gl.uniform1f(u.uShape, P.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.seedBuf);
    gl.enableVertexAttribArray(pr.a.aSeed);
    gl.vertexAttribPointer(pr.a.aSeed, 4, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, P.count);
    gl.disableVertexAttribArray(pr.a.aSeed);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

// ---- 4x4 행렬 (열 우선) ----
function perspective(tanHalf, aspect, near, far) {
  const f = 1 / tanHalf, nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(e, c, up) {
  let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
}
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
