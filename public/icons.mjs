export const HUES = { star: '#8dffc4', ring: '#35e4ff', crown: '#ffc24a', storm: '#ff4d7d' };

export function trace(c, points, closed = true) {
  c.beginPath();
  points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  if (closed) c.closePath();
}

// Layered strokes read as neon at a fraction of the cost of canvas shadowBlur.
export function neon(c, color, width, core = '#fff') {
  const alpha = c.globalAlpha;
  for (const [scale, level, paint] of [[4.5, .13, color], [2.4, .3, color], [1, 1, color], [.38, .9, core]]) {
    c.globalAlpha = alpha * level;
    c.strokeStyle = paint;
    c.lineWidth = width * scale;
    c.stroke();
  }
  c.globalAlpha = alpha;
}

const hexagon = r => Array.from({ length: 6 }, (_, i) => {
  const a = Math.PI / 6 + i * Math.PI / 3;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

function crystal(c, t, phase) {
  const w = .62 * (.86 + .14 * Math.cos(t / 260 + phase));
  trace(c, [[0, -1.15], [w, -.3], [0, 1.1], [-w, -.3]]);
  c.fillStyle = '#0c5b52';
  c.fill();
  trace(c, [[0, -1.15], [0, 1.1], [-w, -.3]]);
  c.fillStyle = '#c9ffe4';
  c.fill();
  trace(c, [[0, -1.15], [w, -.3], [0, -.05]]);
  c.fillStyle = '#54e8a4';
  c.fill();
  trace(c, [[0, -1.15], [w, -.3], [0, 1.1], [-w, -.3]]);
  neon(c, HUES.star, .11);
}

function warpRing(c, t) {
  c.beginPath();
  c.arc(0, 0, .95, 0, Math.PI * 2);
  neon(c, HUES.ring, .2);
  const spin = t / 420;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.arc(0, 0, .64, spin + i * 2.1, spin + i * 2.1 + 1.1);
    c.strokeStyle = '#a5f4ff';
    c.lineWidth = .09;
    c.stroke();
  }
  for (const y of [.02, .36]) {
    trace(c, [[-.3, y], [0, y - .34], [.3, y]], false);
    c.strokeStyle = '#fff';
    c.lineWidth = .14;
    c.stroke();
  }
}

function mine(c, t) {
  c.save();
  c.rotate(t / 900);
  for (let i = 0; i < 6; i++) {
    c.rotate(Math.PI / 3);
    trace(c, [[-.2, -.62], [0, -1.2], [.2, -.62]]);
    c.fillStyle = '#ff9db7';
    c.fill();
  }
  c.restore();
  c.beginPath();
  c.arc(0, 0, .74, 0, Math.PI * 2);
  c.fillStyle = '#2a0720';
  c.fill();
  neon(c, HUES.storm, .13);
  trace(c, [[.14, -.5], [-.28, .08], [-.02, .08], [-.14, .5], [.28, -.1], [.02, -.1]]);
  c.fillStyle = '#fff';
  c.fill();
}

export function crownMark(c) {
  trace(c, [[-.62, .4], [-.72, -.32], [-.32, .02], [0, -.52], [.32, .02], [.72, -.32], [.62, .4]]);
  c.fillStyle = '#ffd777';
  c.fill();
  c.strokeStyle = '#fff4cf';
  c.lineWidth = .08;
  c.stroke();
}

function crown(c, t) {
  trace(c, hexagon(1.22));
  c.fillStyle = '#2b1905';
  c.fill();
  neon(c, HUES.crown, .13 + .02 * Math.sin(t / 180));
  crownMark(c);
}

const shapes = { star: crystal, ring: warpRing, storm: mine, crown };

export function icon(c, kind, x, y, r, t) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  c.lineJoin = c.lineCap = 'round';
  shapes[kind](c, t, x);
  c.restore();
}
