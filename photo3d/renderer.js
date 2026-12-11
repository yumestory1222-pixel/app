// 깊이 지도로 사진을 3D 그물(mesh)로 세우고, 가상 카메라를 움직여 그리는 WebGL 렌더러.

const D = 2; // 기본 카메라 거리 (사진 평면 높이 = 2)

export const MOTIONS = [
  { id: 'zoom', name: '줌 인' },
  { id: 'circle', name: '원형' },
  { id: 'swing', name: '좌우' },
  { id: 'vertical', name: '상하' },
  { id: 'dolly', name: '돌리 줌' },
  { id: 'rise', name: '올라가며 줌' },
];

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);

/**
 * t(0~1)에서 카메라 위치/바라보는 곳/화각 배율
 * A: 움직임 세기(0~1), S: 깊이 폭, F: 초점(주인공) 깊이
 */
function cameraAt(id, t, A, S, F) {
  const target = [0, 0, -F];
  const r = 0.34 * A;
  const tw = 2 * Math.PI * t;
  let eye = [0, 0, D], fov = 1, cover = 1.02;
  switch (id) {
    case 'zoom': {
      const e = ease(t);
      eye = [0, 0.04 * A * e, D - 0.75 * A * e];
      target[1] = 0.04 * A * e;
      break;
    }
    case 'circle':
      eye = [r * Math.sin(tw), 0.6 * r * Math.cos(tw), D];
      cover += 1.35 * r * S / D;
      break;
    case 'swing':
      eye = [1.15 * r * Math.sin(tw), 0, D];
      cover += 1.5 * r * S / D;
      break;
    case 'vertical':
      eye = [0, 0.75 * r * Math.sin(tw), D];
      cover += 1.1 * r * S / D;
      break;
    case 'dolly': { // 주인공 크기는 그대로, 배경만 멀어지는 효과
      const dz = 1.1 * A * ease(t);
      eye = [0, 0, D - dz];
      fov = (D + F) / (D + F - dz);
      cover += 0.25 * A * S;
      break;
    }
    case 'rise': {
      const e = ease(t);
      eye = [0, -0.5 * r + r * e, D - 0.45 * A * e];
      cover += 0.8 * r * S / D;
      break;
    }
  }
  return { eye, target, fov: fov / cover };
}

const VS = `
attribute vec3 aPos; attribute vec2 aUv;
uniform mat4 uMVP; varying vec2 vUv;
void main(){ vUv = aUv; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `
precision mediump float;
varying vec2 vUv; uniform sampler2D uTex; uniform sampler2D uDepth; uniform float uShowDepth;
void main(){
  vec4 c = texture2D(uTex, vUv);
  float d = texture2D(uDepth, vUv).r;
  vec3 dc = mix(vec3(0.05,0.05,0.25), vec3(1.0,0.85,0.3), d);
  gl_FragColor = vec4(mix(c.rgb, dc, uShowDepth), 1.0);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = { antialias: true, preserveDrawingBuffer: true, alpha: false };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('이 기기/브라우저는 WebGL을 지원하지 않아요.');
    this.gl = gl;
    this.uint32 = !!gl.getExtension('OES_element_index_uint');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.loc = {
      pos: gl.getAttribLocation(prog, 'aPos'), uv: gl.getAttribLocation(prog, 'aUv'),
      mvp: gl.getUniformLocation(prog, 'uMVP'), show: gl.getUniformLocation(prog, 'uShowDepth'),
    };
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uDepth'), 1);
    this.posBuf = gl.createBuffer(); this.uvBuf = gl.createBuffer(); this.idxBuf = gl.createBuffer();
    this.tex = this.makeTex(); this.depthTex = this.makeTex();
    this.showDepth = false;
    this.strength = 0.55;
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

  /** image: 사진 canvas, depth: {width,height,data} */
  setScene(image, depth) {
    const gl = this.gl;
    this.aspect = image.width / image.height;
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

  /** t: 0~1 진행도, motion: MOTIONS id, amount: 0~1, outAspect: 결과 화면 가로/세로 */
  render(t, motion, amount, outAspect) {
    const gl = this.gl, c = this.canvas;
    if (!this.count) return;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const cam = cameraAt(motion, t, amount, this.S, this.F);
    // 사진이 결과 화면을 꽉 채우도록(cover) 기본 화각 계산
    const halfH = outAspect > this.aspect ? this.aspect / outAspect : 1;
    const tanHalf = (halfH / D) * cam.fov;
    const proj = perspective(tanHalf, outAspect, 0.05, 20);
    const view = lookAt(cam.eye, cam.target, [0, 1, 0]);
    gl.uniformMatrix4fv(this.loc.mvp, false, mul(proj, view));
    gl.uniform1f(this.loc.show, this.showDepth ? 1 : 0);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(this.loc.pos); gl.vertexAttribPointer(this.loc.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.enableVertexAttribArray(this.loc.uv); gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.count, this.uint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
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
