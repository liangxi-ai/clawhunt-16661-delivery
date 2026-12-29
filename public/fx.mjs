import { neon, trace } from './icons.mjs';

const SPARK = 620, WAVE = 560, ZAP = 460, LABEL = 880, MAX_SPARKS = 420;
const noise = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

function dot(c, x, y, r) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

export function effects(c, reduced) {
  let sparks = [], waves = [], zaps = [], labels = [];

  function clear() { sparks = []; waves = []; zaps = []; labels = []; }

  function ion(x, y, color, at, size, speed) {
    if (sparks.length >= MAX_SPARKS) return;
    sparks.push({ x, y, at, color, size: size * (.6 + Math.random() * .6), life: 260 + Math.random() * 200,
      dx: (Math.random() - .5) * .05, dy: speed * (.7 + Math.random() * .6), fall: 0 });
  }

  function burst(x, y, colors, at, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, speed = .06 + Math.random() * .3;
      sparks.push({ x, y, at, color: colors[i % colors.length], size: 1.5 + Math.random() * 3, life: SPARK,
        dx: Math.cos(a) * speed, dy: Math.sin(a) * speed * .7 - .06, fall: .0003 });
    }
  }

  function shockwave(x, y, color, at, size, delay = 0) { waves.push({ x, y, color, at: at + delay, size }); }
  function zap(seat, at) { zaps.push({ seat, at }); }
  function label(text, x, y, color, at, scale = 1) {
    for (const l of labels) if (at > l.at && at - l.at < 420 && Math.abs(l.x - x) < 90) l.lift += 26 * scale;
    labels.push({ text, x, y, color, at, scale, lift: 0 });
  }

  function drawSparks(now) {
    sparks = sparks.filter(p => now - p.at < p.life);
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const p of sparks) {
      const age = now - p.at, left = 1 - age / p.life;
      c.globalAlpha = left * .8;
      c.fillStyle = p.color;
      dot(c, p.x + age * p.dx, p.y + age * p.dy + age * age * p.fall, p.size * (.35 + .65 * left));
    }
    c.restore();
  }

  function drawWaves(now) {
    waves = waves.filter(o => now - o.at < WAVE);
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const o of waves) {
      if (now < o.at) continue;
      const k = reduced ? .5 : (now - o.at) / WAVE, grow = 1 - (1 - k) ** 3;
      c.globalAlpha = 1 - (now - o.at) / WAVE;
      c.beginPath();
      c.ellipse(o.x, o.y, o.size * (.2 + grow), o.size * (.2 + grow) * .46, 0, 0, Math.PI * 2);
      neon(c, o.color, 1 + 4 * (1 - k));
    }
    c.restore();
  }

  function drawZaps(now, anchors) {
    zaps = zaps.filter(o => now - o.at < ZAP);
    for (const o of zaps) {
      const anchor = anchors[o.seat];
      if (!anchor) continue;
      const flicker = reduced ? 1 : Math.floor(now / 48);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.lineJoin = 'round';
      c.globalAlpha = 1 - (now - o.at) / ZAP;
      for (let i = 0; i < 6; i++) {
        const heading = i * 1.05 + noise(flicker + i) * .9;
        trace(c, Array.from({ length: 6 }, (_, j) => {
          const r = anchor.size * (.14 + j * .115);
          const a = heading + (noise(flicker * 7 + i * 13 + j) - .5) * .75;
          return [anchor.x + Math.cos(a) * r, anchor.y + Math.sin(a) * r * .8];
        }), false);
        neon(c, i % 2 ? '#b46bff' : '#ff5c93', 2);
      }
      c.restore();
    }
  }

  function drawLabels(now, w, size) {
    labels = labels.filter(l => now - l.at < LABEL);
    c.save();
    c.textAlign = 'center';
    c.lineJoin = 'round';
    for (const l of labels) {
      const age = now - l.at;
      const pop = reduced ? 1 : 1 + Math.sin(Math.min(1, age / 190) * Math.PI) * .28;
      c.globalAlpha = Math.min(1, (LABEL - age) / 300);
      c.font = `800 ${Math.round(size * l.scale * pop)}px system-ui, sans-serif`;
      const edge = Math.min(w / 2, c.measureText(l.text).width / 2 + 8);
      const x = Math.max(edge, Math.min(w - edge, l.x)), y = l.y - l.lift - (reduced ? 0 : age * .06);
      c.lineWidth = 6;
      c.strokeStyle = '#060817e0';
      c.strokeText(l.text, x, y);
      c.fillStyle = l.color;
      c.fillText(l.text, x, y);
    }
    c.restore();
  }

  return { clear, ion, burst, shockwave, zap, label, drawSparks, drawWaves, drawZaps, drawLabels };
}
