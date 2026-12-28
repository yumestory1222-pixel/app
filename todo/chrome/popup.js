// 할 일 화면은 사이트의 widget.html을 그대로 보여 줌. 이 확장은 창을 띄우는 역할만 함
const side = location.search === '?side', frame = document.getElementById('todo');
const DIARY = new URL('./', frame.src).href;
document.body.classList.toggle('side', side);
frame.onload = () => frame.focus();

document.getElementById('open').onclick = async () => {   // 이미 열려 있으면 그 탭으로
  const tab = (await chrome.tabs.query({ url: `${DIARY}*` }))[0];
  if (tab) { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
  else await chrome.tabs.create({ url: DIARY });
  if (!side) close();
};
let win;
chrome.windows.getCurrent().then((w) => { win = w.id; });
document.getElementById('pin').onclick = () => {          // 누른 바로 그때 열어야 해서 창 번호를 미리 받아 둠
  if (win != null) chrome.sidePanel.open({ windowId: win }).then(() => close());
};
