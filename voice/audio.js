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
