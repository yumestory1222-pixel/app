// 사진의 깊이(가까움/멀어짐) 지도 만들기.
// AI 모델(Depth Anything V2 Small, Apache-2.0)을 브라우저 안에서 실행합니다. 처음 한 번만 모델(약 25~50MB)을 받고, 이후엔 브라우저에 저장된 것을 씁니다.
export const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const MODEL = 'onnx-community/depth-anything-v2-small';

let pipePromise = null;

async function loadPipe(onProgress) {
  const { pipeline, env } = await import(TRANSFORMERS_URL);
  env.allowLocalModels = false;
  const files = new Map();
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total) {
      files.set(p.file, [p.loaded, p.total]);
      let loaded = 0, total = 0;
      for (const [l, t] of files.values()) { loaded += l; total += t; }
      onProgress?.(loaded / total, total);
    }
  };
  // WebGPU가 되면 빠른 GPU로, 아니면 CPU(WASM)로 실행
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter?.features.has('shader-f16')) return await pipeline('depth-estimation', MODEL, { device: 'webgpu', dtype: 'fp16', progress_callback });
    } catch (e) { console.warn('WebGPU 실패, WASM으로 전환', e); }
  }
  return pipeline('depth-estimation', MODEL, { device: 'wasm', dtype: 'q8', progress_callback });
}

/**
 * canvas(사진)를 받아 깊이 지도를 돌려줍니다.
 * 결과: { width, height, data: Float32Array(0=멀다 … 1=가깝다), ai: boolean }
 */
export async function estimateDepth(canvas, onProgress) {
  try {
    pipePromise ??= loadPipe(onProgress);
    const pipe = await pipePromise;
    onProgress?.(1);
    const { RawImage } = await import(TRANSFORMERS_URL);
    const img = RawImage.fromCanvas ? RawImage.fromCanvas(canvas) : await RawImage.fromURL(canvas.toDataURL('image/jpeg', 0.92));
    const out = await pipe(img);
    const d = out.depth; // RawImage, 8bit, 입력 크기
    const n = d.width * d.height, ch = d.channels || 1;
    const data = new Float32Array(n);
    for (let i = 0; i < n; i++) data[i] = d.data[i * ch] / 255;
    return { width: d.width, height: d.height, data: refine(data, d.width, d.height), ai: true };
  } catch (e) {
    console.warn('AI 깊이 추정 실패, 간단 모드 사용', e);
    pipePromise = null;
    return { ...fallbackDepth(canvas.width, canvas.height), ai: false, error: e };
  }
}

// 가까운 물체 가장자리를 살짝 넓히고(배경 쪽이 늘어나게) 부드럽게 다듬기
function refine(src, w, h) {
  const r = Math.max(1, Math.round(Math.max(w, h) / 300));
  return blur(dilate(src, w, h, r), w, h, r * 2);
}

function dilate(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0;
    for (let k = -r; k <= r; k++) { const xx = Math.min(w - 1, Math.max(0, x + k)); m = Math.max(m, src[y * w + xx]); }
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0;
    for (let k = -r; k <= r; k++) { const yy = Math.min(h - 1, Math.max(0, y + k)); m = Math.max(m, tmp[yy * w + x]); }
    out[y * w + x] = m;
  }
  return out;
}

function blur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * w + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// AI 모델을 못 쓸 때(오프라인 등): 아래쪽이 가깝고 위쪽이 먼 일반적인 풍경 구도로 가정
function fallbackDepth(cw, ch) {
  const w = 128, h = Math.max(2, Math.round(128 * ch / cw)), data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / (h - 1), u = x / (w - 1) - 0.5;
    data[y * w + x] = 0.15 + 0.6 * v * v + 0.25 * Math.exp(-(u * u * 8 + (v - 0.6) ** 2 * 6));
  }
  return { width: w, height: h, data };
}
