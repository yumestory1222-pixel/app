// 깊이 지도로 사진을 3D 그물(mesh)로 세우고, 가상 카메라를 움직여 그리는 WebGL 렌더러.
// 그리는 순서: ① 사진 그물 → ② 색감 보정(화면 전체)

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
  { id: 'figure8', name: '8자' },
  { id: 'diagonal', name: '대각선 이동' },
  { id: 'pendulum', name: '진자' },
  { id: 'pulse', name: '비트 줌' },
  { id: 'pan', name: '패닝' },
  { id: 'tiltup', name: '틸트 업' },
  { id: 'snapzoom', name: '스냅 줌' },
  { id: 'overhead', name: '오버헤드 다이브' },
  { id: 'follow', name: '팔로우' },
  { id: 'closeup', name: '클로즈업' },
  { id: 'risingspiral', name: '상승 나선' },
  { id: 'groundskim', name: '그라운드 스킴' },
  { id: 'counter', name: '카운터 모션' },
  { id: 'fpv', name: 'FPV 드론' },
  { id: 'rackfocus', name: '랙 포커스' },
  { id: 'reveal', name: '전경 리빌' },
  { id: 'tracking', name: '포워드 트래킹' },
  { id: 'orbit180', name: '180° 오빗' },
  { id: 'helix', name: '헬릭스 오빗' },
  { id: 'topdown', name: '탑다운' },
  { id: 'birdseye', name: '버드아이' },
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

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const TAU = 2 * Math.PI;

/**
 * t(0~1)에서 카메라 위치/바라보는 곳/화각 배율/기울기
 * A: 움직임 세기(0~1), S: 깊이 폭, F: 초점(주인공) 깊이, o: 결과 화면 가로/세로, seconds: 영상 길이, tv: 기본 세로 화각의 tan(절반)
 */
function cameraAt(id, t, A, S, F, o, seconds, tv) {
  const target = [0, 0, -F];
  const r = 0.34 * A;
  const e = ease(t);
  const lateral = (k) => k * r * S / D; // 옆으로 움직일 때 가장자리가 드러나지 않게 더 확대할 양
  let eye = [0, 0, D], fov = 1, cover = 1.02, roll = 0, rack = -1;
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
    case 'figure8': // 8자를 그리며 (반복 재생도 매끄러움)
      eye = [1.05 * r * Math.sin(TAU * t), 0.5 * r * Math.sin(2 * TAU * t), D];
      cover += lateral(1.45);
      break;
    case 'diagonal': { // 왼쪽 아래에서 오른쪽 위로 쭉
      const s = 2 * e - 1;
      eye = [r * s, 0.7 * r * s, D - 0.2 * A * (1 - s * s)];
      cover += lateral(1.7);
      break;
    }
    case 'pendulum': { // 진자처럼 좌우로 흔들리며 아래로 살짝 처지고, 화면도 같이 기울어짐
      const sw = Math.sin(TAU * t);
      eye = [1.1 * r * sw, -0.18 * r * sw * sw, D];
      roll = -0.035 * A * sw;
      cover += lateral(1.55) + 0.035 * A * Math.max(o, 1 / o);
      break;
    }
    case 'pulse': { // 박자에 맞춰 툭툭 다가가는 줌 (릴스용)
      const beats = Math.max(2, Math.round((seconds || 5) * 1.2));
      const ph = (t * beats) % 1;
      const p = Math.exp(-ph * 7) * (1 - Math.exp(-ph * 60));
      eye = [0, 0, D - 0.12 * A - 0.38 * A * p];
      break;
    }
    case 'pan': { // 제자리에서 고개를 돌리듯 왼쪽 → 오른쪽 (화면 폭의 약 20%만큼 돌림)
      const s = 2 * e - 1;
      target[0] = 0.2 * A * tv * o * (D + F) * s;
      eye = [0.2 * r * s, 0, D];
      cover += 0.24 * A + lateral(0.4);
      break;
    }
    case 'tiltup': { // 아래에서 위로 고개를 들며 살짝 다가감 (화면 높이의 약 20%만큼 돌림)
      const s = 2 * e - 1;
      target[1] = 0.2 * A * tv * (D + F) * s;
      eye = [0, -0.2 * r * s, D - 0.25 * A * e];
      cover += 0.24 * A + lateral(0.4);
      break;
    }
    case 'snapzoom': { // 잠깐 멈췄다가 순간적으로 확 당겨지고, 그 자리에서 살짝 떠 있음
      const k = Math.min(1, Math.max(0, (t - 0.3) / 0.14));
      const snap = 1 - Math.pow(1 - k, 4);
      eye = [0, 0, D - 0.08 * A * t - 0.7 * A * snap];
      fov = 1 / (1 + 0.25 * A * snap);
      break;
    }
    case 'overhead': { // 위에서 내려다보다가 앞으로 내리꽂듯 다가가며 눈높이로
      eye = [0, 1.1 * r * (1 - e), D - 0.85 * A * e];
      target[1] = -0.15 * r * (1 - e);
      cover += lateral(1.3) + 0.08 * A;
      break;
    }
    case 'follow': { // 걸어가며 뒤따라가듯 꾸준히 전진 + 발걸음 흔들림
      const steps = Math.max(2, Math.round((seconds || 5) * 1.6));
      eye = [0.08 * r * Math.sin(TAU * steps / 2 * t), 0.06 * r * Math.abs(Math.sin(TAU * steps / 2 * t)), D - 0.7 * A * t];
      roll = 0.006 * A * Math.sin(TAU * steps / 2 * t);
      cover += lateral(0.4) + 0.02 + Math.abs(roll) * Math.max(o, 1 / o);
      break;
    }
    case 'closeup': { // 주인공 얼굴까지 확 다가가는 클로즈업 (끝에서 천천히 멈춤)
      const c = 1 - Math.pow(1 - t, 3);
      eye = [0, 0.02 * A * c, D - 0.55 * A * c];
      target[1] = 0.02 * A * c;
      fov = 1 / (1 + 0.9 * A * c);
      break;
    }
    case 'risingspiral': { // 한 바퀴 돌면서 아래에서 위로 올라가며 다가감
      const a = TAU * t;
      eye = [r * Math.sin(a), -0.7 * r + 1.4 * r * e, D - 0.35 * A * e + 0.15 * r * Math.cos(a)];
      cover += lateral(1.5);
      break;
    }
    case 'groundskim': { // 땅에 붙을 듯 낮게, 살짝 올려다보며 앞으로 미끄러지듯
      eye = [0.15 * r * (2 * e - 1), -0.9 * r, D - 0.7 * A * e];
      target[1] = 0.12 * r;
      cover += lateral(1.3);
      break;
    }
    case 'counter': { // 카메라는 옆으로 가고 시선은 반대로 → 주인공 주위를 도는 듯한 강한 입체감
      const s = 2 * e - 1;
      eye = [1.4 * r * s, 0.05 * r, D - 0.15 * A];
      target[0] = -0.25 * r * s;
      cover += lateral(2.0) + 0.04 * A;
      break;
    }
    case 'fpv': { // 드론처럼 빠르게 날아 들어가며 좌우로 기울기
      const sw = Math.sin(TAU * t);
      eye = [0.45 * r * sw, 0.1 * r * Math.sin(2 * TAU * t), D - 1.05 * A * (0.35 * t + 0.65 * e)];
      target[0] = 0.2 * r * sw;
      roll = -0.06 * A * Math.cos(TAU * t);
      cover += lateral(0.9) + 0.06 * A * Math.max(o, 1 / o);
      break;
    }
    case 'rackfocus': // 배경에 맞던 초점이 주인공으로 옮겨오며 살짝 다가감
      rack = ease(Math.min(1, Math.max(0, (t - 0.15) / 0.55)));
      eye = [0, 0, D - 0.18 * A * e];
      break;
    case 'reveal': { // 옆 가까이에서 시작해 뒤로 빠지며 장면 전체를 드러냄
      const k = 1 - e;
      eye = [1.3 * r * k, 0.1 * r * k, D - 0.6 * A * k];
      target[0] = 0.35 * r * k;
      cover += lateral(1.5);
      break;
    }
    case 'tracking': // 일정한 속도로 곧게 앞으로 (가속·감속 없이)
      eye = [0, -0.1 * r + 0.1 * r * t, D - 0.85 * A * t];
      cover += lateral(0.3);
      break;
    case 'orbit180': { // 주인공을 중심으로 크게 반 바퀴 돌 듯 (사진 한 장이라 가능한 만큼만)
      const R0 = D + F, phi = 0.24 * A * (2 * e - 1);
      eye = [R0 * Math.sin(phi), 0.05 * r, R0 * Math.cos(phi) - F];
      cover += (0.9 * S / D + 0.6 * Math.max(1, o)) * Math.sin(0.24 * A) + 0.04 * A;
      break;
    }
    case 'helix': { // 주인공 주위를 돌면서 나선처럼 올라감
      const R0 = D + F, phi = 0.2 * A * Math.sin(TAU * t);
      eye = [R0 * Math.sin(phi), -0.6 * r + 1.2 * r * e, R0 * Math.cos(phi) - F - 0.25 * A * e];
      cover += (0.9 * S / D + 0.6 * Math.max(1, o)) * Math.sin(0.2 * A) + lateral(0.6);
      break;
    }
    case 'topdown': { // 위에서 내려다보는 시점으로 천천히 돌며 내려감
      roll = 0.16 * A * (2 * e - 1);
      eye = [0, 0.9 * r, D - 0.5 * A * e];
      target[1] = -0.2 * r;
      cover = Math.cos(Math.abs(roll)) + Math.sin(Math.abs(roll)) * Math.max(o, 1 / o) + 0.04 + lateral(0.9);
      break;
    }
    case 'birdseye': // 높은 곳에서 내려다보며 천천히 앞으로 흘러감
      eye = [0.3 * r * (2 * e - 1), 1.0 * r, D - 0.3 * A * e];
      target[1] = -0.3 * r;
      target[0] = 0.15 * r * (2 * e - 1);
      cover += lateral(1.3) + 0.04 * A;
      break;
  }
  return { eye, target, fov: fov / cover, roll, rack };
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
uniform sampler2D uTex; uniform sampler2D uDepth; uniform float uShowDepth;
uniform vec2 uTexel; uniform float uBlur, uFocus;
vec3 disk(vec2 uv, float r) { // 초점이 안 맞은 곳을 흐리게 (랙 포커스용)
  vec3 acc = texture2D(uTex, uv).rgb;
  for (int i = 0; i < 20; i++) {
    float fi = float(i) + 0.5, a = fi * 2.39996;
    acc += texture2D(uTex, uv + vec2(cos(a), sin(a)) * sqrt(fi / 20.0) * r * uTexel).rgb;
  }
  return acc / 21.0;
}
void main(){
  vec3 c = texture2D(uTex, vUv).rgb;
  float d = texture2D(uDepth, vUv).r;
  if (uBlur > 0.0) {
    float r = uBlur * clamp(abs(d - uFocus) * 2.4 - 0.06, 0.0, 1.0);
    if (r > 0.6) c = disk(vUv, r);
  }
  vec3 dc = mix(vec3(0.05, 0.05, 0.25), vec3(1.0, 0.85, 0.3), d);
  gl_FragColor = vec4(mix(c, dc, uShowDepth), 1.0);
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
    this.mesh = this.program(MESH_VS, MESH_FS);
    this.post = this.program(POST_VS, POST_FS);
    gl.useProgram(this.mesh.p);
    gl.uniform1i(this.mesh.u.uTex, 0);
    gl.uniform1i(this.mesh.u.uDepth, 1);
    this.posBuf = gl.createBuffer(); this.uvBuf = gl.createBuffer(); this.idxBuf = gl.createBuffer();
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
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
   * o: { motion, amount(0~1), outAspect(가로/세로), seconds, grade(id) }
   */
  render(t, o) {
    const gl = this.gl, c = this.canvas;
    if (!this.count) return;
    this.ensureTarget(c.width, c.height);

    // ① 장면을 중간 그림판에
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 사진이 결과 화면을 꽉 채우도록(cover) 기본 화각 계산
    const halfH = o.outAspect > this.aspect ? this.aspect / o.outAspect : 1;
    const cam = cameraAt(o.motion, t, o.amount, this.S, this.F, o.outAspect, o.seconds, halfH / D);
    const tanHalf = (halfH / D) * cam.fov;
    const proj = perspective(tanHalf, o.outAspect, 0.05, 20);
    const view = lookAt(cam.eye, cam.target, [Math.sin(cam.roll), Math.cos(cam.roll), 0]);
    const mvp = mul(proj, view);

    const m = this.mesh, u = m.u;
    gl.useProgram(m.p);
    gl.uniformMatrix4fv(u.uMVP, false, mvp);
    gl.uniform1f(u.uShowDepth, this.showDepth ? 1 : 0);
    gl.uniform2f(u.uTexel, 1 / this.texW, 1 / this.texH);
    gl.uniform1f(u.uBlur, cam.rack >= 0 ? 0.011 * Math.max(this.texW, this.texH) : 0);
    gl.uniform1f(u.uFocus, cam.rack >= 0 ? 0.08 + (this.focusDepth - 0.08) * cam.rack : 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(m.a.aPos); gl.vertexAttribPointer(m.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.enableVertexAttribArray(m.a.aUv); gl.vertexAttribPointer(m.a.aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.count, this.uint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(m.a.aPos); gl.disableVertexAttribArray(m.a.aUv);

    // ② 색감 보정해서 화면에
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, c.width, c.height);
    gl.disable(gl.DEPTH_TEST);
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
