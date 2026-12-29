import { CAPACITY, LEAD, position } from './rules.mjs';
import { LANE_WIDTH, add, clamp, distance, dot, lateral, lerp3, look, mix, place, smooth, spring, sub } from './spline3d.mjs';
import { NOZZLES, WINGTIPS } from './meshes3d.mjs';
import { effects } from './effects3d.mjs';
import { stage } from './webgl2.mjs';
import { sketch } from './canvas2d.mjs';
import { play } from './audio.mjs';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CRUISE = 30;
const HOVER = .34;
const srgb = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

const LIVERIES = [
  { base: srgb('#F2EDE4'), stripe: srgb('#E05324'), metallic: 0 },
  { base: srgb('#C8D0D8'), stripe: srgb('#1E78B4'), metallic: 1 }
];
const TINTS = { star: [1, .56, .16], ring: [1, .9, .74], crown: [1, .7, .28], split: [1, .7, .28], storm: [1, .2, .12],
  boost: [1, .84, .64], shield: [.9, .92, 1] };
const TIPS = { lost: '领航标被抢先', shield: 'EMP 已抵消', storm: 'EMP 命中', boost: '超频推进', split: '平分领航标', crown: '夺得领航标' };
const TONE = { storm: 'warn', lost: 'warn', boost: 'accent', crown: 'accent' };

/** Turns authoritative race packets into one 3D scene and hands it to a renderer. */
export function track(canvas, announce) {
  const renderer = stage(canvas) ?? sketch(canvas);
  const fx = effects(reduced);
  const cars = [0, 1].map(() => ({ side: { x: 0, v: 0 }, roll: { x: 0, v: 0 }, yaw: { x: 0, v: 0 }, drive: { x: 0, v: 0 }, hit: -1e9 }));
  const rig = { side: { x: 0, v: 0 }, rush: { x: 0, v: 0 }, bank: { x: 0, v: 0 } };
  let w, h, played = new Set(), passed = new Map(), trailing = false, shake = 0, freeze = 0, last = 0, roll = 900;
  let quality = 1, slow = 0, quick = 0, patience = 600;

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 2) * quality;
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  /** Trades resolution for frame rate on modest GPUs, one step at a time. */
  function adapt(dt) {
    // Hidden tabs repaint from sparse snapshots, which says nothing about the GPU.
    if (!renderer.adaptive || dt <= 0 || document.hidden) return;
    slow = dt > 60 ? slow + 4 : dt > 24 ? slow + 1 : Math.max(0, slow - 2);
    quick = dt < 20 ? quick + 1 : 0;
    if (slow > 24 && quality > .5) { quality = Math.max(.5, quality * .82); slow = 0; patience *= 2; resize(); }
    else if (quick > patience && quality < 1) { quality = Math.min(1, quality / .82); quick = 0; resize(); }
  }

  function reset() {
    resize();
    fx.clear();
    played.clear(); passed.clear();
    trailing = false; shake = 0; freeze = 0;
    for (const car of cars) {
      for (const key of ['side', 'roll', 'yaw', 'drive']) car[key] = { x: 0, v: 0 };
      car.hit = -1e9;
    }
    for (const key of Object.keys(rig)) rig[key] = { x: 0, v: 0 };
  }

  function pose(s, side, height, { roll: lean = 0, yaw = 0, pitch = 0, scale = 1 } = {}) {
    const f = place(s, side, height);
    const turn = (a, b, angle) => [add(a.map(n => n * Math.cos(angle)), b, Math.sin(angle)), add(b.map(n => n * Math.cos(angle)), a, -Math.sin(angle))];
    let { right, up } = f, back = f.forward.map(n => -n);
    [back, right] = turn(back, right, yaw);
    [up, back] = turn(up, back, pitch);
    [right, up] = turn(right, up, lean);
    const k = Array.isArray(scale) ? scale : [scale, scale, scale];
    return { model: [...right.map(n => n * k[0]), 0, ...up.map(n => n * k[1]), 0, ...back.map(n => n * k[2]), 0, ...f.p, 1],
      up: f.up, ground: add(f.p, f.up, -height), p: f.p, forward: f.forward };
  }

  function vehicle(scene, i, s, seconds, now, dt, gap = 0) {
    const car = cars[i], speed = car.side.v;
    spring(car.roll, clamp(-speed * .016, -.3, .3), 15, dt);
    spring(car.yaw, clamp(-speed * .0105, -.2, .2), 13, dt);
    const drive = clamp(car.drive.x), jolt = clamp(1 - (now - car.hit) / 520);
    const heave = reduced ? 0 : Math.sin(seconds * 2.3 + i * 2) * .035 + Math.sin(seconds * 5.1 + i) * .012;
    const shudder = reduced ? 0 : jolt * Math.sin(now * .055) * .16;
    const lift = HOVER + heave + drive * .06 + jolt * .22;
    const body = pose(s + gap, car.side.x, lift, { roll: car.roll.x + shudder, yaw: car.yaw.x + shudder * .4, pitch: drive * .022 - jolt * .05 });
    const state = [drive, jolt, seconds, LIVERIES[i].metallic];
    scene.objects.push({ mesh: 'craft', ...body, state, ...LIVERIES[i] });
    scene.crafts.push({ contact: body.ground, lift, forward: body.forward, drive });

    const m = body.model, at = (x, y, z) => [0, 1, 2].map(k => m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]);
    const flicker = reduced ? 1 : .92 + .08 * Math.sin(now * .061 + i * 3);
    for (const [x, y, z] of NOZZLES) scene.jets.push({ from: at(x, y, z), to: at(x, y, z + (1 + drive * 3) * flicker), drive });
    if (!reduced && dt > 0) fx.trace(i, s + gap, car.side.x, lift, drive * .07 + Math.min(.1, Math.abs(speed) * .005));
    return body;
  }

  function item(scene, kind, s, lane, seconds, grow) {
    const side = lateral(lane), phase = lane * 1.7 + s * .05, time = reduced ? 0 : seconds;
    const options = {
      star: [1.42 + Math.sin(time * 2.2 + phase) * .1, { yaw: time * 1.5 + phase, roll: .16, scale: 1.15 * grow }],
      ring: [0, { scale: [1.02 * grow, grow, grow] }],
      storm: [.03, { yaw: time * .5 + phase, scale: grow }],
      crown: [1.35 + Math.sin(time * 1.8) * .1, { yaw: Math.sin(time * 1.3) * .55, scale: 1.12 * grow }]
    }[kind];
    scene.objects.push({ mesh: kind, ...pose(s, side, ...options), state: [0, 0, seconds, 0] });
  }

  function chase(s) {
    const tall = h > w, side = rig.side.x, rush = rig.rush.x;
    const back = tall ? 11.4 : 9.2, height = tall ? 5.4 : 3.7;
    const seat = place(s - back - rush * 1.1, side * (tall ? .98 : .84), height - rush * .2);
    const ahead = place(s + (tall ? 9 : 24), side * (tall ? .98 : .68), tall ? 1.6 : .7);
    return { eye: seat.p, target: ahead.p, roll: rig.bank.x, fov: (tall ? 1.08 : .86) + rush * .17, shift: [0, tall ? .14 : .14] };
  }

  /** Slow tracking shot beside the formation, drifting so the light keeps moving. */
  function showcase(s, seconds, solo) {
    const tall = h > w, sway = reduced ? 0 : seconds * .11;
    const angle = (tall ? 2.86 : 2.6) + Math.sin(sway) * .1, radius = (solo ? 10.2 : tall ? 12.8 : 13) + Math.sin(sway * .7) * .5;
    const focus = place(s, 0, .75), f = focus;
    const eye = add(add(add(f.p, f.forward, Math.cos(angle) * radius), f.right, -Math.sin(angle) * radius), f.up, tall ? 3.2 : 1.9);
    return { eye, target: focus.p, roll: 0, fov: tall ? .92 : .62, shift: tall ? [0, h < 700 ? .4 : .1] : [.36, -.1] };
  }

  function shoot(a, b, k, now) {
    const eye = lerp3(a.eye, b.eye, k), jolt = !reduced && now < shake ? (shake - now) / 260 : 0;
    const view = look(add(eye, [Math.sin(now * .09), Math.cos(now * .12), 0], jolt * .13), lerp3(a.target, b.target, k), mix(a.roll, b.roll, k));
    return { ...view, fov: mix(a.fov, b.fov, k), shift: [mix(a.shift[0], b.shift[0], k), mix(a.shift[1], b.shift[1], k)] };
  }

  function screenPoint(camera, p) {
    const d = sub(p, camera.eye), z = dot(d, camera.forward), f = 1 / Math.tan(camera.fov / 2);
    return [w * (.5 + .5 * (dot(d, camera.right) * f * h / w / z + camera.shift[0])), h * (.5 - .5 * (dot(d, camera.up) * f / z + camera.shift[1]))];
  }

  function finish(scene, now) {
    const { camera, distance: s } = scene;
    scene.glows = fx.build({ now, distance: s, camera, tips: WINGTIPS, jets: scene.jets, rush: scene.rush });
    renderer.render(scene);
  }

  function react(state, camera, now) {
    const { players, seat } = state;
    const point = who => screenPoint(camera, place(roll, cars[who].side.x, 2.1).p);
    for (const event of state.effects) {
      const { at, kind, points, seat: who } = event, key = `${who}:${at}:${kind}`;
      if (played.has(key)) continue;
      played.add(key);
      const mine = who === seat, p = players[who], side = cars[who].side.x, color = TINTS[kind];
      if (kind === 'storm') {
        cars[who].hit = now;
        fx.burst(0, side, [[2.4, 1.5, .8], [2, .5, .3]], now, 44, 8);
        fx.ring(0, side, color, now, 4);
      } else if (kind === 'boost') {
        fx.ring(-2, side, color, now, 6);
        fx.ring(-2, side, color, now, 9, 120);
      } else if (kind !== 'lost') {
        fx.flash(1, side, color, now, kind === 'star' ? 1.5 : 2.6);
        if (kind !== 'ring') fx.burst(1, side, [color, [1.4, 1.1, .8]], now, kind === 'star' ? 10 : 26, 4);
      }
      if (!mine) continue;

      play(kind, p.combo);
      const amount = points > 0 ? `+${points}` : points ? `−${-points}` : '';
      const suffix = kind === 'star' && p.boost > at ? '超频' : TIPS[kind] ?? '';
      announce([amount, suffix].filter(Boolean).join(' '), TONE[kind] ?? '', ...point(who));
      if (kind !== 'storm' && kind !== 'lost' && p.combo > 0 && p.combo % 5 === 0) play('combo');
      if (kind === 'ring' && p.charge === CAPACITY) play('charged');
      if (kind === 'storm' && !reduced) { shake = now + 260; freeze = now + 46; }
    }

    const rival = players[1 - seat];
    if (!rival) return;
    const lead = players[seat].points - rival.points;
    if (lead < 0) trailing = true;
    else if (lead > 0 && trailing) {
      trailing = false;
      play('lead');
      announce('取得领跑', 'accent', ...point(seat));
    }
  }

  function course(scene, state, t) {
    for (const wave of state.waves) if (!passed.has(wave.at)) passed.set(wave.at, { items: wave.items, taken: null });
    for (const [at, wave] of passed) {
      if (t > at + 700) { passed.delete(at); continue; }
      if (t < at - LEAD - 450) continue;
      if (t >= at) {
        // Arches stay standing behind the car; everything else was collected or detonated.
        wave.taken ??= state.players.map(p => Math.round(position(p, at)));
      }
      const grow = smooth(0, 1, (LEAD + 450 - (at - t)) / 420);
      for (const [lane, kind] of wave.items) {
        if (wave.taken?.includes(lane) && kind !== 'ring') continue;
        item(scene, kind, distance(at), lane, t / 1000, Math.max(.001, grow));
      }
    }
  }

  function paint(state, t, now, force = false) {
    if (!w || !h) resize();
    if (!w || !h || (!force && now < freeze)) return false;
    const ms = Math.max(0, now - last), dt = Math.min(64, ms) / 1000;
    last = now;
    adapt(ms);
    const { players, seat } = state, local = players[seat], s = roll = distance(t);
    const overlap = players.length === 2 ? Math.max(0, 1 - Math.abs(position(players[0], t) - position(players[1], t))) : 0;
    const scene = { objects: [], jets: [], crafts: [], distance: s, time: reduced ? 0 : now / 1000 };
    players.forEach((p, i) => {
      const lane = position(p, t);
      const apart = overlap * (i === seat ? -1 : 1) * (lane > 2 ? -1 : 1) * LANE_WIDTH * .345;
      spring(cars[i].side, lateral(lane) + apart, 24, dt);
      spring(cars[i].drive, p.boost > Math.max(0, t) ? 1 : 0, 7, dt);
      vehicle(scene, i, s, t / 1000, now, dt, i === seat ? 0 : overlap * 1.6);
    });
    course(scene, state, t);

    spring(rig.side, lateral(local.target), h > w ? 15 : 9, dt);
    spring(rig.rush, !reduced && local.boost > Math.max(0, t) ? 1 : 0, 4.5, dt);
    const road = place(s + 6, 0);
    spring(rig.bank, road.bank * .42 + clamp(cars[seat].side.v * .0022, -.05, .05), 5, dt);
    const settle = smooth(-3000, -900, t), pursuit = chase(s);
    scene.rush = rig.rush.x;
    scene.camera = settle < 1 && !reduced ? shoot(showcase(s, 0, players.length === 1), pursuit, settle, now) : shoot(pursuit, pursuit, 1, now);
    react(state, scene.camera, now);
    finish(scene, now);
    return true;
  }

  /** Lobby and results: both prototypes cruise in formation along the live coast. */
  function cruise(now, count = 2) {
    if (!w || !h) resize();
    if (!w || !h) return;
    const ms = Math.max(0, now - last), dt = Math.min(64, ms) / 1000, seconds = reduced ? 0 : now / 1000;
    last = now;
    adapt(ms);
    if (!reduced) roll += dt * CRUISE;
    const scene = { objects: [], jets: [], crafts: [], distance: roll, time: seconds, rush: 0 };
    for (let i = 0; i < count; i++) {
      const drift = reduced ? 0 : Math.sin(seconds * .32 + i * 2.4) * .35;
      const [side, gap] = count === 1 ? [0, 0] : h > w ? [[-.1, -1.2], [.3, 7.4]][i] : [[1.1, -.8], [-1.7, 6.4]][i];
      spring(cars[i].side, side + drift, 2, dt);
      spring(cars[i].drive, 0, 5, dt);
      vehicle(scene, i, roll, seconds, now, dt, gap);
    }
    const shot = showcase(roll, seconds, count === 1);
    scene.camera = shoot(shot, shot, 1, 0);
    finish(scene, now);
  }

  return { reset, resize, paint, cruise };
}
