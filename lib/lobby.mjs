import { randomInt } from 'node:crypto';
import { Race } from './race.mjs';
import { CALLSIGNS } from '../public/rules.mjs';

export const GRACE = 12000;
export const EXPIRY = 300000;

export class Lobby {
  clients = new Map();
  rooms = new Map();

  connect(id, send, now) {
    const c = this.clients.get(id) ?? { id, room: null };
    if (c.send) return false;
    c.send = send;
    c.last = now;
    this.clients.set(id, c);
    this.presence();
    if (!c.room) send({ type: 'home' });
    else {
      const r = c.room;
      if (r.paused != null && r.members.every(m => m.send)) {
        r.race.start += now - r.paused;
        r.paused = null;
      }
      this.broadcast(r, now);
    }
    return true;
  }

  disconnect(id, now) {
    const c = this.clients.get(id);
    if (!c?.send) return;
    c.send = null;
    c.last = now;
    const r = c.room;
    if (r?.race && !r.race.result && r.paused == null) {
      r.race.tick(now);
      if (!r.race.result) r.paused = now;
      this.broadcast(r, now);
    }
    if (!r) this.clients.delete(id);
    this.presence();
  }

  presence() {
    const online = [...this.clients.values()].filter(c => c.send);
    for (const c of online) c.send({ type: 'presence', count: online.length });
  }

  newRoom(mode, now) {
    let code;
    do { code = String(randomInt(100000, 1000000)); } while (this.rooms.has(code));
    const r = { code, mode, members: [], round: 0, paused: null, created: now };
    this.rooms.set(code, r);
    return r;
  }

  start(r, now) {
    r.round++;
    r.race = new Race(r.members.map(m => m.name), now);
    r.ended = null;
    r.paused = null;
  }

  close(r, reason) {
    for (const m of r.members) {
      m.room = null;
      m.send?.({ type: 'home', reason });
    }
    this.rooms.delete(r.code);
  }

  leave(c, now) {
    const r = c.room;
    if (!r) return;
    c.room = null;
    const seat = r.members.indexOf(c);
    r.members.splice(seat, 1);
    c.send?.({ type: 'home' });
    if (!r.members.length) return this.close(r);
    if (!r.race.result) {
      r.race.tick(r.paused ?? now);
      r.race.result ??= { winner: 1 - seat, reason: 'left' };
    }
    const other = r.members[0];
    other.send?.({ ...this.packet(r, 1 - seat, r.paused ?? now), alone: true });
    other.room = null;
    this.rooms.delete(r.code);
  }

  action(id, data, now) {
    const c = this.clients.get(id);
    if (!c?.send || !data || typeof data !== 'object') return;
    const error = message => c.send({ type: 'error', message });
    if (data.op === 'leave') {
      if (c.room) this.leave(c, now);
      else c.send({ type: 'home' });
      return;
    }
    if (!c.room) {
      let r;
      if (data.op === 'join') {
        r = this.rooms.get(data.code);
        if (!r || r.mode !== 'private' || !r.members[0]?.send) return error('房间不存在或已关闭');
        if (r.race) return error('房间已满，请换个房间');
      } else if (data.op === 'quick') {
        r = [...this.rooms.values()].find(o => o.mode === 'quick' && !o.race && o.members[0]?.send);
        r ??= this.newRoom('quick', now);
      } else if (data.op === 'create' || data.op === 'practice') {
        r = this.newRoom(data.op === 'create' ? 'private' : 'practice', now);
      } else return;
      c.room = r;
      c.name = CALLSIGNS[randomInt(CALLSIGNS.length)];
      if (c.name === r.members[0]?.name) c.name = CALLSIGNS[(CALLSIGNS.indexOf(c.name) + 1) % CALLSIGNS.length];
      r.members.push(c);
      if (r.members.length === 2 || r.mode === 'practice') this.start(r, now);
      this.broadcast(r, now);
      return;
    }
    const r = c.room;
    if (!r.race || r.paused != null || data.round !== r.round) return;
    const seat = r.members.indexOf(c);
    if (data.op === 'again' && r.race.result) {
      r.race.players[seat].ready = true;
      if (r.race.players.every(p => p.ready)) this.start(r, now);
      this.broadcast(r, now);
    } else r.race.input(seat, data, now);
  }

  packet(r, seat, now) {
    const common = { mode: r.mode, code: r.code, round: r.round, seat };
    if (!r.race) return { ...common, type: 'waiting', elapsed: now - r.created };
    const left = r.paused == null ? 0 : Math.max(1, GRACE - (now - r.paused));
    return { ...common, type: 'race', paused: left, ...r.race.snapshot(r.paused ?? now) };
  }

  broadcast(r, now) {
    r.members.forEach((m, seat) => m.send?.(this.packet(r, seat, now)));
  }

  tick(now) {
    for (const [id, c] of this.clients) {
      if (!c.send && now - c.last >= GRACE) {
        this.leave(c, now);
        this.clients.delete(id);
      }
    }
    for (const r of this.rooms.values()) {
      if (!r.race || r.ended != null) {
        if (now - (r.ended ?? r.created) >= EXPIRY) this.close(r, '房间等待超时，已返回大厅');
        continue;
      }
      if (r.paused == null) r.race.tick(now);
      this.broadcast(r, now);
      if (r.race.result) r.ended = now;
    }
  }
}
