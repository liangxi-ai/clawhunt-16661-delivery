import test from 'node:test';
import assert from 'node:assert/strict';
import { Race, course } from '../lib/race.mjs';
import { COUNTDOWN, DURATION, BOOST, FLIGHT, position } from '../public/rules.mjs';

function fixture(...items) {
  const race = new Race(['a', 'b'], -COUNTDOWN);
  race.waves = items.map((kind, i) => ({ at: (i + 1) * 1000, items: [[2, kind]] }));
  return race;
}

test('course always leaves a reachable scoring route, speeds up, adds hazards', () => {
  const waves = course(Math.random);
  let last = 2;
  for (const {at, items} of waves) {
    assert.equal(new Set(items.map(([lane]) => lane)).size, items.length);
    assert.equal(items.length, at < 30000 ? 3 : 4);
    assert.ok(Math.abs(last - items[0][0]) <= 1);
    assert.ok(at < DURATION);
    last = items[0][0];
  }
  assert.ok(waves.length > 55);
  assert.ok(waves.at(-1).at - waves.at(-2).at < waves[1].at - waves[0].at);
});

test('no teleporting or scoring from input; collisions use the crossing instant', () => {
  const r = fixture('star', 'star');
  const p = r.players[0];
  for (const lane of [-1, 0, 4, 8, 1.5, '0', null]) r.input(0, {op:'steer', lane, points: 1000}, 0);
  r.input(0, {op:'steer', lane:1}, -10);
  assert.equal(p.target, 2);
  assert.equal(p.points, 0);
  r.input(0, {op:'steer', lane:1}, 990);
  assert.equal(position(p, 990 + FLIGHT / 2), 1.5);
  r.tick(2200);
  assert.equal(p.points, 10);
  assert.equal(p.combo, 0);
  assert.equal(r.players[1].points, 22);
});

test('boost requires three rings, shields storms, doubles stars and expires', () => {
  const r = fixture('ring','ring','ring','storm','star','star','storm');
  const p = r.players[0];
  r.input(0, {op:'boost'}, 2300);
  assert.equal(p.boost, 0);
  r.input(0, {op:'boost'}, 3100);
  assert.equal(p.boost, 3100 + BOOST);
  assert.equal(p.charge, 0);
  r.tick(6000);
  assert.equal(p.points, 15 + 32 + 36);
  assert.equal(p.hits, 0);
  assert.equal(r.players[1].hits, 1);
  r.tick(7000);
  assert.equal(p.points, 68);
  assert.equal(p.hits, 1);
  assert.equal(p.combo, 0);
});

test('crown splits, boosted priority wins, two boosts split equally', () => {
  for (const [count, scores] of [[0,[45,45]], [1,[75,15]], [2,[45,45]]]) {
    const r = fixture('ring','ring','ring','crown');
    for (let i = 0; i < count; i++) r.input(i, {op:'boost'}, 3200);
    r.tick(DURATION);
    assert.deepEqual(r.players.map(p => p.points), scores);
    assert.equal(r.result.winner, count === 1 ? 0 : null);
  }
});

test('storm floors scores, combo caps bonus, result is final', () => {
  const r = fixture('storm', ...Array(8).fill('star'));
  r.tick(DURATION);
  assert.equal(r.players[0].points, 130);
  assert.equal(r.players[0].best, 8);
  assert.equal(r.result.reason, 'finish');
  r.input(0, {op:'steer',lane:3}, DURATION + 100);
  assert.equal(r.players[0].target, 2);
});
