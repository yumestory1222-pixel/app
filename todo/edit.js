// 스티커 수정 창. 다이어리와 크롬 위젯이 같은 창을 씀
import { fromHM, toHM } from './dates.js';
import { esc } from './book.js';
import { hexOf, PALETTE } from './colors.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const short = (s) => (s.length > 18 ? `${s.slice(0, 18)}…` : s);
export const ALL = [...PALETTE.keys()];
/** 종이 위쪽의 카테고리 탭들. 누르면 그 카테고리만 보임. 맨 왼쪽은 전체 */
export const catPills = (cur) => `<button type="button" class="cat all" data-cat="" aria-pressed="${!cur}">전체</button>` + store.state.cats.map((c) => `<button type="button" class="cat" style="--c:${hexOf(c.color)}" data-cat="${esc(c.name)}" aria-pressed="${c.name === cur}" title="${esc(c.name)}"><span>${esc(c.name)}</span></button>`).join('');
/** 카테고리 탭을 끌어 순서를 바꿈 (마우스: 바로, 손가락: 길게 눌러서). 전체와 + 탭은 제자리. 놓으면 done(이름들) */
export function tabDrag(box, done) {
  let p = null, moved = false;
  const tabs = () => [...box.querySelectorAll('[data-cat]:not(.all)')];
  const mid = (t) => t.offsetLeft + t.offsetWidth / 2;
  const start = () => {
    p.dx = p.x - p.tab.getBoundingClientRect().left;
    p.was = tabs();
    p.on = true;
    p.tab.classList.add('lift');
    try { box.setPointerCapture(p.id); } catch { /* 그 사이 손을 뗀 경우 */ }
    move();
    requestAnimationFrame(edge);
  };
  const move = () => {
    if (!p.tab.isConnected) { p = null; return; }              // 끄는 사이 다른 기기의 내용으로 다시 그려짐
    const { tab } = p, w = tab.offsetWidth, all = tabs(), last = all.at(-1);
    const x = Math.max(all[0].offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - w, p.x - p.dx - box.getBoundingClientRect().left + box.scrollLeft));
    for (let i = all.indexOf(tab); i > 0 && x < mid(all[i - 1]); i--) tab.after(all[i - 1]);   // 잡은 탭 대신 옆 탭을 옮겨 손가락을 놓치지 않게
    for (let i = all.indexOf(tab); i < all.length - 1 && x + w > mid(all[i + 1]); i++) tab.before(all[i + 1]);   // 끄는 쪽 모서리로 재어야 넓은 탭도 좁은 탭을 넘어 맨 끝까지 감
    tab.style.transform = `translateX(${x - tab.offsetLeft}px)`;
  };
  const edge = () => {                           // 탭이 많을 때 양 끝에 대면 옆으로 밀림
    if (!p?.on) return;
    const r = box.getBoundingClientRect(), v = p.x < r.left + 30 ? -6 : p.x > r.right - 60 ? 6 : 0;
    if (v && moved) { box.scrollLeft += v; move(); }
    requestAnimationFrame(edge);
  };
  const end = (commit) => {
    if (!p) return;
    const { tab, was, on, x, x0 } = p;
    clearTimeout(p.timer);
    p = null;
    if (!on) return;
    tab.classList.remove('lift');
    tab.style.transform = '';
    if (!commit) return box.querySelector('.all').after(...was);
    const now = tabs(), same = now.every((t, i) => t === was[i]);
    if (same && Math.abs(x - x0) < 30) { moved = false; tab.click(); }   // 누르다 조금 흔들린 것은 누른 것으로
    moved = true;
    setTimeout(() => { moved = false; });        // 놓은 직후의 클릭은 무시
    if (!same) done(now.map((t) => t.dataset.cat));
  };
  box.addEventListener('pointerdown', (e) => {
    const tab = e.target.closest('[data-cat]:not(.all)');
    if (!tab || e.button || p || !e.isPrimary) return;
    moved = false;
    p = { tab, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, touch: e.pointerType === 'touch', on: false };
    if (p.touch) p.timer = setTimeout(start, 230);
  });
  document.addEventListener('pointermove', (e) => {
    if (!p || e.pointerId !== p.id) return;
    const far = Math.hypot(e.clientX - p.x0, e.clientY - p.y);
    if (p.on) { p.x = e.clientX; moved ||= far > 5; return move(); }
    if (far < (p.touch ? 9 : 5)) return;
    if (p.touch) return end(false);              // 길게 누르기 전에 움직이면 옆으로 밀어 보기
    moved = true;
    start();
    p.x = e.clientX;
    move();
  });
  document.addEventListener('pointerup', (e) => { if (e.pointerId === p?.id) end(true); });
  document.addEventListener('pointercancel', (e) => { if (e.pointerId === p?.id) end(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && p?.on) { e.preventDefault(); end(false); } });
  box.addEventListener('touchmove', (e) => { if (p?.on) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', (e) => { if (p?.touch) e.preventDefault(); });
  box.addEventListener('click', (e) => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
/** 수정 창의 카테고리 목록을 채움. 카테고리로 등록하지 않은 태그가 있으면 그대로 둘 수 있게 함 */
export function fillCats(select, tag = '') {
  const names = store.state.cats.map((c) => c.name);
  select.innerHTML = '<option value="">없음</option>' + names.map((n) => `<option>${esc(n)}</option>`).join('') + (tag && !names.includes(tag) ? `<option value="${esc(tag)}">#${esc(tag)} (등록 안 한 태그)</option>` : '');
  select.value = tag;
}
/** 수정 창에서 색을 고르면 그 색을 쓰는 카테고리로 바꿈. 아무 카테고리도 안 쓰는 색이면 카테고리에서 뺌(등록 안 한 태그는 그대로) */
export function catByColor(select, color) {
  const cur = store.catOf({ tag: select.value });
  if (cur?.color === color) return;
  const next = store.state.cats.find((c) => c.color === color);
  if (next || cur) select.value = next?.name ?? '';
}
/** 수정 창에서 고른 것으로 보일 색: 카테고리에 넣었으면 그 색 */
export const colorBy = (select, color) => store.catOf({ tag: select.value })?.color ?? color;
/** 입력 칸 꼬리: 새 스티커의 색과, 들어갈 카테고리의 이모티콘이나 첫 글자 */
export function paintTail(tag) {
  const c = store.catOf({ tag }), tail = $('writerTail');
  tail.style.setProperty('--c', hexOf(c?.color ?? store.state.settings.color));
  tail.innerHTML = c ? `<span aria-hidden="true">${esc(store.markOf(c))}</span>` : '';
}
/** 모든 색. 카테고리가 쓰는 색에는 그 이모티콘을, 없으면 이름을 보임. 여럿이면 첫 카테고리와 나머지 수 */
export const colorGrid = (cur) => ALL.map((c) => {
  const cats = store.state.cats.filter((x) => x.color === c), by = esc(cats.map((x) => x.name).join(', '));
  return `<button type="button" style="--c:${hexOf(c)}" data-color="${c}" aria-pressed="${c === cur}" aria-label="${PALETTE.get(c).name}${by && `, ${by}에서 쓰는 색`}"${by && ` title="${by}"`}>${by && `<span${cats[0].icon ? ' class="icon"' : ''}>${esc(cats[0].icon || cats[0].name)}${cats[1] ? `<small>+${cats.length - 1}</small>` : ''}</span>`}</button>`;
}).join('');
/** 입력 칸 아래의 자주 쓰는 색과 모든 색을 여는 +. 카테고리가 쓰는 색에는 그 이모티콘이나 이름 첫 글자를 보임 */
export const quickColors = (list, cur) => list.map((c) => {
  const cats = store.state.cats.filter((x) => x.color === c), by = esc(cats.map((x) => x.name).join(', '));
  return `<button type="button" style="--c:${hexOf(c)}" data-color="${c}" aria-pressed="${c === cur}" aria-label="${PALETTE.get(c).name}${by && `, ${by}에서 쓰는 색`}"${by && ` title="${by}"`}>${by && `<span aria-hidden="true">${esc(store.markOf(cats[0]))}</span>`}</button>`;
}).join('') + '<button type="button" class="more" data-palette aria-label="색 모두 보기" title="색 모두 보기">+</button>';
/** 모든 색을 고르는 창. 입력 칸 꼬리나 +를 누르면 열리고, 고르면 pick(색) */
export function palette(pick) {
  const dlg = $('colorDlg'), open = () => {
    $('allColors').innerHTML = colorGrid(store.state.settings.color);
    dlg.showModal();
    $('allColors').querySelector('[aria-pressed=true]').focus();
  };
  $('writerTail').onclick = open;
  const box = $('swatches');
  let at = null;                                 // 고른 원의 자리. 고르면 색 단추를 다시 그리므로 자리로 기억
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-palette]')) return open();
    const b = e.target.closest('[data-color]');
    if (!b) return;
    at = b.getBoundingClientRect();
    box.classList.add('picked');                 // 고른 뒤에는 마우스가 다른 곳에 다녀올 때까지 커지지 않음
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!at || (e.clientX >= at.left && e.clientX <= at.right && e.clientY >= at.top && e.clientY <= at.bottom)) return;
    at = null;
    box.classList.remove('picked');
  });
  $('allColors').onclick = (e) => {
    const b = e.target.closest('[data-color]');
    if (b) { dlg.close(); pick(b.dataset.color); }
  };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
}

const HTML = `
  <dialog id="editDlg" aria-labelledby="editTitle">
    <form id="editForm" method="dialog" autocomplete="off">
      <h2 id="editTitle">스티커 수정</h2>
      <label>할 일<input name="title" required maxlength="300"></label>
      <div class="links bare">
        <label>링크<input name="url" maxlength="2000" inputmode="url" placeholder="주소 붙여넣기 (예: naver.com)"></label>
        <p id="linkMsg" class="err" role="alert"></p>
        <ul id="linkList"></ul>
      </div>
      <label>카테고리<select name="tag"></select></label>
      <div class="swatches grid" id="editColors" role="group" aria-label="스티커 색"></div>
      <div class="two">
        <label>날짜<input name="date" type="date"></label>
        <label>예정 시각<input name="time" type="time"></label>
      </div>
      <div class="two">
        <label>걸리는 시간(분)<input name="dur" type="number" inputmode="numeric" min="1" max="1440"></label>
        <label>반복<select name="repeat"><option value="">없음</option><option value="daily">매일</option><option value="weekdays">평일</option><option value="weekly">매주</option></select></label>
      </div>
      <label>메모<textarea name="note" rows="3" maxlength="20000"></textarea></label>
      <label class="check"><input name="star" type="checkbox">중요한 일 (스택에서는 우선순위 칸)</label>
      <p class="muted" id="editHint"></p>
      <div class="dlgbtns">
        <button type="button" id="delTask" class="danger">삭제</button>
        <button type="button" class="ghost" data-close>취소</button>
        <button type="submit" class="primary">저장</button>
      </div>
    </form>
  </dialog>
  <dialog id="memoDlg" aria-labelledby="memoTitle">
    <form id="memoForm" method="dialog" autocomplete="off">
      <h2 id="memoTitle"></h2>
      <textarea name="text" rows="3" maxlength="20000" placeholder="메모 적기 (칸에는 3줄까지 보여요)" aria-label="메모"></textarea>
      <label>카테고리<select name="tag"></select></label>
      <div class="swatches grid" id="memoColors" role="group" aria-label="메모 색"></div>
      <div class="dlgbtns">
        <button type="button" id="delMemo" class="danger">삭제</button>
        <button type="button" class="ghost" id="tuneMemo" aria-expanded="false">색</button>
        <button type="button" class="ghost" data-close></button>
        <button type="submit" class="primary">저장</button>
      </div>
    </form>
  </dialog>`;
/** 메모 창. id가 없는 것을 주면 비고 칸에 새로 적음. 날짜에 붙인 포스트잇은 화면 가득 펼침 */
function memoEditor(change) {
  const dlg = $('memoDlg'), f = $('memoForm').elements;
  let id = null, color = '';
  const render = () => {
    const c = colorBy(f.tag, color);
    $('memoColors').innerHTML = colorGrid(c);
    dlg.style.setProperty('--c', hexOf(c));
  };
  const tune = (on) => { dlg.classList.toggle('tune', on); $('tuneMemo').setAttribute('aria-expanded', on); };
  $('tuneMemo').onclick = () => tune(!dlg.classList.contains('tune'));
  window.visualViewport?.addEventListener('resize', () => dlg.style.setProperty('--vh', `${visualViewport.height * visualViewport.scale}px`));   // 자판이 올라와도 저장 단추가 보이게
  f.tag.addEventListener('change', render);
  f.text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); $('memoForm').requestSubmit(); } });
  $('memoColors').onclick = (e) => {
    const b = e.target.closest('[data-color]');
    if (b) { color = b.dataset.color; catByColor(f.tag, color); render(); $('memoColors').querySelector(`[data-color=${color}]`).focus(); }
  };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  $('memoForm').onsubmit = (e) => {
    const fields = { title: f.text.value, tag: f.tag.value, color };
    if (!fields.title.trim()) { e.preventDefault(); return f.text.focus(); }
    change(() => {
      const t = id && store.get(id);
      if (t) store.edit(t, { ...t, ...fields }); else if (!id) store.add({ ...fields, cart: true });
    });
  };
  $('delMemo').onclick = () => {
    dlg.close();
    if (store.get(id)) change(() => { const t = store.get(id); store.remove(id); return `“${short(t.title)}” 삭제했어요`; });
  };
  return (t) => {
    id = t.id ?? null;
    color = t.color;
    const big = !!t.date, from = big && [...document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)].map((n) => n.getBoundingClientRect()).find((r) => r.width);
    dlg.classList.toggle('big', big);
    tune(false);
    dlg.style.transformOrigin = from ? `${from.left + from.width / 2 - 10}px ${from.top + from.height / 2 - 10}px` : '';   // 붙어 있던 자리에서 커짐
    dlg.querySelector('[data-close]').textContent = big ? '닫기' : '취소';
    $('memoTitle').textContent = big ? '포스트잇' : id ? '메모 수정' : '메모 적기';
    $('delMemo').hidden = !id;
    f.text.value = t.title;
    fillCats(f.tag, t.tag);
    render();
    dlg.showModal();
    dlg.scrollTop = f.text.scrollTop = 0;
    if (big) dlg.querySelector('[data-close]').focus(); else f.text.focus();   // 읽으려고 펼친 것이면 자판이 뜨지 않게
  };
}

/** 창을 화면에 넣고, 스티커나 메모를 받아 여는 함수를 돌려줌. change(fn): 바꾸고 저장한 뒤 fn이 돌려준 말을 알림 */
export function editor(change) {
  document.body.insertAdjacentHTML('beforeend', HTML);
  const openMemo = memoEditor(change);
  const dlg = $('editDlg'), f = $('editForm').elements;
  let id = null, color = '';
  let links = [];                                // 예전에 이 스티커의 단어에 따로 단 링크. 새로 달지는 않고 보고 지우기만
  const renderColors = () => { $('editColors').innerHTML = colorGrid(colorBy(f.tag, color)); };
  f.tag.addEventListener('change', renderColors);
  const renderLinks = () => {
    $('linkList').innerHTML = links.map((l, i) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.word)}</a><span>${f.title.value.includes(l.word) ? esc(l.url.replace(/^https?:\/\/(www\.)?/, '')) : '할 일에 없는 단어라 저장하면 지워져요'}</span><button type="button" data-unlink="${i}" aria-label="${esc(l.word)} 링크 지우기">×</button></li>`).join('');
  };
  f.title.addEventListener('input', renderLinks);
  f.url.addEventListener('input', () => { $('linkMsg').textContent = ''; });
  $('linkList').onclick = (e) => {
    const b = e.target.closest('[data-unlink]');
    if (b) { links.splice(+b.dataset.unlink, 1); renderLinks(); f.url.focus(); }
  };
  $('editColors').onclick = (e) => {
    const b = e.target.closest('[data-color]');
    if (b) { color = b.dataset.color; catByColor(f.tag, color); renderColors(); $('editColors').querySelector(`[data-color=${color}]`).focus(); }
  };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  $('editForm').onsubmit = (e) => {
    const url = store.urlOf(f.url.value);
    if (f.url.value.trim() && !url) { e.preventDefault(); $('linkMsg').textContent = '주소를 확인해 주세요. 예: naver.com'; return f.url.focus(); }
    if (!f.title.value.trim()) return;
    change(() => {
      const t = store.get(id);
      if (!t) return;                            // 그 사이 다른 곳에서 지운 스티커
      store.edit(t, {
        title: f.title.value, color, date: f.date.value || null, time: fromHM(f.time.value), dur: f.dur.value ? +f.dur.value : null,
        repeat: f.repeat.value, tag: f.tag.value, note: f.note.value, links, url, star: f.star.checked,
      });
    });
  };
  $('delTask').onclick = () => {
    dlg.close();
    if (store.get(id)) change(() => { const t = store.get(id); if (!t) return ''; store.remove(id); return `“${short(t.title)}” 삭제했어요`; });
  };
  return (t) => {
    if (t.memo) return openMemo(t);
    ({ id, color } = t);
    links = [...t.links];
    f.title.value = t.title;
    f.date.value = t.date || '';
    f.time.value = t.time != null ? toHM(t.time) : '';
    f.dur.value = t.dur || '';
    f.repeat.value = t.repeat;
    fillCats(f.tag, t.tag);
    f.note.value = t.note;
    f.star.checked = t.star;
    f.url.value = t.url || '';
    $('editHint').textContent = '날짜를 비우면 Todo 스택으로 돌아가요. 시각, 반복, 완료 표시는 지워져요.';
    $('linkMsg').textContent = '';
    renderColors();
    renderLinks();
    dlg.showModal();
    dlg.scrollTop = 0;
  };
}
