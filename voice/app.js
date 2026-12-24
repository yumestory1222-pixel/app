import { LANGS, splitScript } from './text.js';
import { join, toWav, toSrt } from './audio.js';

// 높낮이는 실제로 합성해 잰 기본 주파수 기준
const VOICES = [
  ['F2', '여성 1', '높은 톤'], ['F1', '여성 2', '중간 톤'], ['F4', '여성 3', '중간 톤'], ['F3', '여성 4', '낮은 톤'], ['F5', '여성 5', '아주 낮은'],
  ['M1', '남성 1', '높은 톤'], ['M2', '남성 2', '중간 톤'], ['M4', '남성 3', '중간 톤'], ['M3', '남성 4', '낮은 톤'], ['M5', '남성 5', '아주 낮은'],
];
// 기본 목소리를 다듬은 캐릭터 목소리. pitch: 높이 배수, pace: 말 빠르기 배수   ← 추가는 여기에
const CHARACTERS = [
  { id: 'beast', name: '야수', desc: '낮고 진중한 남자', base: 'M5', pitch: 0.82, pace: 0.92 },
];
const SAMPLE = '안녕하세요. 저는 대본을 읽어 드리는 AI 목소리입니다.\n\n글을 여기에 붙여 넣고 아래 버튼을 눌러 보세요. 문장마다 따로 만들어서, 어색한 문장만 다시 만들 수도 있어요!';

const el = Object.fromEntries([...document.querySelectorAll('[id]')].map((n) => [n.id, n]));
const saved = JSON.parse(localStorage.getItem('voice') || '{}');
const mine = loadMine(); // 올린 목소리 [{ id, name, seconds, f0, base, se }]
const state = { voice: 'F1', items: [], marks: [], wav: null, rate: 44100, running: false, stop: false, url: null, mp3: null };
const made = new Map(); // 같은 문장·설정은 다시 만들지 않음 (키 → 파형)

// ---- 여러 코어 쓰기(헤더 추가용 서비스 워커). 첫 방문이면 준비되자마자 한 번만 새로고침 ----
if (!window.crossOriginIsolated && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').then(async (reg) => {
    await navigator.serviceWorker.ready;
    if (sessionStorage.getItem('voice-reloaded')) return;
    const sw = reg.active;
    if (sw?.state === 'activating') await new Promise((r) => sw.addEventListener('statechange', r, { once: true }));
    if (state.running || state.items.length) return; // 이미 쓰는 중이면 방해하지 않음
    save();
    sessionStorage.setItem('voice-reloaded', '1');
    location.reload();
  }).catch((e) => console.warn('서비스 워커를 쓸 수 없어 코어 1개로 동작', e));
}

// ---- 워커 ----
let worker, seq = 0;
const waiting = new Map();
function startWorker() {
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { el.busyText.textContent = data.got < data.total ? 'AI 모델 받는 중…' : 'AI 준비 중…'; el.busySub.textContent = `${mb(data.got)} / ${mb(data.total)}MB · 처음 한 번만`; bar(data.got / data.total); return; }
    if (data.type === 'step') { onStep?.(data.p); return; }
    const w = waiting.get(data.id); waiting.delete(data.id);
    if (data.type === 'done') w?.resolve(data); else w?.reject(new Error(data.message));
  };
  worker.onerror = (e) => { // 메모리 부족 등으로 워커가 죽으면 새로 띄움
    e.preventDefault?.();
    for (const w of waiting.values()) w.reject(new Error(e.message || '음성 엔진이 멈췄어요'));
    waiting.clear(); worker.terminate(); startWorker();
  };
}
startWorker();
let onStep = null;
const call = (type, data) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); worker.postMessage({ type, id, ...data }); });
const mb = (n) => Math.round(n / 1e6);

// ---- 설정 ----
el.lang.innerHTML = LANGS.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
el.voices.innerHTML = VOICES.map(([id, name, tone]) => `<button class="voice" role="radio" data-id="${id}">${name}<small>${tone}</small></button>`).join('')
  + CHARACTERS.map((c) => `<button class="voice wide" role="radio" data-id="${c.id}">${c.name}<small>${c.desc}</small></button>`).join('');
el.script.value = saved.script ?? SAMPLE;
for (const k of ['speed', 'gap', 'steps', 'model', 'lang']) if (saved[k]) { el[k].value = saved[k]; if (!el[k].value) el[k].selectedIndex = 0; }
renderMine();
pickVoice(VOICES.some((v) => v[0] === saved.voice) || CHARACTERS.some((c) => c.id === saved.voice) || mine.some((m) => m.id === saved.voice) ? saved.voice : 'F1');

function save() {
  const s = { script: el.script.value, voice: state.voice };
  for (const k of ['speed', 'gap', 'steps', 'model', 'lang']) s[k] = el[k].value;
  try { localStorage.setItem('voice', JSON.stringify(s)); } catch { /* 저장 공간이 없어도 동작은 계속 */ }
}
function pickVoice(id) {
  state.voice = id;
  for (const b of document.querySelectorAll('.voice')) { const on = b.dataset.id === id; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); }
}
function refresh() {
  el.speedVal.textContent = `${Number(el.speed.value).toFixed(2)}배`;
  el.gapVal.textContent = `${Number(el.gap.value).toFixed(2)}초`;
  const list = splitScript(el.script.value, el.lang.value);
  const chars = list.reduce((a, s) => a + s.text.length, 0);
  const perSec = ['ko', 'ja'].includes(el.lang.value) ? 6.5 : 14;
  const sec = Math.round(chars / perSec / el.speed.value + Math.max(0, list.length - 1) * el.gap.value);
  el.count.textContent = list.length ? `${chars}자 · ${list.length}문장 · 약 ${time(sec)}` : '';
}
const time = (s) => (s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`);
refresh();

el.voices.addEventListener('click', (e) => { const b = e.target.closest('.voice'); if (b) { pickVoice(b.dataset.id); save(); } });
for (const k of ['script', 'speed', 'gap', 'steps', 'model', 'lang']) el[k].addEventListener('input', () => { refresh(); save(); });
el.gap.addEventListener('change', () => { if (state.items.length && !state.running) build(true); }); // 쉼은 다시 합성할 필요 없음
el.btnClear.addEventListener('click', () => { el.script.value = ''; refresh(); save(); el.script.focus(); });

// ---- 올린 목소리 ----
function loadMine() { try { return JSON.parse(localStorage.getItem('voice-mine')) || []; } catch { return []; } }
function saveMine() { try { localStorage.setItem('voice-mine', JSON.stringify(mine)); } catch { toast('저장 공간이 없어 이 목소리는 창을 닫으면 사라져요.'); } }
function renderMine() {
  el.mine.replaceChildren(...mine.map((m) => {
    const row = document.createElement('div'); row.className = 'my';
    const b = document.createElement('button'); b.className = 'voice'; b.dataset.id = m.id;
    b.setAttribute('role', 'radio');
    const name = document.createElement('span'); name.textContent = m.name;
    const info = document.createElement('small'); info.textContent = `올린 음성 ${Math.round(m.seconds)}초로 만듦`;
    b.append(name, info);
    b.onclick = () => { pickVoice(m.id); save(); };
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '삭제'; del.setAttribute('aria-label', `${m.name} 삭제`);
    del.onclick = () => {
      if (state.running || !confirm(`'${m.name}' 목소리를 지울까요?`)) return;
      mine.splice(mine.indexOf(m), 1); saveMine(); renderMine();
      pickVoice(state.voice === m.id ? 'F1' : state.voice); save();
    };
    row.append(b, del);
    return row;
  }));
}
el.btnAdd.onclick = () => { if (state.running) return; el.agree.checked = false; el.btnPick.disabled = true; el.consent.showModal(); };
el.agree.onchange = () => { el.btnPick.disabled = !el.agree.checked; };
el.btnPick.onclick = () => { el.file.value = ''; el.file.click(); };
el.file.onchange = () => { const f = el.file.files[0]; el.consent.close(); if (f) enroll(f); };

async function decode(file) { // 어떤 형식이든 22.05kHz 모노로. 앞 3분만 씀
  const RATE = 22050;
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  const wav = new Float32Array(Math.min(audio.length, RATE * 180));
  for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let i = 0; i < wav.length; i++) wav[i] += d[i] / audio.numberOfChannels; }
  return wav;
}

async function enroll(file) {
  if (file.size > 300e6) { toast('파일이 너무 커요. 말하는 부분만 잘라서 올려 주세요.'); return; }
  state.running = true; el.btnMake.disabled = true; el.btnAdd.disabled = true;
  el.busy.hidden = false; el.busyText.textContent = '올린 음성 듣는 중…'; el.busySub.textContent = ''; bar(0);
  let msg;
  try {
    let wav;
    try { wav = await decode(file); } catch { throw new Error('decode'); }
    const r = await call('enroll', { wav });
    if (r.problem === 'short') msg = `말소리가 ${Math.floor(r.seconds)}초뿐이에요. 5초 이상(10~40초 추천) 말하는 음성을 올려 주세요.`;
    else if (r.problem) msg = '사람 목소리를 찾지 못했어요. 배경 음악 없이 말하는 음성을 올려 주세요.';
    else {
      const m = { id: `my-${Date.now()}`, name: file.name.replace(/\.[^.]+$/, '').slice(0, 30) || '내 목소리', seconds: r.seconds, f0: r.f0, base: r.base, se: r.se };
      mine.push(m); saveMine(); renderMine(); pickVoice(m.id); save();
      msg = '목소리를 추가했어요. 이제 "목소리 만들기"를 눌러 보세요.';
    }
  } catch (e) { console.error(e); msg = e.message === 'decode' ? '이 파일의 소리를 읽을 수 없어요. MP3, M4A, WAV로 올려 주세요.' : explain(e); }
  state.running = false; el.btnMake.disabled = false; el.btnAdd.disabled = false; el.busy.hidden = true;
  toast(msg, 6000);
}

// ---- 만들기 ----
const voiceName = (s) => (s.clone ? s.clone.name : s.tone ? s.tone.name : VOICES.find((v) => v[0] === s.voice)[1]);
const picked = () => { const c = CHARACTERS.find((v) => v.id === state.voice); if (c) return { voice: c.base, tone: c }; const m = mine.find((v) => v.id === state.voice); return m ? { voice: m.base, clone: m } : { voice: state.voice }; };
const settings = () => ({ model: el.model.value, ...picked(), lang: el.lang.value, steps: Number(el.steps.value), speed: Number(el.speed.value) * 1.05 });
const keyOf = (text, s) => JSON.stringify([text, { ...s, clone: s.clone?.id }]);

el.btnMake.addEventListener('click', () => {
  if (state.running) { state.stop = true; el.btnMake.disabled = true; el.btnMake.textContent = '멈추는 중…'; return; }
  const list = splitScript(el.script.value, el.lang.value);
  if (!list.length) { toast('먼저 읽을 글을 넣어 주세요.'); el.script.focus(); return; }
  const s = settings();
  run(list.map((it) => ({ ...it, s, key: keyOf(it.text, s) })));
});

async function run(list, resumeAt = 0) {
  state.running = true; state.stop = false;
  el.player.pause();
  el.btnMake.textContent = '멈추기'; el.btnMake.classList.add('stop');
  el.result.inert = true;
  el.busy.hidden = false; el.busySub.textContent = ''; bar(0);
  const todo = list.filter((it) => !made.has(it.key)).length;
  let n = 0, wake = null, failed = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* 없어도 됨 */ }
  try {
    for (const it of list) {
      if (state.stop) break;
      if (!made.has(it.key)) {
        const show = (p) => { el.busyText.textContent = '목소리 만드는 중…'; el.busySub.textContent = todo > 1 ? `${n + 1} / ${todo} 문장` : ''; bar((n + p) / todo); };
        if (n) show(0); else el.busyText.textContent = 'AI 준비 중…';
        onStep = show;
        const r = await call('speak', { text: it.text, ...it.s });
        state.rate = r.rate;
        made.set(it.key, r.wav || new Float32Array(0));
        n++;
      }
      it.wav = made.get(it.key);
    }
  } catch (e) { console.error(e); failed = e; }
  onStep = null; wake?.release?.().catch(() => {});
  const ready = list.filter((it) => it.wav?.length);
  if (ready.length) { state.items = ready; prune(ready); build(false, resumeAt); }
  state.running = false;
  el.busy.hidden = true; el.result.inert = false;
  el.btnMake.disabled = false; el.btnMake.classList.remove('stop'); el.btnMake.textContent = '목소리 만들기';
  if (failed) toast(explain(failed), 8000);
  else if (state.stop && ready.length < list.length) toast('멈췄어요. 만들어진 문장까지만 들려 드려요.');
  else if (!ready.length) toast('읽을 수 있는 글자가 없어요.');
}

function prune(keep) { // 오래된 파형은 버려 메모리를 아낌 (지금 결과는 유지)
  const k = new Set(keep.map((i) => i.key));
  for (const key of made.keys()) { if (made.size <= 300) break; if (!k.has(key)) made.delete(key); }
}

function explain(e) {
  const m = e.message || '';
  if (/memory|alloc|멈췄/i.test(m)) return '메모리가 부족해요. 다른 탭·앱을 닫고 다시 해 보세요.';
  if (/fetch|network|HTTP|연결|import/i.test(m)) return `AI 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. (${m})`;
  return `만들지 못했어요: ${m}`;
}

// ---- 결과 ----
function build(keepPosition = false, startLine = 0) {
  const { wav, marks } = join(state.items, state.rate, Number(el.gap.value));
  Object.assign(state, { wav, marks, mp3: null });
  const line = keepPosition ? Math.max(0, lineAt(el.player.currentTime)) : startLine;
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(toWav(wav, state.rate));
  el.player.src = state.url;
  if (line) el.player.currentTime = marks[line].start;
  el.resultInfo.textContent = `${voiceName(state.items[0].s)} · ${time(Math.round(wav.length / state.rate))}`;
  el.lines.replaceChildren(...state.items.map((it, i) => {
    const li = document.createElement('li');
    const say = document.createElement('button'); say.className = 'say'; say.textContent = it.text;
    say.onclick = () => { el.player.currentTime = state.marks[i].start; el.player.play(); };
    const redo = document.createElement('button'); redo.className = 'redo'; redo.textContent = '↻';
    redo.title = '이 문장만 다시 만들기'; redo.setAttribute('aria-label', `다시 만들기: ${it.text}`);
    redo.onclick = () => remake(i);
    li.append(say, redo);
    return li;
  }));
  const first = el.result.hidden;
  el.result.hidden = false;
  mark();
  if (first) el.result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function remake(i) {
  if (state.running) return;
  const items = state.items.map((it) => ({ ...it }));
  const { key } = items[i], old = made.get(key);
  made.delete(key);
  await run(items, i);
  if (!made.has(key)) { made.set(key, old); items.forEach((it) => { it.wav = made.get(it.key) ?? it.wav; }); state.items = items.filter((it) => it.wav?.length); build(false, i); } // 실패하면 원래 것 유지
}

const lineAt = (t) => { let i = state.marks.length - 1; while (i > 0 && state.marks[i].start > t + 0.02) i--; return i; };
function mark() {
  const i = lineAt(el.player.currentTime);
  [...el.lines.children].forEach((li, k) => li.classList.toggle('on', k === i && !el.player.ended && (el.player.currentTime > 0 || !el.player.paused)));
}
for (const ev of ['timeupdate', 'seeked', 'play', 'ended']) el.player.addEventListener(ev, mark);

// ---- 저장 ----
const baseName = () => (state.items[0].text.replace(/[\\/:*?"<>|.#%\n]/g, '').trim().slice(0, 20).trim() || 'voice');
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const getMp3 = async () => (state.mp3 ??= (await call('mp3', { wav: state.wav, rate: state.rate })).blob);
async function withButton(b, fn) {
  const label = b.textContent;
  b.disabled = true; b.textContent = '만드는 중…';
  try { await fn(); } catch (e) { if (e.name !== 'AbortError') { console.error(e); toast(`저장하지 못했어요: ${e.message}`); } }
  b.disabled = false; b.textContent = label;
}
el.btnMp3.onclick = () => withButton(el.btnMp3, async () => download(await getMp3(), `${baseName()}.mp3`));
el.btnWav.onclick = () => download(toWav(state.wav, state.rate), `${baseName()}.wav`);
el.btnSrt.onclick = () => download(new Blob(['\ufeff', toSrt(state.items, state.marks)], { type: 'application/x-subrip' }), `${baseName()}.srt`);
el.btnShare.hidden = !navigator.canShare?.({ files: [new File(['x'], 'a.mp3', { type: 'audio/mpeg' })] });
el.btnShare.onclick = () => withButton(el.btnShare, async () => {
  const files = [new File([await getMp3()], `${baseName()}.mp3`, { type: 'audio/mpeg' })];
  try { await navigator.share({ files }); }
  catch (e) { if (e.name === 'NotAllowedError') toast('준비됐어요. 공유를 한 번 더 눌러 주세요.'); else throw e; } // MP3를 만드는 동안 누름 권한이 끝난 경우
});

// ---- 공통 ----
function bar(p) { el.busyBar.style.width = `${Math.round(p * 100)}%`; }
let toastTimer;
function toast(msg, ms = 4000) {
  el.toast.textContent = msg; el.toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms);
}
