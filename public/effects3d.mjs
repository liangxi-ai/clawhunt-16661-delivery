import { add, clamp, cross, hash, lerp3, place, smooth, sub, unit, wrap } from './spline3d.mjs';

const TRAIL = 9, RING = 620, SPARK = 720;

/** Additive ribbons and sprites, stored in road coordinates so they follow every bend. */
export function effects(reduced) {
  let trails = [[], []], rings = [], sparks = [], flashes = [];

  const clear = () => { trails = [[], []]; rings = []; sparks = []; flashes = []; };
  const ring = (s, side, color, now, size, delay = 0) => rings.push({ s, side, color, at: now + delay, size });
  const flash = (s, side, color, now, size) => flashes.push({ s, side, color, at: now, size });

  function burst(s, side, colors, now, count, speed) {
    if (reduced) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, reach = (.35 + Math.random()) * speed;
      sparks.push({ s, side, height: .7, at: now, color: colors[i % colors.length], life: SPARK * (.4 + Math.random() * .6),
        velocity: [SPEEDS.drag + (Math.random() - .3) * speed, Math.cos(a) * reach, Math.abs(Math.sin(a)) * reach * .8 + 1.5] });
    }
  }

  function trace(i, s, side, height, strength) {
    const trail = trails[i];
    if (trail.length && Math.abs(s - trail[0].s) > 60) trail.length = 0;
    trail.unshift({ s, side, height, strength });
    while (trail.length > 2 && s - trail.at(-1).s > TRAIL) trail.pop();
  }

  function build({ now, distance, camera, tips, jets, rush }) {
    const out = [];
    const quad = (corners, color, alphas) => {
      for (const k of [0, 1, 2, 0, 2, 3]) out.push(...corners[k].p, ...color, alphas[k], ...corners[k].uv);
    };
    const ribbon = (points, width, color, alpha) => {
      let last;
      points.forEach((p, i) => {
        const along = sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]);
        const across = unit(cross(along, sub(camera.eye, p))), w = typeof width === 'number' ? width : width(i), a = alpha(i);
        const pair = [{ p: add(p, across, -w), uv: [0, -1] }, { p: add(p, across, w), uv: [0, 1] }];
        if (last) quad([last.pair[0], pair[0], pair[1], last.pair[1]], color, [last.a, a, a, last.a]);
        last = { pair, a };
      });
    };
    const sprite = (p, size, color, alpha) => quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) =>
      ({ p: add(add(p, camera.right, x * size), camera.up, y * size), uv: [x, y] })), color, [alpha, alpha, alpha, alpha]);

    // Heat plumes: overlapping soft puffs that taper and cool from cream to ember.
    for (const { from, to, drive } of jets) {
      for (let i = 0; i < 18; i++) {
        const k = i / 17, size = (.21 + drive * .05) * (1 - k * .62), cool = (1 - k) ** 1.5;
        sprite(lerp3(from, to, k), size, [1, .24 + .42 * cool * (.5 + drive * .5), .05 + .34 * cool * drive], cool * (.16 + drive * .4));
      }
      sprite(from, .5 + drive * .5, [1, .4, .14], .1 + drive * .14);
    }

    // Condensation peeling off each wingtip.
    trails.forEach(trail => {
      if (trail.length < 3) return;
      for (const [x, y] of tips) {
        const points = trail.map(o => place(o.s - 2.1, o.side + x, o.height + y).p);
        const age = i => clamp((trail[0].s - trail[i].s) / TRAIL);
        ribbon(points, i => .03 + age(i) * .13, [1, .93, .84], i => trail[i].strength * (1 - age(i)) ** 2 * smooth(0, .12, age(i)));
      }
    });

    rings = rings.filter(o => now - o.at < RING);
    for (const o of rings) {
      if (now < o.at) continue;
      const k = (now - o.at) / RING, radius = o.size * (reduced ? .7 : .15 + .85 * (1 - (1 - k) ** 3));
      const points = Array.from({ length: 41 }, (_, i) => {
        const a = i / 40 * Math.PI * 2;
        return place(distance + o.s + Math.cos(a) * radius, o.side + Math.sin(a) * radius, .12 + k * .5).p;
      });
      ribbon(points, .16 + .3 * (1 - k), o.color, () => (1 - k) ** 2 * .22);
    }

    flashes = flashes.filter(o => now - o.at < 260);
    for (const o of flashes) {
      const k = (now - o.at) / 260;
      sprite(place(distance + o.s, o.side, 1.1).p, o.size * (.5 + k * .6), o.color, (1 - k) ** 3 * .22);
    }

    sparks = sparks.filter(o => now - o.at < o.life);
    for (const o of sparks) {
      const age = (now - o.at) / 1000, left = 1 - age * 1000 / o.life;
      const spot = t => place(distance + o.s + o.velocity[0] * t, o.side + o.velocity[1] * t, Math.max(.05, o.height + o.velocity[2] * t - 7.5 * t * t)).p;
      ribbon([spot(age), spot(Math.max(0, age - .035))], .028, o.color, i => left * (i ? 0 : 1));
    }

    // Fine moisture streaks at the edge of vision during overdrive.
    if (rush > .02 && !reduced) {
      for (let i = 0; i < 30; i++) {
        const s = Math.floor(distance) + wrap(i * 11.3 - distance, 140) + distance % 1 - 8;
        const side = (hash(i, 3) < .5 ? -1 : 1) * (6 + 9 * hash(i, 4)), height = .4 + 5 * hash(i, 5);
        const near = clamp((s - distance + 8) / 30) * clamp((132 - s + distance) / 50);
        ribbon([place(s, side, height).p, place(s + 9, side, height).p], .022, [1, .9, .78], () => rush * near * .34);
      }
    }
    return out;
  }

  return { clear, ring, flash, burst, trace, build };
}

// Debris is braked by the air, so it falls behind the cars that shed it.
const SPEEDS = { drag: -7 };
