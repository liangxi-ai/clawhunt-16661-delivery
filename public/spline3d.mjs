// World space: +x is the ocean, -x the mountains, the road runs towards -z.
// The coast repeats every PERIOD metres of z, so one baked mesh serves forever.
export const SPEED = 52;
export const LANE_WIDTH = 4.4;
export const ROAD_HALF = LANE_WIDTH * 2.5 + 1.2;
export const STEP = 80;
export const POINTS = 64;
export const PERIOD = STEP * POINTS;
export const START = 240;

const TAU = Math.PI * 2;
export const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, n) => { const k = clamp((n - a) / (b - a)); return k * k * (3 - 2 * k); };
export const wrap = (n, size) => ((n % size) + size) % size;

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = a => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const lerp3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

// Every harmonic divides the period, which keeps the loop seamless.
const control = i => {
  const a = TAU * i / POINTS;
  return [
    58 * Math.sin(a * 4 + .4) + 34 * Math.sin(a * 7 + 2.1) + 9 * Math.sin(a * 11),
    19 + 6.5 * Math.sin(a * 5 + 1) + 2.8 * Math.sin(a * 9 + .5),
    -i * STEP
  ];
};

function catmull(u) {
  const i = Math.floor(u), t = u - i;
  const [a, b, c, d] = [control(i - 1), control(i), control(i + 1), control(i + 2)];
  return a.map((_, n) => .5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t
    + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t));
}

const FINE = 40;
const path = Array.from({ length: POINTS * FINE + 1 }, (_, i) => catmull(i / FINE));
const lengths = [0];
for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + Math.hypot(...sub(path[i], path[i - 1])));
export const LENGTH = lengths.at(-1);

const at = i => {
  const n = path.length - 1, p = path[wrap(i, n)];
  return [p[0], p[1], p[2] - Math.floor(i / n) * PERIOD];
};
const headings = path.map((_, i) => { const d = sub(at(i + 1), at(i - 1)); return Math.atan2(d[0], -d[2]); });
const bends = path.map((_, i) => {
  let sum = 0;
  for (let k = -12; k <= 12; k++) {
    const n = path.length - 1, a = wrap(i + k, n);
    sum += (headings[wrap(a + 1, n)] - headings[wrap(a - 1, n)]) / (2 * STEP / FINE);
  }
  return sum / 25;
});
const frames = path.map((p, i) => {
  const forward = unit(sub(at(i + 1), at(i - 1)));
  const flat = unit(cross(forward, [0, 1, 0]));
  const level = cross(flat, forward), bank = clamp(bends[i] * 27, -.13, .13);
  return {
    p, forward, bend: bends[i], bank,
    right: unit(add(flat.map(n => n * Math.cos(bank)), level, -Math.sin(bank))),
    up: unit(add(level.map(n => n * Math.cos(bank)), flat, Math.sin(bank)))
  };
});

/** Centre-line frame at arc length s; s is unbounded in both directions. */
export function frame(s) {
  const turn = Math.floor(s / LENGTH), local = s - turn * LENGTH;
  let i = Math.min(path.length - 2, Math.floor(local / LENGTH * (path.length - 1)));
  while (lengths[i] > local) i--;
  while (i < path.length - 2 && lengths[i + 1] <= local) i++;
  const a = frames[i], b = frames[i + 1], k = (local - lengths[i]) / (lengths[i + 1] - lengths[i]);
  const p = lerp3(a.p, b.p, k);
  p[2] -= turn * PERIOD;
  return { p, forward: unit(lerp3(a.forward, b.forward, k)), right: unit(lerp3(a.right, b.right, k)),
    up: unit(lerp3(a.up, b.up, k)), bend: mix(a.bend, b.bend, k), bank: mix(a.bank, b.bank, k) };
}

export const lateral = lane => (lane - 2) * LANE_WIDTH;
export const distance = time => START + time / 1000 * SPEED;

export function place(s, side, height = 0) {
  const f = frame(s);
  return { ...f, p: add(add(f.p, f.right, side), f.up, height) };
}

/** Road frame at a baked row; Z is metres along -z inside one period. */
export function row(Z) {
  const x = wrap(Z, PERIOD) / STEP * FINE, i = Math.floor(x), k = x - i, a = frames[i], b = frames[i + 1];
  const p = lerp3(a.p, b.p, k);
  p[2] = -Z;
  return { p, right: unit(lerp3(a.right, b.right, k)), up: unit(lerp3(a.up, b.up, k)), forward: unit(lerp3(a.forward, b.forward, k)),
    bank: mix(a.bank, b.bank, k), s: mix(lengths[i], lengths[i + 1], k) + Math.floor(Z / PERIOD) * LENGTH };
}

export const hash = (x, y = 0) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
function noise(x, z, cells) {
  const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
  const h = (a, b) => hash(a, wrap(b, cells));
  return mix(mix(h(i, j), h(i + 1, j), u), mix(h(i, j + 1), h(i + 1, j + 1), u), v);
}
export function ridges(x, Z, size) {
  let sum = 0, level = .55, cells = Math.round(PERIOD / size);
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(noise(x * cells / PERIOD + o * 17, Z * cells / PERIOD, cells) * 2 - 1);
    sum += n * n * level;
    level *= .48; cells *= 2;
  }
  return sum;
}

export const BRIDGES = [[980, 1420], [2820, 3240], [4260, 4560]];
export function bridge(Z) {
  const n = wrap(Z, PERIOD);
  return Math.max(...BRIDGES.map(([a, b]) => smooth(a - 40, a + 30, n) * (1 - smooth(b - 30, b + 40, n))));
}

/** Ground height, d metres towards the ocean from the centre line. */
export function ground(d, Z, road = row(Z)) {
  const base = road.p[1] - Math.tan(road.bank) * clamp(d, -16, 16) - .55;
  const span = bridge(Z);
  let y;
  if (d > 0) {
    const width = 16 + 34 * noise(3.3, Z / 128, PERIOD / 128);
    const out = smooth(14, 14 + width, d);
    y = mix(base, -7, out) + (ridges(d, Z, 40) - .45) * 7 * Math.sin(Math.PI * clamp((d - 14) / width));
  } else {
    const out = -d - 17, rise = Math.max(0, out);
    const slope = rise * .34 * smooth(0, 60, rise) + 210 * smooth(60, 900, rise);
    y = base + slope * (.35 + ridges(d, Z, 420) * 1.05) + (ridges(d, Z, 64) - .4) * 9 * smooth(4, 60, rise);
  }
  return mix(y, -8 + (ridges(d, Z, 64) - .5) * 4, span * (1 - smooth(110, 330, -d)));
}

/** Critically damped follower, stable for any frame time. */
export function spring(state, target, stiffness, dt) {
  const w = stiffness, x = state.x - target, e = Math.exp(-w * dt), n = (state.v + w * x) * dt;
  state.v = (state.v - w * n) * e;
  state.x = target + (x + n) * e;
  return state.x;
}

export function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
}

/** Camera basis from an eye, a target and a roll around the view axis. */
export function look(eye, target, roll = 0) {
  const forward = unit(sub(target, eye)), flat = unit(cross(forward, [0, 1, 0])), level = cross(flat, forward);
  const c = Math.cos(roll), s = Math.sin(roll);
  return { eye, forward, right: add(flat.map(n => n * c), level, s), up: add(level.map(n => n * c), flat, -s) };
}
