// 스티커를 끄는 동안 나타나는 휴지통. 넓은 화면은 책을 가리지 않게 위, 휴대폰과 위젯은 아래. 다이어리와 크롬 위젯이 같이 씀
document.body.insertAdjacentHTML('beforeend', '<div class="trash" aria-hidden="true"><svg viewBox="0 0 24 24"><path class="lid" d="M4 7h16M9.5 7V4.5h5V7"/><path d="m6.5 7 1 12.5h9l1-12.5M10.2 10.8v5.5M13.8 10.8v5.5"/></svg><span>휴지통</span></div>');
const el = document.querySelector('.trash');
addEventListener('scroll', () => document.documentElement.style.setProperty('--sy', `${scrollY}px`), { passive: true });   // 넓은 화면에서 맨 위로 따라오게
let ready = false;                               // 휴지통 자리에 있던 스티커를 집자마자 놓아도 지워지지 않게, 밖에 한 번 나와야 켜짐
/** 손끝(마우스)이 휴지통 위인지 보고 표시까지 바꿈 */
export function overTrash(x, y) {
  const r = el.getBoundingClientRect(), up = r.top < innerHeight / 2;   // 화면 끝까지 밀어 넣어도 휴지통으로 침
  const inside = x > r.left - 10 && x < r.right + 10 && (up ? y < r.bottom + 10 : y > r.top - 10);
  if (!inside) ready = true;
  const on = inside && ready;
  document.body.classList.toggle('trashing', on);
  return on;
}
export function closeTrash() { ready = false; document.body.classList.remove('trashing'); }
