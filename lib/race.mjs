import { LANES, DURATION, LEAD, COUNTDOWN, BOOST, CAPACITY, FLIGHT, position } from '../public/rules.mjs';

export function course(random) {
  const waves = [];
  let lane = 2;
  for (let at = LEAD, i = 0; at < DURATION - 400; i++) {
    const shift = Math.floor(random() * 3) - 1;
    lane = Math.max(0, Math.min(LANES - 1, lane + shift));
    const others = [0, 1, 2, 3, 4].filter(n => n !== lane);
    const take = () => others.splice(Math.floor(random() * others.length), 1)[0];
    const items = [[lane, i % 7 === 5 ? 'crown' : i % 3 === 1 ? 'ring' : 'star']];
    const alternate = take();
    items.push([alternate, i % 3 === 1 ? 'star' : 'ring']);
    items.push([take(), 'storm']);
    if (at >= 30000) items.push([take(), 'storm']);
    waves.push({ at, items });
    at += at < 20000 ? 1150 : at < 40000 ? 960 : 810;
  }
  return waves;
}

function pilot(name) {
  return { name, from: 2, target: 2, moved: -FLIGHT, points: 0, combo: 0, best: 0,
    charge: 0, boost: 0, rings: 0, crowns: 0, hits: 0, ready: false };
}

export class Race {
  constructor(names, now, random = Math.random) {
    this.start = now + COUNTDOWN;
    this.players = names.map(pilot);
    this.waves = course(random);
    this.index = 0;
    this.effects = [];
    this.result = null;
  }

  input(seat, action, now) {
    this.tick(now);
    const t = now - this.start;
    if (this.result || t < 0) return;
    const p = this.players[seat];
    if (action.op === 'boost' && p.charge === CAPACITY && t >= p.boost) {
      p.charge = 0;
      p.boost = t + BOOST;
      this.effects.push({ seat, at: t, kind: 'boost', points: 0 });
    }
    if (action.op !== 'steer' || !Number.isInteger(action.lane) || action.lane < 0 || action.lane >= LANES) return;
    const from = position(p, t);
    const target = action.lane;
    const distance = Math.abs(target - from);
    if (distance > 1.00001 || target === p.target) return;
    p.from = from;
    p.target = target;
    p.moved = t;
  }

  resolve({ items, at }) {
    const picks = this.players.map(p => {
      const lane = Math.round(position(p, at));
      return { kind: items.find(([n]) => n === lane)?.[1], boosted: p.boost > at };
    });
    const contenders = picks.filter(o => o.kind === 'crown');
    const priority = contenders.some(o => o.boosted);
    for (const [seat, p] of this.players.entries()) {
      let { kind, boosted } = picks[seat];
      if (!kind) { p.combo = 0; continue; }
      let points = 0;
      if (kind === 'storm') {
        if (boosted) kind = 'shield';
        else {
          p.hits++;
          p.combo = 0;
          points = -Math.min(15, p.points);
        }
      } else if (kind === 'crown' && priority && !boosted) {
        kind = 'lost';
        p.combo = 0;
      } else {
        p.best = Math.max(p.best, ++p.combo);
        if (kind === 'ring') {
          p.rings++;
          p.charge = Math.min(CAPACITY, p.charge + 1);
          points = 5;
        } else if (kind === 'star') {
          points = (10 + Math.min(p.combo - 1, 5) * 2) * (boosted ? 2 : 1);
        } else {
          p.crowns++;
          const shared = contenders.length === 2 && contenders[0].boosted === contenders[1].boosted;
          points = shared ? 30 : 60;
          if (shared) kind = 'split';
        }
      }
      p.points += points;
      this.effects.push({ seat, at, kind, points });
    }
  }

  tick(now) {
    if (this.result) return;
    const t = now - this.start;
    while (this.waves[this.index]?.at <= t) this.resolve(this.waves[this.index++]);
    this.effects = this.effects.filter(e => t - e.at < 900);
    if (t >= DURATION) {
      const [a, b] = this.players;
      const winner = !b || a.points === b.points ? null : a.points > b.points ? 0 : 1;
      this.result = { winner, reason: 'finish' };
    }
  }

  snapshot(now) {
    const time = Math.min(DURATION, now - this.start);
    const waves = this.waves.slice(this.index, this.index + 6).filter(w => w.at - time <= LEAD + 450);
    return { time, players: this.players, result: this.result, effects: this.effects, waves };
  }
}
