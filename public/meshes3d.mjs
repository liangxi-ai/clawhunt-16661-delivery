import { add, clamp, cross, mix, smooth, sub, unit } from './spline3d.mjs';

// Interleaved vertex: position 3, normal 3, material, occlusion.
export const STRIDE = 8;
export const MAT = { paint: 0, carbon: 1, metal: 2, tail: 3, head: 4, heat: 5, prism: 6, titanium: 7, bar: 8, mine: 9, crimson: 10, gold: 11,
  rail: 12, concrete: 13, stud: 14, lamp: 15 };

export class Geometry {
  data = []; index = [];
  get count() { return this.data.length / STRIDE; }
  vertex(p, n, material, ao = 1) {
    this.data.push(...p, ...n, material, ao);
    return this.count - 1;
  }
  flat(points, material, ao = 1) {
    const n = unit(cross(sub(points[1], points[0]), sub(points[2], points[0])));
    const first = this.count;
    for (const p of points) this.vertex(p, n, material, ao);
    for (let i = 2; i < points.length; i++) this.index.push(first, first + i - 1, first + i);
  }
  /** Joins equally sized rows of vertex indices. */
  skin(rows) {
    for (let r = 1; r < rows.length; r++) {
      for (let i = 1; i < rows[r].length; i++) {
        const [a, b, c, d] = [rows[r - 1][i - 1], rows[r - 1][i], rows[r][i - 1], rows[r][i]];
        this.index.push(a, b, d, a, d, c);
      }
    }
  }
  /** Moves the vertices added by build() with a point and a direction transform. */
  placed(build, point, direction = point) {
    const first = this.data.length;
    build();
    for (let i = first; i < this.data.length; i += STRIDE) {
      const p = point(this.data.slice(i, i + 3)), n = unit(direction(this.data.slice(i + 3, i + 6)));
      this.data.splice(i, 6, ...p, ...n);
    }
  }
  pack() { return { vertices: new Float32Array(this.data), indices: new Uint32Array(this.index) }; }
}

const spin = (v, axis, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle), [a, b] = [(axis + 1) % 3, (axis + 2) % 3], out = [...v];
  out[a] = v[a] * c - v[b] * s;
  out[b] = v[a] * s + v[b] * c;
  return out;
};

/** Revolves a [radius, z] profile around z; repeated points give a crease. */
function lathe(g, profile, material, centre, segments = 28) {
  const rows = [];
  for (let i = 1; i < profile.length; i++) {
    const [r0, z0] = profile[i - 1], [r1, z1] = profile[i];
    const [nr, nz] = unit([z1 - z0, r0 - r1, 0]);
    const ring = (r, z) => Array.from({ length: segments + 1 }, (_, k) => {
      const a = k / segments * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      return g.vertex([centre[0] + x * r, centre[1] + y * r, centre[2] + z], [x * nr, y * nr, nz], material);
    });
    rows.push([ring(r0, z0), ring(r1, z1)]);
  }
  for (const pair of rows) g.skin(pair);
}

/** Extrudes a counter-clockwise xy outline along z with bevelled faces. */
function plate(g, outline, z0, z1, bevel, material) {
  const cx = outline.reduce((n, p) => n + p[0], 0) / outline.length, cy = outline.reduce((n, p) => n + p[1], 0) / outline.length;
  const inner = outline.map(([x, y]) => { const n = Math.hypot(x - cx, y - cy) || 1, k = 1 - bevel / n; return [cx + (x - cx) * k, cy + (y - cy) * k]; });
  const layers = [[inner, z0], [outline, z0 + bevel], [outline, z1 - bevel], [inner, z1]];
  for (let l = 1; l < 4; l++) {
    const [a, za] = layers[l - 1], [b, zb] = layers[l];
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      g.flat([[...a[i], za], [...a[j], za], [...b[j], zb], [...b[i], zb]], material);
    }
  }
  const fan = (points, z, flip) => {
    for (let i = 0; i < points.length; i++) {
      const a = [...points[i], z], b = [...points[(i + 1) % points.length], z], c = [cx, cy, z];
      g.flat(flip ? [c, b, a] : [c, a, b], material);
    }
  };
  fan(inner, z0, true);
  fan(inner, z1, false);
}

export function box(g, [x0, y0, z0], [x1, y1, z1], material, bevel = .02) {
  plate(g, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, bevel, material);
}

// ---- Hover-GT body: smooth-blended volumes, polygonised with surface nets. ----
const blend = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * .25; };
const carve = (a, b, k) => -blend(-a, b, k);
function egg(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k0 * (k0 - 1) / (k1 || 1);
}

function hull(x, y, z) {
  const m = Math.abs(x);
  const lean = Math.cos(.06) * m - Math.sin(.06) * (z + 1.1); // front fenders toe in towards the nose
  const floor = ((m / 1.2) ** 2.6 + (Math.abs(y - .38) / .27) ** 2.6 + (Math.abs(z + .06) / 2.74) ** 2.6) ** (1 / 2.6);
  let d = (floor - 1) * .27;
  d = blend(d, egg(lean, y, z, .88, .42, -1.02, .44, .3, 1.75), .4);
  d = blend(d, egg(m, y, z, .98, .5, 1.02, .5, .4, 1.78), .3);
  d = blend(d, egg(m, y, z, 0, .62, .38, .67, .5, 1.95), .22);
  d = carve(d, egg(m, y, z, 1.42, .42, .02, .3, .17, .95), .16);        // side intake
  d = carve(d, y - .17, .06);                                       // flat floor
  return carve(d, 2.4 - z, .06);                                    // Kamm tail
}

function sculpt(g, field, lo, hi, cell, material) {
  const size = lo.map((n, i) => Math.ceil((hi[i] - n) / cell) + 1), [nx, ny, nz] = size;
  const values = new Float32Array(nx * ny * nz), ids = new Int32Array(nx * ny * nz).fill(-1);
  const key = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    values[key(i, j, k)] = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  }
  const e = .004;
  const corners = Array.from({ length: 8 }, (_, n) => [n & 1, n >> 1 & 1, n >> 2]);
  const edges = corners.flatMap((_, a) => [1, 2, 4].filter(bit => !(a & bit)).map(bit => [a, a | bit]));
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = corners.map(([a, b, c]) => values[key(i + a, j + b, k + c)]);
    const inside = v.filter(n => n < 0).length;
    if (!inside || inside === 8) continue;
    const p = [0, 0, 0];
    let crossings = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      for (let n = 0; n < 3; n++) p[n] += mix(corners[a][n], corners[b][n], t);
      crossings++;
    }
    let q = p.map((n, axis) => lo[axis] + ([i, j, k][axis] + n / crossings) * cell);
    const slope = ([x, y, z]) => unit([field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)]);
    const n = slope(q);
    q = add(q, n, -field(...q));
    let ao = 1;
    for (const h of [.08, .2, .4]) ao -= Math.max(0, h - field(...add(q, n, h))) * .62 / h * .5;
    ids[key(i, j, k)] = g.vertex(q, n, material, clamp(ao, .12));
  }
  const steps = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = values[key(i, j, k)] < 0;
    steps.forEach((s, axis) => {
      if (a === values[key(i + s[0], j + s[1], k + s[2])] < 0) return;
      const u = steps[(axis + 1) % 3], w = steps[(axis + 2) % 3];
      const quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([m, n]) => ids[key(i - u[0] * m - w[0] * n, j - u[1] * m - w[1] * n, k - u[2] * m - w[2] * n)]);
      if (!a) quad.reverse();
      g.index.push(quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]);
    });
  }
}

export const NOZZLES = [[-.5, .44, 2.42], [.5, .44, 2.42]];
export const WINGTIPS = [[-1.3, .62, 2.2], [1.3, .62, 2.2]];

// Undertray with a splitter nose, waisted flanks and an upswept diffuser.
function tray(g) {
  const half = z => z < -1.3 ? 1.24 * Math.sqrt(clamp(1 - ((-1.3 - z) / 1.6) ** 2.3)) : 1.24 + .17 * smooth(-.2, 1.2, z) - .16 * smooth(1.5, 2.5, z);
  const floor = z => .1 + .17 * smooth(1.35, 2.5, z) + .03 * smooth(-1.9, -2.8, z);
  const rows = { top: [], edge: [], bottom: [] };
  for (let i = 0; i <= 44; i++) {
    const z = mix(-2.9, 2.5, i / 44), w = half(z), y = floor(z);
    const strip = (points, normal) => points.map(([x, h]) => g.vertex([x, h, z], normal(x), MAT.carbon, .8));
    rows.top.push(strip([[w, y + .045], [w * .5, y + .08], [-w * .5, y + .08], [-w, y + .045]], () => [0, 1, 0]));
    rows.bottom.push(strip([[-w, y], [0, y - .02], [w, y]], () => [0, -1, 0]));
    rows.edge.push(strip([[w + .012, y], [w + .012, y + .045]], () => [1, .2, 0]));
    rows.edge.at(-1).left = strip([[-w - .012, y + .045], [-w - .012, y]], () => [-1, .2, 0]);
  }
  g.skin(rows.top); g.skin(rows.bottom); g.skin(rows.edge); g.skin(rows.edge.map(r => r.left));
  const w = half(2.5), y = floor(2.5);
  g.flat([[-w, y - .01, 2.5], [w, y - .01, 2.5], [w, y + .08, 2.5], [-w, y + .08, 2.5]], MAT.carbon, .8);
}

export function craft(cell = .046) {
  const g = new Geometry();
  sculpt(g, hull, [-1.72, .04, -2.98], [1.72, 1.32, 2.52], cell, MAT.paint);
  tray(g);
  for (const x of [-.84, -.42, 0, .42, .84]) {
    for (const side of [-1, 1]) {
      const fin = [[1.5, .17], [2.46, .3], [2.46, .15], [1.9, .1]].map(([z, y]) => [x + side * .011, y, z]);
      g.flat(side > 0 ? fin.reverse() : fin, MAT.carbon, .9);
    }
    g.flat([[x - .011, .15, 2.46], [x + .011, .15, 2.46], [x + .011, .3, 2.46], [x - .011, .3, 2.46]], MAT.carbon, .9);
  }

  // One uninterrupted light bar across the tail.
  box(g, [-1.2, .655, 2.385], [1.2, .679, 2.412], MAT.tail, .006);
  for (const [x, y] of NOZZLES) {
    lathe(g, [[.225, -.2], [.225, .02], [.212, .05], [.175, .05], [.155, .02], [.13, -.16]], MAT.metal, [x, y, 2.4]);
    lathe(g, [[.135, -.15], [.0001, -.15]], MAT.heat, [x, y, 2.4]);
    lathe(g, [[.06, -.14], [.05, -.02], [.0001, .03]], MAT.metal, [x, y, 2.4], 16);
  }
  // Slim daytime lights set into the front fenders.
  for (const side of [-1, 1]) {
    g.placed(() => box(g, [-.17, -.012, -.02], [.17, .012, .02], MAT.head, .005),
      p => add(spin(p, 1, side * -.42), [side * .86, .5, -2.4]), n => spin(n, 1, side * -.42));
  }
  return g.pack();
}

function prism() {
  const g = new Geometry(), ring = (r, y, turn) => Array.from({ length: 6 }, (_, i) => {
    const a = (i + turn) * Math.PI / 3;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const layers = [ring(.2, 1.02, 0), ring(.6, .36, 0), ring(.6, -.2, 0), ring(.1, -1.02, 0)];
  for (let l = 1; l < layers.length; l++) for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    g.flat([layers[l - 1][i], layers[l - 1][j], layers[l][j], layers[l][i]], MAT.prism);
  }
  g.flat([...layers[0]].reverse(), MAT.prism);
  g.flat(layers.at(-1), MAT.prism);
  return g.pack();
}

/** Airfoil hoop spanning one lane; the inner lip carries the light bar. */
function arch() {
  const g = new Geometry(), rows = [], lights = [];
  const section = [[-.62, .02], [-.4, .22], [.05, .32], [.5, .24], [.78, .04], [.5, -.06], [-.4, -.06]];
  for (let i = 0; i <= 56; i++) {
    const a = mix(-.12, Math.PI + .12, i / 56), c = Math.cos(a), s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** .62 * 1.92, y = Math.max(-.1, Math.sign(s) * Math.abs(s) ** .62 * 3.05);
    const out = unit([Math.sign(c) * Math.abs(c) ** 1.38 / 1.92, Math.sign(s) * Math.abs(s) ** 1.38 / 3.05, 0]);
    rows.push(section.concat([section[0]]).map(([z, r], k) => {
      const [z0, r0] = section[(k + section.length - 1) % section.length], [z1, r1] = section[(k + 1) % section.length];
      const nz = -(r1 - r0), nr = z1 - z0;
      return g.vertex([x + out[0] * r, y + out[1] * r, z], unit([out[0] * nr, out[1] * nr, nz]), MAT.titanium);
    }));
    lights.push([-.3, .1].map(z => g.vertex([x - out[0] * .07, y - out[1] * .07, z], out.map(n => -n), MAT.bar)));
  }
  g.skin(rows); g.skin(lights);
  const rim = Array.from({ length: rows.length }, (_, i) => {
    const a = mix(-.12, Math.PI + .12, i / 56), c = Math.cos(a), s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** .62 * 1.9, y = Math.max(-.1, Math.sign(s) * Math.abs(s) ** .62 * 3.03);
    return [[1.035, .79], [1.06, .77]].map(([k, z]) => g.vertex([x * k, y * k, z], [0, 0, 1], MAT.bar));
  });
  g.skin(rim);
  return g.pack();
}

function mine() {
  const g = new Geometry();
  const hex = r => Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * r, Math.sin(i * Math.PI / 3) * r]);
  const layers = [[1.3, .02, 9], [1.3, .14, 9], [1.16, .22, 9], [1.02, .235, 9], [1.02, .3, 10], [.98, .3, 9], [.72, .46, 9], [.44, .48, 9], [.44, .4, 10], [.0001, .4, 10]];
  for (let l = 1; l < layers.length; l++) {
    const [r0, y0] = layers[l - 1], [r1, y1, material] = layers[l], a = hex(r0), b = hex(r1);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      g.flat([[a[i][0], y0, a[i][1]], [b[i][0], y1, b[i][1]], [b[j][0], y1, b[j][1]], [a[j][0], y0, a[j][1]]], material);
    }
  }
  for (let i = 0; i < 3; i++) {
    const angle = (i * 2 + .5) * Math.PI / 3;
    g.placed(() => box(g, [.62, .2, -.16], [1.2, .44, .16], MAT.mine, .05), p => spin(p, 1, angle));
  }
  return g.pack();
}

function chevron() {
  const g = new Geometry();
  for (const [lift, scale] of [[0, 1], [.62, .66]]) {
    for (const side of [-1, 1]) {
      const wing = [[0, -.42], [.5, -.12], [1.32, .56], [1.2, .62], [.42, .28], [0, .06]].map(([x, y]) => [x * scale * side, y * scale + lift]);
      if (side < 0) wing.reverse();
      plate(g, wing, -.15 * scale, .15 * scale, .055 * scale, MAT.gold);
    }
  }
  return g.pack();
}

export const models = cell => ({ craft: craft(cell), star: prism(), ring: arch(), storm: mine(), crown: chevron() });
