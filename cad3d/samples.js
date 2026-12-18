// 시험용 예시 그림 (캔버스로 직접 그림)
export function drawSample(name) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const fns = { bracket, flange, shaft };
  const settings = fns[name](c, g);
  return { canvas: c, settings };
}

function setup(c, g, w, h, bg = '#fff') {
  c.width = w; c.height = h;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#111'; g.fillStyle = '#111';
  g.lineCap = 'round'; g.lineJoin = 'round';
}
function dimH(g, x0, x1, y, yFrom, text) {
  g.save(); g.lineWidth = 1.2; g.strokeStyle = '#333'; g.fillStyle = '#333';
  g.beginPath(); g.moveTo(x0, yFrom + 10 * Math.sign(y - yFrom)); g.lineTo(x0, y + 8 * Math.sign(y - yFrom));
  g.moveTo(x1, yFrom + 10 * Math.sign(y - yFrom)); g.lineTo(x1, y + 8 * Math.sign(y - yFrom));
  g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  arrow(g, x0, y, 1, 0); arrow(g, x1, y, -1, 0);
  g.font = '22px sans-serif'; g.textAlign = 'center'; g.fillText(text, (x0 + x1) / 2, y - 8);
  g.restore();
}
function dimV(g, y0, y1, x, xFrom, text) {
  g.save(); g.lineWidth = 1.2; g.strokeStyle = '#333'; g.fillStyle = '#333';
  const s = Math.sign(x - xFrom);
  g.beginPath(); g.moveTo(xFrom + 10 * s, y0); g.lineTo(x + 8 * s, y0); g.moveTo(xFrom + 10 * s, y1); g.lineTo(x + 8 * s, y1);
  g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
  arrow(g, x, y0, 0, 1); arrow(g, x, y1, 0, -1);
  g.save(); g.translate(x - 10, (y0 + y1) / 2); g.rotate(-Math.PI / 2); g.font = '22px sans-serif'; g.textAlign = 'center'; g.fillText(text, 0, 0); g.restore();
  g.restore();
}
function arrow(g, x, y, dx, dy) {
  g.beginPath(); g.moveTo(x, y);
  g.lineTo(x + dx * 14 - dy * 4, y + dy * 14 + dx * 4); g.lineTo(x + dx * 14 + dy * 4, y + dy * 14 - dx * 4); g.closePath(); g.fill();
}
function centerCross(g, x, y, r) {
  g.save(); g.lineWidth = 1; g.strokeStyle = '#555'; g.setLineDash([16, 6, 3, 6]);
  g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke(); g.restore();
}

// 1) L자 브래킷 평면도 (1 mm = 5 px)
function bracket(c, g) {
  setup(c, g, 1000, 760);
  const k = 5, ox = 150, oy = 120;
  const P = (x, y) => [ox + x * k, oy + (100 - y) * k];  // mm → px (y 위쪽)
  g.lineWidth = 3;
  // 외곽: 120 x 100, 오른쪽 위를 70 x 50 만큼 잘라낸 L자 + 바깥 모서리 R10
  g.beginPath();
  g.moveTo(...P(0, 0)); g.lineTo(...P(110, 0));
  g.arcTo(...P(120, 0), ...P(120, 10), 10 * k);
  g.lineTo(...P(120, 50)); g.lineTo(...P(50, 50)); g.lineTo(...P(50, 100)); g.lineTo(...P(0, 100)); g.closePath(); g.stroke();
  // 구멍 Ø16 두 개, Ø10 하나
  for (const [x, y, d] of [[25, 25, 16], [95, 25, 16], [25, 80, 10]]) {
    g.beginPath(); g.arc(...P(x, y), d / 2 * k, 0, Math.PI * 2); g.stroke();
    centerCross(g, ...P(x, y), (d / 2 + 5) * k);
  }
  // 장공(슬롯) 30 x 10
  g.beginPath();
  g.moveTo(...P(55, 20)); g.lineTo(...P(75, 20)); g.arc(...P(75, 25), 5 * k, Math.PI / 2, -Math.PI / 2, true);
  g.lineTo(...P(55, 30)); g.arc(...P(55, 25), 5 * k, -Math.PI / 2, Math.PI / 2, true); g.stroke();
  dimH(g, ...[P(0, 0)[0], P(120, 0)[0]], P(0, -14)[1], P(0, 0)[1], '120');
  dimV(g, P(0, 100)[1], P(0, 0)[1], P(-14, 0)[0], P(0, 0)[0], '100');
  g.font = 'bold 26px sans-serif'; g.fillText('BRACKET  t=6  SS400', 560, 700);
  return { mode: 'extrude', kind: 'auto', invert: false, refAxis: 'w', refLen: 120, thickness: 6, circles: true, snap: true };
}

// 2) 플랜지 (원판 + 볼트 구멍 6개 + 가운데 구멍)
function flange(c, g) {
  setup(c, g, 900, 900);
  const cx = 450, cy = 450, k = 4; // Ø150 → 600 px
  g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, 75 * k, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(cx, cy, 25 * k, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    g.beginPath(); g.arc(cx + 52 * k * Math.cos(a), cy + 52 * k * Math.sin(a), 7 * k, 0, Math.PI * 2); g.stroke();
  }
  // 피치원(일점쇄선)
  g.save(); g.lineWidth = 1; g.setLineDash([22, 10, 3, 10]); g.strokeStyle = '#555';
  g.beginPath(); g.arc(cx, cy, 52 * k, 0, Math.PI * 2); g.stroke(); g.restore();
  centerCross(g, cx, cy, 80 * k);
  g.font = '22px sans-serif'; g.fillText('6-Ø14 PCD104', 40, 60); g.fillText('Ø150', 40, 90);
  return { mode: 'extrude', kind: 'auto', invert: false, refAxis: 'w', refLen: 150, thickness: 12, circles: true, snap: true };
}

// 3) 계단 축 실루엣(옆모습, 사진처럼 채워진 모양)
function shaft(c, g) {
  setup(c, g, 1100, 500, '#e9e6df');
  const k = 6, ox = 70, cy = 250; // 길이 160 mm → 960 px
  // (축 방향 위치 mm, 반지름 mm) 윗변
  const top = [[0, 12], [2, 14], [40, 14], [40, 20], [90, 20], [90, 17], [140, 17], [140, 10], [158, 10], [160, 8]];
  const pts = [[0, 0], ...top, [160, 0]];
  const grad = g.createLinearGradient(0, cy - 120, 0, cy + 120);
  grad.addColorStop(0, '#5b6470'); grad.addColorStop(0.45, '#2b3038'); grad.addColorStop(1, '#40464f');
  g.fillStyle = grad;
  g.beginPath();
  for (const [u, r] of pts) g.lineTo(ox + u * k, cy - r * k);
  for (const [u, r] of pts.slice().reverse()) g.lineTo(ox + u * k, cy + r * k);
  g.closePath(); g.fill();
  return { mode: 'revolve', kind: 'auto', invert: false, axisDir: 'h', axisLen: 160, boreD: 0, snap: true };
}
