import { BRIDGES, PERIOD, ROAD_HALF, add, bridge, cross, dot, ground, hash, mix, row, sub, unit, wrap } from './spline3d.mjs';
import { KIND } from './surfaces.mjs';

export const CHUNK = 160;
// Interleaved vertex: position 3, normal 3, road offset + distance, kind.
export const WORLD_STRIDE = 9;

class Mesh {
  data = [];
  chunks = Array.from({ length: PERIOD / CHUNK }, () => []);
  vertex(p, n, a, b, kind) { return this.data.push(...p, ...n, a, b, kind) / WORLD_STRIDE - 1; }
  quad(Z, a, b, c, d) { this.chunks[Math.floor(wrap(Z, PERIOD) / CHUNK)].push(a, b, d, a, d, c); }
  face(Z, points, kind) {
    const n = unit(cross(sub(points[1], points[0]), sub(points[2], points[0])));
    const [a, b, c, d] = points.map(p => this.vertex(p, n, 1, 0, kind));
    this.quad(Z, a, b, d, c);
  }
  /** Sweeps a [side, height] section along the road between two rows. */
  sweep(section, kind, step, from = 0, to = PERIOD) {
    const normals = section.map((_, i) => {
      const a = section[Math.max(0, i - 1)], b = section[Math.min(section.length - 1, i + 1)];
      return unit([a[1] - b[1], b[0] - a[0], 0]);
    });
    let last;
    for (let Z = from; Z <= to; Z += step) {
      const { p, right, up, s } = row(Z);
      const now = section.map(([x, y], i) => this.vertex(add(add(p, right, x), up, y),
        add(right.map(n => n * normals[i][0]), up, normals[i][1]), x, s, kind));
      if (last) for (let i = 1; i < now.length; i++) this.quad(Z - step, last[i - 1], last[i], now[i - 1], now[i]);
      last = now;
    }
  }
  /** Tapered beam through points; size gives [width across, depth along]. */
  beam(Z, points, sizes, axis, kind) {
    let last;
    points.forEach((p, i) => {
      const along = unit(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
      const side = unit(cross(along, axis)), [w, d] = sizes[i];
      const ring = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => add(add(p, side, x / 2), axis, z / 2));
      if (last) for (let k = 0; k < 4; k++) this.face(Z, [last[k], last[(k + 1) % 4], ring[(k + 1) % 4], ring[k]], kind);
      last = ring;
    });
    this.face(Z, last, kind);
  }
}

const COLUMNS = [-1700, -1300, -1020, -820, -670, -550, -450, -370, -300, -245, -200, -162, -132, -107, -87, -71, -58, -47, -38, -31, -25, -20.5, -17, -14.5,
  0, 14.5, 17.5, 21, 25, 30, 36, 43, 52, 66];

function terrain(mesh) {
  const step = 10, rows = PERIOD / step, grid = [];
  for (let r = 0; r <= rows; r++) {
    const road = row(r * step);
    grid.push(COLUMNS.map(d => [road.p[0] + d, ground(d, r * step, road), -r * step]));
  }
  const ids = grid.map((points, r) => points.map((p, c) => {
    const before = grid[r ? r - 1 : rows - 1][c], after = grid[r < rows ? r + 1 : 1][c];
    const dz = [after[0] - before[0], after[1] - before[1], -2 * step];
    const dx = sub(points[Math.min(points.length - 1, c + 1)], points[Math.max(0, c - 1)]);
    return mesh.vertex(p, unit(cross(dx, dz)).map((n, _, all) => all[1] < 0 ? -n : n), 0, 0, KIND.land);
  }));
  for (let r = 0; r < rows; r++) for (let c = 1; c < COLUMNS.length; c++) {
    mesh.quad(r * step, ids[r][c - 1], ids[r][c], ids[r + 1][c - 1], ids[r + 1][c]);
  }
}

function highway(mesh) {
  const w = ROAD_HALF;
  mesh.sweep([-w, -8, -4, 0, 4, 8, w].map(x => [x, 0]), KIND.road, 4);
  for (const side of [-1, 1]) {
    const x = n => side * (w + n);
    const facing = points => side > 0 ? points : points.reverse();
    // Low cast kerb, then a doubled aluminium W-beam with a round handrail above it.
    mesh.sweep(facing([[x(0), 0], [x(.02), .16], [x(.42), .16], [x(.46), -1.3]]), KIND.concrete, 4);
    mesh.sweep(facing([[x(.2), .86], [x(.13), .8], [x(.21), .7], [x(.21), .64], [x(.13), .54], [x(.2), .47]]), KIND.rail, 4);
    mesh.sweep(facing([[x(.2), 1.06], [x(.14), 1.1], [x(.2), 1.15], [x(.27), 1.1], [x(.2), 1.06]]), KIND.rail, 4);
    for (let Z = 0; Z < PERIOD; Z += 4) {
      const { p, right, up, forward } = row(Z), foot = add(p, right, x(.3));
      mesh.beam(Z, [add(foot, up, .1), add(foot, up, 1.08)], [[.09, .12], [.07, .1]], forward, KIND.rail);
    }
  }
}

function spans(mesh) {
  for (const [from, to] of BRIDGES) {
    mesh.sweep([[ROAD_HALF + .46, -.3], [ROAD_HALF + .3, -1.5], [5, -2.6], [-5, -2.6], [-ROAD_HALF - .3, -1.5], [-ROAD_HALF - .46, -.3]], KIND.concrete, 10, from - 40, to + 40);
    for (let Z = from; Z <= to; Z += 44) {
      const { p, right, up, forward } = row(Z), level = [0, 1, 0];
      // Piers down to the water.
      for (const x of [-6, 6]) {
        const head = add(add(p, right, x), up, -2.4);
        mesh.beam(Z, [[head[0], -9, head[2]], head], [[3, 2.2], [2, 1.6]], forward, KIND.concrete);
      }
      // One tapered rib rises on the landward side and cantilevers over every lane.
      const curve = [], sizes = [];
      for (let i = 0; i <= 16; i++) {
        const k = i / 16, a = Math.min(1, k / .62) * Math.PI * .5, reach = Math.max(0, (k - .62) / .38);
        const x = -ROAD_HALF - 2.7 + (1 - Math.cos(a)) * 7 + reach * 12.5, y = -1.5 + Math.sin(a) * 12.6 + reach * .9;
        curve.push(add(add(p, right, x), level, y));
        sizes.push([mix(1.7, .34, k ** .8), mix(2, .8, k)]);
      }
      mesh.beam(Z, curve, sizes, forward, KIND.concrete);
      const lamp = curve.slice(8, 16).map((q, i) => add(q, level, -sizes[i + 8][0] / 2 - .05));
      mesh.beam(Z, lamp, lamp.map(() => [.05, .16]), forward, KIND.lamp);
    }
  }
}

function posts(mesh) {
  for (let Z = 32; Z < PERIOD; Z += 64) {
    if (bridge(Z) > .02) continue;
    const { p, right, forward } = row(Z), up = [0, 1, 0];
    const at = (x, y) => add(add(p, right, x), up, y);
    const w = -ROAD_HALF - 1.1;
    mesh.beam(Z, [at(w, -1), at(w + .1, 5.6), at(w + .5, 7.1), at(w + 1.5, 7.9), at(w + 4.6, 8.3)],
      [[.26, .3], [.2, .24], [.17, .22], [.14, .2], [.07, .3]], forward, KIND.rail);
    mesh.beam(Z, [at(w + 2.7, 7.97), at(w + 4.5, 8.2)], [[.05, .2], [.05, .2]], forward, KIND.lamp);
  }
}

function blob(mesh, Z, centre, rx, ry, seed) {
  const rows = 7, ring = 11, ids = [];
  for (let j = 0; j <= rows; j++) {
    const b = j / rows * Math.PI;
    ids.push(Array.from({ length: ring + 1 }, (_, i) => {
      const a = i % ring / ring * Math.PI * 2, bump = .8 + .4 * hash(seed + i % ring * 3.1, j * 1.7);
      const n = [Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)];
      const p = [centre[0] + n[0] * rx * bump, centre[1] + n[1] * ry * bump * (n[1] < 0 ? .55 : 1), centre[2] + n[2] * rx * bump];
      return mesh.vertex(p, unit([n[0] / rx + (bump - 1) * .1, n[1] / ry, n[2] / rx]), .5 + .5 * n[1], 0, KIND.leaf);
    }));
  }
  for (let j = 1; j <= rows; j++) for (let i = 1; i <= ring; i++) mesh.quad(Z, ids[j - 1][i - 1], ids[j - 1][i], ids[j][i - 1], ids[j][i]);
}

/** Umbrella pines on the slope and low scrub along both verges. */
function planting(mesh) {
  for (let i = 0; i < 300; i++) {
    const Z = hash(i, 1) * PERIOD, d = -19 - 90 * hash(i, 2) ** 1.8;
    if (bridge(Z) > .01) continue;
    const road = row(Z), foot = [road.p[0] + d, ground(d, Z, road) - .4, -Z], tall = 5.5 + 5 * hash(i, 3);
    const lean = [hash(i, 4) - .3, 0, hash(i, 5) - .5], head = add(add(foot, [0, 1, 0], tall), lean, 1.4);
    mesh.beam(Z, [foot, add(add(foot, [0, 1, 0], tall * .55), lean, .3), head], [[.5, .5], [.34, .34], [.2, .2]], [0, 0, 1], KIND.bark);
    for (let k = 0; k < 4; k++) {
      const a = k * 2.2 + i, spread = k ? 1.9 : 0;
      blob(mesh, Z, add(head, [Math.cos(a) * spread, k * .22, Math.sin(a) * spread]), 2 + hash(i, k + 6), 1 + .5 * hash(i, k + 11), i * 7 + k);
    }
  }
  for (let i = 0; i < 900; i++) {
    const Z = hash(i, 21) * PERIOD, side = hash(i, 22) < .45 ? 1 : -1, d = side * (15.6 + 9 * hash(i, 23) ** 2);
    if (bridge(Z) > .01) continue;
    const road = row(Z), size = .5 + .8 * hash(i, 24);
    blob(mesh, Z, [road.p[0] + d, ground(d, Z, road) + size * .15, -Z], size * 1.3, size * .8, i);
  }
}

export function bake() {
  const mesh = new Mesh();
  terrain(mesh); highway(mesh); spans(mesh); posts(mesh); planting(mesh);
  const vertices = new Float32Array(mesh.data), indices = new Uint32Array(mesh.chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  const chunks = mesh.chunks.map((list, i) => {
    indices.set(list, offset);
    const chunk = { first: offset, count: list.length, centre: row((i + .5) * CHUNK).p };
    offset += list.length;
    return chunk;
  });
  return { vertices, indices, chunks };
}

/** Yields chunk copies in front of the camera, nearest first. */
export function* visible(chunks, eye, forward, reach = 3000) {
  const first = Math.floor(-eye[2] / CHUNK) - 2;
  for (let i = first; i < first + Math.ceil(reach / CHUNK); i++) {
    const turn = Math.floor(i / chunks.length), chunk = chunks[i - turn * chunks.length];
    const middle = add(chunk.centre, [0, 0, 1], -turn * PERIOD);
    if (dot(sub(middle, eye), forward) > -CHUNK * 2) yield { chunk, shift: -turn * PERIOD };
  }
}
