// 문장별 파형 잇기, WAV·SRT 만들기

/** items: [{ wav, text, para }] → { wav, marks: [{ start, end }] (초) } */
export function join(items, rate, gap) {
  const pause = (it) => Math.round(rate * gap * (it.para ? 1.8 : 1)); // 줄이 바뀌면 조금 더 쉼
  let total = 0;
  items.forEach((it, i) => { total += it.wav.length + (i < items.length - 1 ? pause(it) : 0); });
  const wav = new Float32Array(total), marks = [];
  let at = 0;
  items.forEach((it) => {
    wav.set(it.wav, at);
    marks.push({ start: at / rate, end: (at + it.wav.length) / rate });
    at += it.wav.length + pause(it);
  });
  return { wav, marks };
}

// 높이는 그대로 두고 factor배 빠르게 (WSOLA: 파형이 가장 비슷한 자리끼리 겹쳐 이어 붙임)
export function speedUp(x, factor, rate) {
  if (factor < 1.01) return x;
  const H = Math.round(rate * 0.02), W = H * 2, R = Math.round(rate * 0.012); // 겹침 20ms, 찾는 범위 ±12ms
  if (x.length < W * 3) return x;
  const out = new Float32Array(Math.floor(x.length / factor) + W);
  out.set(x.subarray(0, H));
  let prev = 0, n = H;
  for (let k = 1; ; k++) {
    const want = Math.round(k * H * factor), next = prev + H; // next: 끊김 없이 이어질 자리
    if (want + R + W >= x.length || next + H >= x.length) break;
    let best = -Infinity, at = want;
    for (let p = Math.max(0, want - R); p <= want + R; p += 2) {
      let c = 0, e = 1e-9;
      for (let i = 0; i < H; i += 4) { c += x[next + i] * x[p + i]; e += x[p + i] ** 2; }
      const score = c / Math.sqrt(e);
      if (score > best) { best = score; at = p; }
    }
    for (let i = 0; i < H; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / H); out[n + i] = x[next + i] * (1 - w) + x[at + i] * w; }
    n += H; prev = at;
  }
  const tail = x.subarray(prev + H, Math.min(x.length, prev + H + out.length - n)); // 남은 끝부분
  out.set(tail, n);
  return out.slice(0, n + tail.length);
}

export function toWav(wav, rate) {
  const v = new DataView(new ArrayBuffer(44 + wav.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + wav.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, wav.length * 2, true);
  for (let i = 0; i < wav.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, wav[i])) * 32767, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}

const stamp = (s) => {
  const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
export const toSrt = (items, marks) => items.map((it, i) => `${i + 1}\n${stamp(marks[i].start)} --> ${stamp(marks[i].end)}\n${it.text}\n`).join('\n');
