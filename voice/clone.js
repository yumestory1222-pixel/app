// 올린 목소리로 바꾸기: Supertonic이 읽은 음성의 음색을 올린 음성의 음색으로 변환 (OpenVoice V2 음색 변환기, MIT).
// 말의 내용·억양은 그대로 두고 음색만 바꾸므로, 높이가 비슷한 기본 목소리를 고르고 높이도 맞춰 줍니다.
export const RATE = 22050; // 변환기가 쓰는 샘플레이트
// 기본 목소리들의 높이(Hz, 같은 문장을 합성해 pitch()로 잰 값)
export const BASE_PITCH = { F1: 192, F2: 242, F3: 181, F4: 192, F5: 163, M1: 147, M2: 101, M3: 110, M4: 117, M5: 94 };
const N = 1024, HOP = 256, BINS = N / 2 + 1;

// ---- FFT / 스펙트로그램 ----
const COS = new Float64Array(N / 2), SIN = new Float64Array(N / 2), REV = new Uint16Array(N), HANN = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos((2 * Math.PI * i) / N); SIN[i] = -Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) { REV[i] = (REV[i >> 1] >> 1) | (i & 1 ? N >> 1 : 0); HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); }

function fft(re, im) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step], d = SIN[k * step], a = s + k, b = a + half;
        const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** 파형(22.05kHz) → { frames, data: 프레임별 513개 크기값 } */
export function spectrogram(wav) {
  const pad = (N - HOP) / 2, len = wav.length;
  const at = (i) => { if (i < 0) i = -i; if (i >= len) i = 2 * (len - 1) - i; return wav[i] ?? 0; }; // 거울 반사
  const frames = Math.max(1, 1 + Math.floor((len + 2 * pad - N) / HOP));
  const data = new Float32Array(frames * BINS), re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = at(f * HOP + i - pad) * HANN[i]; im[i] = 0; }
    fft(re, im);
    for (let b = 0; b < BINS; b++) data[f * BINS + b] = Math.sqrt(re[b] * re[b] + im[b] * im[b] + 1e-6);
  }
  return { frames, data };
}

// ---- 샘플레이트 바꾸기 (창 씌운 sinc 보간). ratio = 출력 길이 / 입력 길이 ----
export function resample(x, ratio) {
  if (Math.abs(ratio - 1) < 1e-4) return x;
  const cut = Math.min(1, ratio) * 0.97, half = Math.ceil(16 / cut), out = new Float32Array(Math.floor(x.length * ratio));
  const RES = 512, table = new Float32Array(half * RES + 2); // 필터 값을 미리 계산
  for (let i = 0; i < table.length; i++) {
    const t = i / RES, a = Math.PI * t * cut;
    table[i] = t >= half ? 0 : (t ? Math.sin(a) / a : 1) * cut * (0.5 + 0.5 * Math.cos((Math.PI * t) / half));
  }
  for (let n = 0; n < out.length; n++) {
    const c = n / ratio, a = Math.max(0, Math.ceil(c - half)), b = Math.min(x.length - 1, Math.floor(c + half));
    let s = 0;
    for (let i = a; i <= b; i++) { const p = Math.abs(i - c) * RES, k = p | 0; s += x[i] * (table[k] + (table[k + 1] - table[k]) * (p - k)); }
    out[n] = s;
  }
  return out;
}

// ---- 목소리 높이(기본 주파수) 중앙값, 못 찾으면 0 ----
export function pitch(wav) {
  const W = 1024, found = [], lo = Math.floor(RATE / 420), hi = Math.ceil(RATE / 65);
  let peak = 0;
  for (const v of wav) peak = Math.max(peak, Math.abs(v));
  const hop = Math.max(512, Math.floor(wav.length / 600));
  for (let s = 0; s + W + hi < wav.length; s += hop) {
    let e0 = 0;
    for (let i = 0; i < W; i++) e0 += wav[s + i] ** 2;
    if (Math.sqrt(e0 / W) < peak * 0.06) continue;
    const r = new Float32Array(hi + 1);
    let best = 0, e = e0;
    for (let k = 1; k <= hi; k++) {
      e += wav[s + W + k - 1] ** 2 - wav[s + k - 1] ** 2;
      if (k < lo) continue;
      let c = 0;
      for (let i = 0; i < W; i++) c += wav[s + i] * wav[s + i + k];
      r[k] = c / Math.sqrt(e0 * e + 1e-12);
      if (r[k] > best) best = r[k];
    }
    if (best < 0.6) continue;
    // 한 옥타브 낮게 잡지 않도록, 최고값에 가까운 첫 봉우리를 고름
    for (let k = lo + 1; k < hi; k++) if (r[k] > best * 0.9 && r[k] >= r[k - 1] && r[k] >= r[k + 1]) { found.push(RATE / k); break; }
  }
  if (found.length < 5) return 0;
  return found.sort((a, b) => a - b)[found.length >> 1];
}

// ---- 올린 음성 정리: 조용한 구간을 빼고 크기를 맞춤 ----
export function cleanReference(wav, maxSec = 45) {
  const F = 441, rms = [];
  for (let i = 0; i + F <= wav.length; i += F) { let s = 0; for (let k = 0; k < F; k++) s += wav[i + k] ** 2; rms.push(Math.sqrt(s / F)); }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.95)] || 0;
  if (loud < 0.002) return new Float32Array(0);
  const on = rms.map((r) => r > loud * 0.05), keep = [];
  for (let i = 0; i < on.length; i++) { // 말 앞뒤 0.12초는 남김
    let k = false;
    for (let j = Math.max(0, i - 6); j <= Math.min(on.length - 1, i + 6); j++) if (on[j]) { k = true; break; }
    if (k) keep.push(i);
  }
  const n = Math.min(keep.length, Math.floor((maxSec * RATE) / F)), out = new Float32Array(n * F), gain = 0.12 / loud;
  for (let i = 0; i < n; i++) for (let k = 0; k < F; k++) out[i * F + k] = Math.max(-1, Math.min(1, wav[keep[i] * F + k] * gain));
  return out;
}

export class Cloner {
  constructor(ort, sessions) { this.ort = ort; this.s = sessions; }

  /** 음색 지문(256개 값). 긴 음성은 10초씩 나눠 평균 */
  async embed(wav) {
    const step = RATE * 10, sum = new Float32Array(256);
    let n = 0;
    for (let i = 0; i < wav.length; i += step) {
      const part = wav.subarray(i, i + step);
      if (n && part.length < RATE * 3) break;
      const { frames, data } = spectrogram(part);
      const { se } = await this.s.ref_encoder.run({ spec: new this.ort.Tensor('float32', data, [1, frames, BINS]) });
      se.data.forEach((v, k) => { sum[k] += v; });
      n++;
    }
    return sum.map((v) => v / n);
  }

  async convert(wav, from, to, random = Math.random) {
    const { Tensor } = this.ort, { frames: T, data } = spectrogram(wav);
    const spec = new Float32Array(data.length), noise = new Float32Array(192 * T);
    for (let f = 0; f < T; f++) for (let b = 0; b < BINS; b++) spec[b * T + f] = data[f * BINS + b];
    for (let i = 0; i < noise.length; i++) noise[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, random()))) * Math.cos(2 * Math.PI * random());
    const out = await this.s.converter.run({
      spec: new Tensor('float32', spec, [1, BINS, T]), noise: new Tensor('float32', noise, [1, 192, T]),
      src_se: new Tensor('float32', Float32Array.from(from), [1, 256, 1]), tgt_se: new Tensor('float32', Float32Array.from(to), [1, 256, 1]),
    });
    return Float32Array.from(out.wav.data);
  }
}
