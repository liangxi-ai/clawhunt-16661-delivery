import { MAT, STRIDE, models } from './meshes3d.mjs';
import { LANE_WIDTH, ROAD_HALF, dot, mix, place, sub, unit } from './spline3d.mjs';

const SUN = unit([.491, .085, -.867]);
const LIT = { [MAT.tail]: [255, 86, 40], [MAT.head]: [255, 244, 224], [MAT.heat]: [255, 176, 96], [MAT.bar]: [255, 236, 206], [MAT.crimson]: [214, 48, 40] };
const SOLID = { [MAT.carbon]: [26, 27, 30], [MAT.metal]: [120, 116, 110], [MAT.prism]: [226, 132, 34], [MAT.titanium]: [128, 128, 130],
  [MAT.mine]: [58, 57, 60], [MAT.gold]: [206, 152, 72] };
const css = c => `rgb(${c.map(n => Math.round(Math.min(255, n))).join(' ')})`;
const display = c => c.map(n => 255 * n ** (1 / 2.2));

/** Software fallback: the same spline, camera and meshes, painted back to front without a GPU. */
export function sketch(canvas) {
  const c = canvas.getContext('2d'), shapes = models(.2);
  let w, h, camera, focal;

  function project(p) {
    const d = sub(p, camera.eye), z = dot(d, camera.forward);
    if (z < .4) return null;
    return [w / 2 * (1 + camera.shift[0]) + dot(d, camera.right) * focal / z, h / 2 * (1 - camera.shift[1]) - dot(d, camera.up) * focal / z, z];
  }
  function polygon(points, fill, seal = false) {
    if (points.some(p => !p)) return;
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    // Hairline in the same colour hides antialiasing cracks between facets.
    if (seal) { c.strokeStyle = fill; c.lineWidth = 1; c.stroke(); }
  }
  function fade(y0, y1, stops) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
    return g;
  }

  function backdrop() {
    const flat = unit([camera.forward[0], 0, camera.forward[2]]);
    const horizon = h / 2 * (1 - camera.shift[1]) - dot(flat, camera.up) / dot(flat, camera.forward) * focal;
    c.fillStyle = fade(0, Math.max(1, horizon), ['#39434d', '#8d8478', '#e0b07a']);
    c.fillRect(0, 0, w, horizon);
    c.fillStyle = fade(horizon, h, ['#c39a70', '#3d4a50', '#1d2a30']);
    c.fillRect(0, horizon, w, h - horizon);
    const sun = project(camera.eye.map((n, i) => n + SUN[i] * 1000));
    if (sun) {
      c.beginPath();
      c.arc(sun[0], sun[1], h * .022, 0, Math.PI * 2);
      c.fillStyle = '#fff0d2';
      c.fill();
    }
  }

  function road(s) {
    const rows = [];
    for (let n = 0; n < 60; n++) rows.push(s - 14 + n * mix(3, 12, n / 60));
    const across = (z, sides) => sides.map(([x, y]) => project(place(z, x, y).p));
    for (let n = rows.length - 1; n > 0; n--) {
      const far = n / rows.length, tone = [mix(38, 150, far ** 3), mix(40, 124, far ** 3), mix(44, 98, far ** 3)];
      const strip = (a, b, color) => {
        const near = across(rows[n - 1], [a, b]), back = across(rows[n], [a, b]);
        polygon([near[0], near[1], back[1], back[0]], color);
      };
      strip([-120, 30], [-ROAD_HALF, -.6], css([mix(62, 150, far ** 2), mix(54, 126, far ** 2), mix(38, 104, far ** 2)]));
      const near = across(rows[n - 1], [[-ROAD_HALF, 0], [ROAD_HALF, 0]]), back = across(rows[n], [[-ROAD_HALF, 0], [ROAD_HALF, 0]]);
      polygon([near[0], near[1], back[1], back[0]], css(tone), true);
      for (const side of [-1, 1]) {
        strip([side * LANE_WIDTH * 2.5 - .09, .01], [side * LANE_WIDTH * 2.5 + .09, .01], '#cfc6b6');
        strip([side * (ROAD_HALF + .2), .45], [side * (ROAD_HALF + .2), .9], '#a9a49c');
      }
    }
    for (let z = Math.ceil((s - 6) / 12) * 12; z < s + 170; z += 12) {
      for (let lane = -1.5; lane <= 1.5; lane++) {
        const x = lane * LANE_WIDTH, near = across(z, [[x - .07, .01], [x + .07, .01]]), far = across(z + 4, [[x - .07, .01], [x + .07, .01]]);
        polygon([near[0], near[1], far[1], far[0]], '#b9b1a3');
      }
    }
  }

  function shade(object, material, n, p) {
    if (LIT[material]) return LIT[material];
    let base = SOLID[material];
    if (material === MAT.paint) {
      const [x, y, z] = p.map(Math.abs), along = (p[2] + .02) / (p[2] < 0 ? 1.12 : 1.42);
      const glass = y > .74 && x < .6 * Math.sqrt(Math.max(0, 1 - along * along));
      base = glass ? [30, 34, 40] : display(x < .33 && z < 2.3 ? object.stripe : object.base);
    }
    const light = .46 + .3 * Math.max(0, n[1]) + .42 * Math.max(0, dot(n, SUN));
    return [base[0] * light * 1.04, base[1] * light, base[2] * light * .95];
  }

  function solid(object) {
    const { vertices: v, indices } = shapes[object.mesh], m = object.model, faces = [];
    const turn = (x, y, z, k) => [0, 1, 2].map(i => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * k);
    for (let i = 0; i < indices.length; i += 3) {
      const at = [0, 1, 2].map(k => indices[i + k] * STRIDE), [a] = at, n = unit(turn(v[a + 3], v[a + 4], v[a + 5], 0));
      const points = at.map(o => project(turn(v[o], v[o + 1], v[o + 2], 1)));
      if (points.some(p => !p)) continue;
      const body = [v[a], v[a + 1], v[a + 2]];
      if (object.mesh === 'craft' && dot(n, sub(turn(...body, 1), camera.eye)) > 0) continue;
      faces.push({ points, depth: points[0][2] + points[1][2] + points[2][2], fill: css(shade(object, v[a + 6], n, body)) });
    }
    faces.sort((a, b) => b.depth - a.depth).forEach(f => polygon(f.points, f.fill, true));
  }

  function render(scene) {
    ({ camera } = scene);
    w = canvas.width; h = canvas.height;
    focal = h / 2 / Math.tan(camera.fov / 2);
    c.clearRect(0, 0, w, h);
    backdrop();
    road(scene.distance);
    for (const { contact } of scene.crafts) {
      const spot = project(contact);
      if (!spot) continue;
      c.beginPath();
      c.ellipse(spot[0], spot[1], focal * 1.6 / spot[2], focal * .6 / spot[2], 0, 0, Math.PI * 2);
      c.fillStyle = 'rgb(10 11 13 / .6)';
      c.fill();
    }
    const away = o => dot(sub(o.p, camera.eye), camera.forward);
    for (const object of [...scene.objects].sort((a, b) => away(b) - away(a))) solid(object);
  }

  return { render, adaptive: false };
}
