// PC·휴대폰 연동. 할 일은 늘 이 브라우저(localStorage)에 먼저 저장하고, 바뀐 것만 구글 Firebase와 주고받습니다.
import { CONFIG } from './firebase-config.js';
import * as store from './store.js';
import { cleanItem, itemsOf, merge, stateOf } from './sync-core.js';

const META_KEY = 'todo-stack-sync-v1';           // {on, uid, email, cursor: 여기까지 받음, base: 마지막으로 맞춘 값들}
export const available = !!CONFIG;
export let status = { kind: 'off', email: '' };  // off | wait | ok | offline | login | error
let fb = null, auth = null, db = null, loading = null;
let hooks = { changed() {}, status() {}, busy: () => false };
let uid = null, stop = null, ready = false, release = null, timer = 0, retry = 0;
let queue = [];
const inflight = new Map();                      // 보냈지만 아직 확인 안 된 것: 이름 → json (지움은 null)

function meta() {
  try { const m = JSON.parse(localStorage.getItem(META_KEY)); if (m && typeof m === 'object') return { base: {}, cursor: 0, ...m }; } catch { /* 처음부터 다시 맞춤 */ }
  return { on: false, uid: null, email: '', cursor: 0, base: {} };
}
function saveMeta(m) { try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* 다음에 다시 받음 */ } }
function say(kind, text = '') { status = { kind, text, email: meta().email }; hooks.status(status); }

/** Firebase는 연동을 쓸 때만 받음. 로그인 창은 누른 순간 바로 떠야 막히지 않으므로 미리 불러 둠 */
export function prepare() {
  loading ??= import('./firebase.js').then((m) => {
    fb = m;
    const app = fb.initializeApp(CONFIG);
    auth = fb.getAuth(app);
    auth.languageCode = 'ko';
    db = fb.getFirestore(app);
    if (CONFIG.emulator) { fb.connectAuthEmulator(auth, CONFIG.emulator.auth, { disableWarnings: true }); fb.connectFirestoreEmulator(db, 'localhost', CONFIG.emulator.db); }
    fb.onAuthStateChanged(auth, onUser);
  }).catch((e) => { loading = null; throw e; });
  return loading;
}
export function start(h) {
  hooks = { ...hooks, ...h };
  if (!available) return;
  addEventListener('todo-saved', later);
  addEventListener('storage', (e) => {
    if (e.key === store.STORE_KEY || e.key === null) later();
    if (e.key === META_KEY && meta().on && !loading) boot();   // 다른 탭에서 로그인함
  });
  addEventListener('online', () => { if (uid && release && !stop) listen(); });
  if (meta().on) boot();
}
function boot() {
  say('wait');
  prepare().catch(() => { say('offline'); setTimeout(() => { if (meta().on && !loading) boot(); }, 30000); });
}
export async function login() {
  const provider = new fb.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await fb.signInWithPopup(auth, provider);
}
export async function logout() {
  saveMeta({ ...meta(), on: false });
  await fb.signOut(auth);
}

function onUser(user) {
  quit();
  uid = user?.uid ?? null;
  const m = meta();
  if (!user) return say(m.on ? 'login' : 'off');
  // 다른 계정이면 처음부터: 이 기기의 할 일과 그 계정의 할 일을 합침
  saveMeta({ ...(m.uid === user.uid ? m : { cursor: 0, base: {} }), on: true, uid: user.uid, email: user.email || '' });
  say('wait');
  // 탭을 여러 개 열어도 한 탭만 주고받음. 나머지는 localStorage로 바로 바뀜
  const me = user.uid;
  const lead = () => new Promise((done) => { if (uid !== me) return done(); release = done; listen(); });
  if (!navigator.locks) return void lead();
  navigator.locks.request('todo-stack-sync', { ifAvailable: true }, (lock) => (lock ? lead() : (say('ok'), null)))
    .then(() => { if (uid === me && !release) navigator.locks.request('todo-stack-sync', lead); });
}
function quit() {
  stop?.(); stop = null;
  ready = false;
  queue = [];
  inflight.clear();
  clearTimeout(retry);
  release?.(); release = null;
}
const has = () => localStorage.getItem(store.STORE_KEY) !== null;

function listen() {
  stop?.();
  ready = false;
  const m = meta();
  if (!has()) { m.base = {}; m.cursor = 0; saveMeta(m); }     // 할 일만 지워진 경우 "모두 지움"으로 보내지 않고 다시 받음
  const items = fb.collection(db, 'users', uid, 'items');
  const from = fb.Timestamp.fromMillis(Math.max(0, m.cursor - 300000));       // 조금 겹치게 받아 빠뜨리지 않음
  stop = fb.onSnapshot(fb.query(items, fb.where('at', '>', from)), { includeMetadataChanges: true }, (snap) => {
    for (const c of snap.docChanges({ includeMetadataChanges: true })) if (c.type !== 'removed' && !c.doc.metadata.hasPendingWrites && !c.doc.metadata.fromCache) queue.push(c.doc);
    if (!snap.metadata.fromCache) ready = true;
    say(!snap.metadata.fromCache ? 'ok' : navigator.onLine ? 'wait' : 'offline');
    work();
  }, fail);
}
function fail(e) {
  stop = null;
  ready = false;
  say('error', e.code === 'permission-denied' ? '이 구글 계정으로는 연동할 수 없어요. 다른 계정인지, Firebase 규칙에 적은 주소가 맞는지 확인해 주세요.'
    : e.code === 'resource-exhausted' ? '오늘 무료 한도를 다 써서 연동을 멈췄어요. 할 일은 이 기기에 그대로 저장돼요.' : '연동하지 못했어요. 잠시 뒤 다시 해 볼게요.');
  clearTimeout(retry);
  retry = setTimeout(() => { if (uid && release) listen(); }, 60000);
}
function later() { clearTimeout(timer); timer = setTimeout(work, 60); }
/** 받은 것을 합치고, 바뀐 것을 보냄 */
function work() {
  if (!uid || !release || !stop) return;
  if (!has() && Object.keys(meta().base).length) return listen();
  if (queue.length) {
    if (hooks.busy()) { clearTimeout(timer); timer = setTimeout(work, 400); return; }   // 끄는 중에는 화면을 바꾸지 않음
    pull(queue.splice(0));
  }
  if (ready) push();
}
function pull(docs) {
  const m = meta();
  store.load();
  const items = itemsOf(store.state), before = JSON.stringify(stateOf(items));
  for (const d of docs) {
    const key = d.id, { v, del, at } = d.data(), theirs = del ? null : cleanItem(key, v);
    const mine = inflight.has(key) && inflight.get(key) === (del ? null : v);   // 이 기기가 보낸 것이 확인됨: 그 뒤에 고치거나 지운 것이 이김
    inflight.delete(key);
    if (theirs === undefined) continue;
    const base = mine ? theirs : m.base[key] ? JSON.parse(m.base[key]) : null;
    const out = merge(key, base, items.get(key) ?? null, theirs);
    if (out) items.set(key, out); else items.delete(key);
    if (theirs) m.base[key] = JSON.stringify(theirs); else delete m.base[key];
    m.cursor = Math.max(m.cursor, at?.toMillis() ?? 0);
  }
  const next = stateOf(items);
  if (JSON.stringify(next) !== before) {
    store.replace(next);
    if (!store.save()) return say('error', '이 브라우저에 저장하지 못했어요.');   // base를 안 바꿔 다음에 다시 합침
    hooks.changed();
  }
  saveMeta(m);
}
function push() {
  const { base } = meta(), out = [];
  store.load();
  const items = itemsOf(store.state);
  for (const [key, v] of items) {
    const json = JSON.stringify(v);
    if (base[key] !== json && inflight.get(key) !== json) out.push([key, json, false]);
  }
  for (const key of new Set([...Object.keys(base), ...inflight.keys()])) if (!items.has(key) && inflight.get(key) !== null) out.push([key, inflight.get(key) ?? base[key], true]);
  for (let i = 0; i < out.length; i += 400) {
    const part = out.slice(i, i + 400), batch = fb.writeBatch(db);
    for (const [key, v, del] of part) {
      inflight.set(key, del ? null : v);
      batch.set(fb.doc(db, 'users', uid, 'items', key), { v, del, at: fb.serverTimestamp() });
    }
    batch.commit().catch((e) => { part.forEach(([key]) => inflight.delete(key)); if (release) { stop?.(); fail(e); } });
  }
}
