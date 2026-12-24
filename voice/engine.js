// Supertonic 3 음성 합성. 글자 → 길이 예측 → 음성 잠재값을 여러 단계로 다듬기 → 파형(44.1kHz).
// ort(onnxruntime)를 밖에서 받으므로 브라우저 워커와 Node 양쪽에서 돌릴 수 있습니다.
import { prepare } from './text.js';

export class Engine {
  constructor(ort, sessions, cfg, indexer) {
    this.ort = ort; this.s = sessions; this.cfg = cfg; this.indexer = indexer;
    this.sampleRate = cfg.ae.sample_rate;
  }

  makeStyle(json) {
    const t = (o) => new this.ort.Tensor('float32', Float32Array.from(o.data.flat(Infinity)), o.dims);
    return { ttl: t(json.style_ttl), dp: t(json.style_dp) };
  }

  /** 문장 하나 → Float32Array 파형 (앞뒤 침묵은 잘라 냄). 읽을 글자가 없으면 null */
  async speak(text, { lang = 'ko', style, steps = 8, speed = 1.05, random = Math.random, onStep } = {}) {
    const { Tensor } = this.ort;
    const body = prepare(text, lang);
    if (!/[\p{L}\p{N}]/u.test(body)) return null;
    const tagged = `<${lang}>${body}</${lang}>`;
    // 모델이 모르는 글자는 빼고 번호로 바꿈
    const ids = [];
    for (let i = 0; i < tagged.length; i++) { const id = this.indexer[tagged.charCodeAt(i)] ?? -1; if (id >= 0) ids.push(BigInt(id)); }
    const text_ids = new Tensor('int64', BigInt64Array.from(ids), [1, ids.length]);
    const text_mask = new Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length]);

    const { duration } = await this.s.duration_predictor.run({ text_ids, style_dp: style.dp, text_mask });
    const samples = Math.floor((duration.data[0] / speed) * this.sampleRate);
    const { text_emb } = await this.s.text_encoder.run({ text_ids, style_ttl: style.ttl, text_mask });

    const { base_chunk_size } = this.cfg.ae, { chunk_compress_factor: k, latent_dim } = this.cfg.ttl;
    const len = Math.ceil(samples / (base_chunk_size * k)), dim = latent_dim * k;
    let x = new Float32Array(dim * len);
    for (let i = 0; i < x.length; i++) x[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, random()))) * Math.cos(2 * Math.PI * random());
    const latent_mask = new Tensor('float32', new Float32Array(len).fill(1), [1, 1, len]);
    const total_step = new Tensor('float32', new Float32Array([steps]), [1]);
    for (let i = 0; i < steps; i++) {
      const out = await this.s.vector_estimator.run({
        noisy_latent: new Tensor('float32', x, [1, dim, len]), text_emb, style_ttl: style.ttl, latent_mask, text_mask,
        current_step: new Tensor('float32', new Float32Array([i]), [1]), total_step,
      });
      x = Float32Array.from(out.denoised_latent.data);
      onStep?.((i + 1) / (steps + 1));
    }
    const { wav_tts } = await this.s.vocoder.run({ latent: new Tensor('float32', x, [1, dim, len]) });
    const wav = Float32Array.from(wav_tts.data.subarray(0, samples));
    if (!wav.every(Number.isFinite)) throw new Error('음성 계산 결과가 올바르지 않아요');
    return trim(wav, this.sampleRate);
  }
}

// 앞뒤 침묵을 잘라 문장 사이 쉼을 정확히 맞출 수 있게 함
export function trim(wav, rate, threshold = 0.006) {
  let a = 0, b = wav.length - 1;
  while (a < b && Math.abs(wav[a]) < threshold) a++;
  while (b > a && Math.abs(wav[b]) < threshold) b--;
  const out = wav.slice(Math.max(0, a - Math.round(rate * 0.04)), Math.min(wav.length, b + Math.round(rate * 0.08)));
  const fade = Math.min(out.length >> 1, Math.round(rate * 0.008)); // 딱 소리 방지
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[out.length - 1 - i] *= i / fade; }
  return out;
}
