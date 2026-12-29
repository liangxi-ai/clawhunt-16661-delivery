import { BOOST, CAPACITY, DURATION, FLIGHT, LANES, LEAD, position } from './rules.mjs';
import { play } from './audio.mjs';
import { effects } from './fx.mjs';
import { HUES, crownMark, icon, neon, trace } from './icons.mjs';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const HORIZON = .27; // style.css aligns the skyline with the same fraction of the viewport
const DEPTH = 2.6;
const SQUASH = .66;
const TINTS = { boost: '#ffc24a', shield: '#35e4ff', split: HUES.crown, lost: '#ff8fa8', ...HUES };
const TIPS = { lost: '被抢先', shield: '护盾抵消', storm: 'EMP 命中', boost: '超频冲刺！', split: '平分王冠', crown: '夺得王冠' };

// pose turns the side-view art nose-up; nozzles are fractions of the sprite size.
const SHIPS = [
  { src: '/assets/ship_crimson.png', pose: -1.45, nozzles: [[.185, .34], [.255, .44]], flame: '#ff8a24', hot: '#fff0b8' },
  { src: '/assets/ship_aurora.png', pose: -1.57, nozzles: [[.15, .16], [.15, .85]], flame: '#8c5cff', hot: '#b8f6ff' }
];

const wrap = (n, size) => ((n % size) + size) % size;
const scaleAt = z => 1 / (1 + (1 - z) * DEPTH);

export function track(canvas, redraw) {
  const c = canvas.getContext('2d');
  const fx = effects(c, reduced);
  const sprites = SHIPS.map(({ src }) => {
    const image = new Image();
    image.onload = redraw;
    image.src = src;
    return image;
  });
  let w, h, top, bottom, laneWidth, plane, ratio, floor;
  let played = new Set(), banks = [0, 0], anchors = [], trailing = false, shake = 0, freeze = 0, last = 0;

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return;
    ratio = Math.min(devicePixelRatio, 2);
    // Even assigning the same dimensions erases the backing store.
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    top = h * HORIZON;
    laneWidth = Math.min(w * .98, h * 1.45, 1280) / LANES;
    plane = Math.min(laneWidth * .97, h * .178, 168);
    const controlsTop = canvas.parentElement.querySelector('.controls').getBoundingClientRect().top;
    bottom = controlsTop - plane * .68 - (h < 540 ? 8 : 18);
    floor = (h + 16 - top) / (bottom - top);
  }

  const xAt = (lane, s = 1) => w / 2 + (lane - 2) * laneWidth * s;
  const yAt = s => top + (bottom - top) * s;

  function reset() {
    resize();
    fx.clear();
    played.clear();
    banks = [0, 0]; anchors = []; trailing = false; shake = 0; freeze = 0;
  }

  function fade(y0, y1, ...stops) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
    return g;
  }

  function strip(from, to, near, far = 0) {
    trace(c, [[xAt(from, far), yAt(far)], [xAt(to, far), yAt(far)], [xAt(to, near), yAt(near)], [xAt(from, near), yAt(near)]]);
  }

  function rail(lane, color, width, alpha) {
    c.globalAlpha = alpha;
    trace(c, [[xAt(lane, .01), yAt(.01)], [xAt(lane, floor), yAt(floor)]], false);
    neon(c, color, width);
  }

  function road(time, target, boosting) {
    c.fillStyle = fade(top, h, '#130d33', '#090a20', '#05060f');
    c.fillRect(-16, top, w + 32, h - top + 16);

    c.fillStyle = fade(top, top + (h - top) * .16, '#a46bff66', '#a46bff00');
    c.fillRect(-16, top, w + 32, (h - top) * .16);

    // Marks sit at 1/scale depth, so they move exactly with the oncoming items.
    const travel = time * DEPTH / LEAD, nearest = 1 / floor;
    const marks = (gap, count, speed = 1) =>
      Array.from({ length: count }, (_, i) => nearest + wrap(i * gap - travel * speed, gap * count));

    c.strokeStyle = '#6a4dff';
    c.lineWidth = 1;
    for (const depth of marks(.4, 22)) {
      const s = 1 / depth;
      c.globalAlpha = Math.min(.55, s);
      trace(c, [[-16, yAt(s)], [w + 16, yAt(s)]], false);
      c.stroke();
    }
    c.globalAlpha = 1;
    strip(-.5, 4.5, floor);
    c.fillStyle = fade(top, h, '#1a1740', '#0b0e28', '#080a1c');
    c.fill();

    strip(target - .5, target + .5, floor);
    c.fillStyle = fade(top, h, '#35e4ff00', boosting ? '#ffc24a3d' : '#35e4ff30', boosting ? '#ffc24a14' : '#35e4ff10');
    c.fill();

    c.strokeStyle = '#7f8cff';
    for (const depth of marks(.55, 14)) {
      const s = 1 / depth;
      c.globalAlpha = Math.min(.34, s * .5);
      c.lineWidth = Math.max(1, 3 * s);
      trace(c, [[xAt(-.5, s), yAt(s)], [xAt(4.5, s), yAt(s)]], false);
      c.stroke();
    }

    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let i = 1; i < LANES; i++) rail(i - .5, '#4a6cff', 1.3, .6);
    rail(-.5, HUES.ring, 3.2, 1);
    rail(4.5, '#ff9a2e', 3.2, 1);

    const pulses = marks(1.25, 7, 2.4);
    for (let i = 0; i <= LANES; i++) {
      const edge = i === 0 || i === LANES;
      for (const depth of pulses) {
        const s0 = 1 / (depth + .3), s1 = 1 / depth;
        c.globalAlpha = Math.min(1, s1 * 1.6) * (edge ? 1 : .6);
        trace(c, [[xAt(i - .5, s0), yAt(s0)], [xAt(i - .5, s1), yAt(s1)]], false);
        c.strokeStyle = '#eafcff';
        c.lineWidth = Math.max(1, (edge ? 6 : 3) * s1);
        c.stroke();
      }
    }

    for (const depth of marks(1.3, 6)) {
      const s = 1 / depth, height = laneWidth * 1.15 * s;
      for (const [lane, color] of [[-.95, HUES.ring], [4.95, '#ff9a2e']]) {
        c.globalAlpha = Math.min(.9, s * 1.5);
        trace(c, [[xAt(lane, s), yAt(s)], [xAt(lane, s), yAt(s) - height]], false);
        neon(c, color, Math.max(.7, 3 * s));
      }
    }
    c.restore();
  }

  function speedlines(time, strength) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = '#bdf3ff';
    const reach = Math.hypot(w, h) * .62;
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.399, start = .34 + wrap(i * .37 + time / 330, 1) * .66;
      const x = Math.cos(angle), y = Math.sin(angle);
      c.globalAlpha = strength * (start - .25) * .95;
      c.lineWidth = 1 + start * 1.6;
      trace(c, [[w / 2 + x * reach * start, top + y * reach * start],
        [w / 2 + x * reach * (start + .13), top + y * reach * (start + .13)]], false);
      c.stroke();
    }
    c.restore();
  }

  function flame(x, y, size, ship, time, boosting) {
    const flicker = reduced ? 1 : .86 + .14 * Math.sin(time * .09 + x);
    const length = size * (boosting ? .62 : .34) * flicker, width = size * (boosting ? .062 : .046);
    for (const [k, color] of [[1.7, ship.flame + '66'], [1, ship.flame], [.45, ship.hot]]) {
      const reach = length * (k > 1 ? 1.1 : k < 1 ? .62 : 1);
      trace(c, [[x, y - width], [x - width * k, y + width * .4], [x - width * k * .55, y + reach * .5], [x, y + reach], [x + width * k * .55, y + reach * .5], [x + width * k, y + width * .4]]);
      c.fillStyle = fade(y - width, y + reach, color, ship.flame + '00');
      c.fill();
    }
  }

  function craft(i, state, t, time, now, dt) {
    const { players, seat } = state, p = players[i], ship = SHIPS[i], image = sprites[i];
    const mine = i === seat, boosting = p.boost > Math.max(0, t);
    const f = Math.min(1, Math.max(0, (t - p.moved) / FLIGHT));
    const lane = p.from + (p.target - p.from) * f * f * (3 - 2 * f);
    const rival = players[1 - i];
    const overlap = rival ? Math.max(0, 1 - Math.abs(position(p, t) - position(rival, t))) : 0;
    const length = plane * (mine ? 1.86 : 1.56);
    const hover = reduced ? 0 : Math.sin(time * .004 + i * 2) * plane * .018;
    const x = xAt(lane) + (mine ? 1 : -1) * overlap * plane * .34;
    const y = bottom + hover - (mine ? 0 : overlap * plane * .22);

    banks[i] += ((reduced ? 0 : (p.target - lane) * .62) - banks[i]) * (1 - Math.exp(-dt / 65));
    const bank = banks[i];
    anchors[i] = { x, y, size: length };

    const breadth = length * .39; // both sprites are roughly 512 × 200
    const nozzles = ship.nozzles.map(([u, v]) => {
      const a = (u - .5) * length, b = (v - .5) * breadth;
      const px = a * Math.cos(ship.pose) - b * Math.sin(ship.pose);
      const py = (a * Math.sin(ship.pose) + b * Math.cos(ship.pose)) * SQUASH;
      return [px * Math.cos(bank) - py * Math.sin(bank), px * Math.sin(bank) + py * Math.cos(bank)];
    });

    c.save();
    c.translate(x, y);
    c.globalAlpha = mine ? 1 : .8;
    c.fillStyle = '#00000080';
    c.beginPath();
    c.ellipse(0, length * .3, length * .26, length * .07, 0, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'lighter';
    for (const [nx, ny] of nozzles) flame(nx, ny, length, ship, time, boosting);
    c.globalCompositeOperation = 'source-over';
    c.save();
    c.rotate(bank);
    c.scale(1 - Math.min(.22, Math.abs(bank) * .4), SQUASH);
    c.rotate(ship.pose);
    c.drawImage(image, -length / 2, -breadth / 2, length, breadth);
    c.restore();
    if (boosting) {
      const left = (p.boost - Math.max(0, t)) / BOOST, pulse = reduced ? 1 : 1 + Math.sin(time * .018) * .03;
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha *= Math.min(1, left * 5);
      c.beginPath();
      c.ellipse(0, 0, length * .36 * pulse, length * .43 * pulse, 0, 0, Math.PI * 2);
      c.fillStyle = '#35e4ff1c';
      c.fill();
      neon(c, HUES.ring, 2.4);
      c.beginPath();
      c.ellipse(0, 0, length * .4, length * .47, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      neon(c, HUES.crown, 1.6);
    }
    c.restore();

    if (!reduced && dt > 0) {
      const count = boosting ? 3 : 1;
      for (const [nx, ny] of nozzles) {
        for (let n = 0; n < count; n++) fx.ion(x + nx, y + ny, n % 2 ? ship.hot : ship.flame, now, length * .022, boosting ? .42 : .24);
      }
    }

    if (rival && p.points > rival.points) {
      c.save();
      c.translate(x, y - length * .43);
      c.scale(plane * .15, plane * .15);
      c.lineJoin = 'round';
      crownMark(c);
      c.restore();
    }
    if (mine) {
      c.font = `800 ${Math.max(12, Math.min(16, w / 70))}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.lineJoin = 'round';
      c.lineWidth = 5;
      c.strokeStyle = '#060817';
      c.fillStyle = '#fff';
      c.strokeText('我', x, y + plane * .7);
      c.fillText('我', x, y + plane * .7);
    }
  }

  function react(state, now) {
    const { players, seat } = state;
    const size = Math.max(18, plane * .2);
    for (const event of state.effects) {
      const { at, kind, points, seat: who } = event;
      const key = `${who}:${at}:${kind}`;
      if (played.has(key)) continue;
      played.add(key);
      const mine = who === seat, p = players[who], { x, y } = anchors[who], color = TINTS[kind];
      const harmful = kind === 'storm' || kind === 'lost';

      if (kind === 'storm') fx.zap(who, now);
      else if (kind !== 'lost') fx.shockwave(x, y, color, now, plane * (kind === 'boost' ? 1.7 : mine ? 1 : .7));
      if (kind === 'boost') fx.shockwave(x, y, HUES.ring, now, plane * 2.3, 110);
      if (!mine) {
        if (kind !== 'star' && kind !== 'ring') fx.label(TIPS[kind], x, y - plane * .7, '#c9cdf0', now, .72);
        continue;
      }

      play(kind, p.combo);
      const amount = points > 0 ? `+${points}` : points ? String(points) : '';
      const suffix = kind === 'star' && p.boost > at ? '超频' : TIPS[kind] ?? '';
      fx.label([amount, suffix].filter(Boolean).join(' '), x, y - plane * .78, color, now);
      if (!harmful && kind !== 'boost' && kind !== 'shield' && p.combo >= 3) {
        fx.label(`连击 ×${p.combo}`, x, y - plane * 1.04, '#fff', now, .8);
        if (p.combo % 5 === 0) play('combo');
      }
      if (kind === 'ring' && p.charge === CAPACITY) play('charged');
      if (!reduced) {
        fx.burst(x, y, [color, '#fff', SHIPS[who].flame], now, kind === 'star' ? 16 : 34);
        if (kind === 'storm') { shake = now + 240; freeze = now + 46; }
      }
    }

    const rival = players[1 - seat];
    if (!rival) return;
    const lead = players[seat].points - rival.points;
    if (lead < 0) trailing = true;
    else if (lead > 0 && trailing) {
      trailing = false;
      play('lead');
      fx.label('反超领航！', anchors[seat].x, bottom - plane * 1.34, HUES.crown, now, 1.1);
    }
  }

  function paint(state, t, now, force = false) {
    if (!w || !h) resize();
    if (!w || !h || (!force && now < freeze)) return false;
    const { players, seat } = state;
    const local = players[seat], time = reduced ? 0 : t;
    const boosting = local.boost > Math.max(0, t);
    const dt = Math.max(0, Math.min(64, now - last));
    last = now;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, w, h);
    c.save();
    if (now < shake) {
      const sway = (shake - now) / 240 * 5;
      c.translate(Math.cos(now * .9) * sway, Math.sin(now * 1.3) * sway);
    }
    road(time, local.target, boosting);
    if (boosting && !reduced) speedlines(time, Math.min(1, (local.boost - t) / 500));

    for (const wave of [...state.waves].reverse()) {
      const z = 1 - (wave.at - t) / LEAD;
      if (z < 0 || z > 1.06) continue;
      const s = scaleAt(z);
      c.globalAlpha = Math.min(1, z * 9);
      for (const [lane, kind] of wave.items) icon(c, kind, xAt(lane, s), yAt(s), plane * (.07 + .17 * s), time);
    }
    c.globalAlpha = 1;

    fx.drawSparks(now);
    for (const i of [1 - seat, seat]) if (players[i]) craft(i, state, t, time, now, dt);
    react(state, now);
    fx.drawWaves(now);
    fx.drawZaps(now, anchors);
    fx.drawLabels(now, w, Math.max(18, plane * .2));
    c.restore();

    c.fillStyle = '#ffffff1f';
    c.fillRect(0, 0, w, 3);
    c.fillStyle = HUES.ring;
    c.fillRect(0, 0, w * Math.max(0, t) / DURATION, 3);
    return true;
  }

  return { reset, resize, paint };
}
