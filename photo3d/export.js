// 프레임을 하나씩 그려 MP4로 만듭니다.
// 1순위: WebCodecs(H.264) + mp4-muxer → 빠르고 어디서나 재생되는 MP4
// 2순위: MediaRecorder(실시간 녹화) → 브라우저에 따라 MP4 또는 WebM
import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer.mjs';

const FPS = 30;

async function pickCodec(width, height) {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f', 'avc1.640033']) {
    const config = { codec, width, height, bitrate: 8_000_000, framerate: FPS };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config);
      if (supported) return config;
    } catch { /* 다음 후보 */ }
  }
  return null;
}

/**
 * drawFrame(t): 캔버스에 진행도 t(0~1) 화면을 그리는 함수
 * 결과: { blob, ext, mime }
 */
export async function exportVideo(canvas, drawFrame, seconds, onProgress) {
  const frames = Math.round(seconds * FPS);
  const config = await pickCodec(canvas.width, canvas.height);
  if (config) {
    try { return await encodeMp4(canvas, drawFrame, frames, config, onProgress); }
    catch (e) { console.warn('WebCodecs 실패, 녹화 방식으로 전환', e); }
  }
  return record(canvas, drawFrame, seconds, onProgress);
}

async function encodeMp4(canvas, drawFrame, frames, config, onProgress) {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: canvas.width, height: canvas.height, frameRate: FPS },
    fastStart: 'in-memory',
  });
  let error = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { error = e; },
  });
  encoder.configure(config);
  for (let i = 0; i < frames; i++) {
    if (error) throw error;
    drawFrame(i / frames);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
    encoder.encode(frame, { keyFrame: i % FPS === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    if (i % 3 === 0) { onProgress?.(i / frames); await new Promise((r) => setTimeout(r, 0)); }
  }
  await encoder.flush();
  if (error) throw error;
  encoder.close();
  muxer.finalize();
  onProgress?.(1);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4', mime: 'video/mp4' };
}

function record(canvas, drawFrame, seconds, onProgress) {
  if (!canvas.captureStream || !window.MediaRecorder) throw new Error('이 브라우저는 영상 저장을 지원하지 않아요. 최신 Chrome/Safari를 써 주세요.');
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
    .find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  return new Promise((resolve, reject) => {
    rec.onerror = (e) => reject(e.error || e);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const type = rec.mimeType || mime || 'video/webm';
      resolve({ blob: new Blob(parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', mime: type });
    };
    drawFrame(0);
    rec.start();
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000 / seconds;
      if (t >= 1) { drawFrame(1); setTimeout(() => rec.stop(), 120); onProgress?.(1); return; }
      drawFrame(t);
      onProgress?.(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
