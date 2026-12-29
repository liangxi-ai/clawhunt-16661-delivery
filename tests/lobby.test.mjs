import test from 'node:test';
import assert from 'node:assert/strict';
import { Lobby, GRACE, EXPIRY } from '../lib/lobby.mjs';
import { COUNTDOWN, DURATION } from '../public/rules.mjs';

function setup() {
  const l = new Lobby();
  const messages = {};
  const connect = (id, time) => l.connect(id, msg => { if (msg.type !== 'presence') messages[id] = structuredClone(msg); }, time);
  for (const id of ['a','b','c']) connect(id, 0);
  function act(id, op, data = {}, time = 0) { l.action(id, { op, round: 1, ...data }, time); }
  return { l, messages, connect, act };
}

test('private room has two seats, rejects wrong codes and unrelated connections', () => {
  const { act, messages } = setup();
  act('a','create');
  const {code} = messages.a;
  assert.match(code, /^[1-9]\d{5}$/);
  act('b','join',{code:'000000'});
  assert.equal(messages.b.type, 'error');
  act('b','join',{code});
  assert.deepEqual(messages.a.waves, messages.b.waves);
  assert.equal(messages.a.seat, 0);
  assert.equal(messages.b.seat, 1);
  act('c','join',{code});
  assert.match(messages.c.message, /已满/);
  act('c','quick');
  assert.equal(messages.c.type, 'waiting');
});

test('matchmaking never substitutes bots; both players vote to restart; stale input ignored', () => {
  const { l, act, messages } = setup();
  act('a','quick');
  act('c','practice');
  assert.equal(messages.a.type, 'waiting');
  assert.equal(messages.c.players.length, 1);
  act('b','quick');
  const end = COUNTDOWN + DURATION;
  l.tick(end);
  assert.equal(messages.a.result.reason, 'finish');
  assert.deepEqual(messages.a.result, messages.b.result);
  act('b','again',{}, end + 1);
  assert.equal(messages.b.round,1);
  act('a','again',{}, end + 2);
  assert.equal(messages.b.round,2);
  act('a','steer',{lane:1}, end + 4000);
  l.tick(end + 4300);
  assert.equal(messages.b.players[0].target,2);
  act('c','again',{}, end + 5000);
  assert.equal(messages.c.round,2);
});

test('pause on lost stream, resume exact instant, then award forfeit on timeout', () => {
  const { l, connect, act, messages } = setup();
  act('a','quick');
  act('b','quick');
  l.disconnect('b', 5500);
  l.tick(7600);
  assert.equal(messages.a.time, 2500);
  assert.equal(messages.a.paused, GRACE - 2100);
  connect('b', 8200);
  assert.equal(messages.b.paused, 0);
  assert.equal(messages.b.time, 2500);
  l.tick(8300);
  assert.equal(messages.a.time, 2600);
  l.disconnect('a', 9000);
  l.tick(9000 + GRACE);
  assert.equal(messages.b.result.winner, 1);
  assert.equal(messages.b.result.reason, 'left');
  assert.equal(messages.b.alone, true);
  assert.equal(l.rooms.size, 0);
});

test('leaving and expiring rooms clear state without cross-room disruption', () => {
  const { l, act, messages } = setup();
  act('a','quick');
  act('a','leave');
  assert.equal(l.rooms.size, 0);
  act('a','create');
  act('b','practice');
  act('c','quick');
  l.tick(EXPIRY);
  assert.equal(messages.a.type,'home');
  assert.equal(messages.c.type,'home');
  assert.equal(messages.b.result.reason,'finish');
  l.tick(EXPIRY * 2);
  assert.equal(l.rooms.size, 0);
});
