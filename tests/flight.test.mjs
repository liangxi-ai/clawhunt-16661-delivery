import test from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../lib/race.mjs';

const CRIMSON = 'rgb(214 48 40)';

// Run the real SSE handler, 3D scene and Canvas 2D fallback (Node has no WebGL2). Animation frames only run when
// the test explicitly releases one, like a page throttled in a background tab.
async function page(t) {
  let now = 0, stream, observer, paints = 0, clears = 0;
  const frames = [], callouts = [], cards = [element(), element()];
  function element() {
    const parts = new Map();
    return Object.assign(new EventTarget(), {
      classList: {toggle() {}}, children: [], style: {},
      querySelector(name) {
        if (!parts.has(name)) parts.set(name, element());
        return parts.get(name);
      },
      querySelectorAll: () => [], setAttribute() {}, append() {}, replaceChildren() {}, remove() {}, animate: () => ({}),
      close() { this.open = false; }, showModal() { this.open = true; }
    });
  }
  const window = new EventTarget(), document = element();
  document.hidden = true;
  document.getElementById = document.querySelector;
  document.querySelectorAll = selector => selector === '.score' ? cards : [];
  document.createElement = element;
  const canvas = document.getElementById('flight');
  document.getElementById('callouts').append = line => callouts.push(line.textContent);
  let pixels;
  const context = {
    setTransform() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, arc() {},
    fill() { if (this.fillStyle === CRIMSON) pixels.storms++; },
    ellipse(x, y) { pixels.shadows.push([x, y]); },
    createLinearGradient: () => ({ addColorStop() {} }),
    clearRect(x,y,w,h) { paints++; pixels = {w,h,shadows:[],storms:0}; }
  };
  canvas.getContext = kind => kind === '2d' ? context : null;
  canvas.clientWidth = 1280; canvas.clientHeight = 720;
  canvas.parentElement = element();
  canvas.parentElement.querySelector('.controls').getBoundingClientRect = () => ({top:canvas.clientHeight-90});
  for (const name of ['width','height']) {
    let value;
    Object.defineProperty(canvas, name, {
      get: () => value,
      set(n) { value = n; clears++; pixels = null; } // even same-size writes erase a canvas
    });
  }
  const globals = {
    window, document, devicePixelRatio: 1, matchMedia: () => ({ matches:false }),
    localStorage: {getItem: () => 'off'},
    EventSource: class { constructor() { stream = this; } },
    ResizeObserver: class { constructor(fn) { observer = fn; } observe() {} },
    requestAnimationFrame: fn => frames.push(fn)
  };
  for (const [key,value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable:true, writable:true});
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  t.mock.method(performance, 'now', () => now);
  await import(`../public/app.mjs?test=${encodeURIComponent(t.name)}`);
  stream.onopen();
  const race = new Race(['远岸','暮潮'], 0, () => .5);
  return {
    canvas, callouts, document, window, frames, observer,
    get pixels() { return pixels; }, get paints() { return paints; }, get clears() { return clears; },
    push(at, overrides={}) {
      now = at;
      const msg = {type:'race', seat:0, round:1, ...race.snapshot(at), ...overrides};
      stream.onmessage({data:JSON.stringify(msg)});
    },
    frame(at) { now = at; frames.shift()(now); }
  };
}

test('background race paints immediately and stale SSE snapshots refresh without extra RAF loops', async t => {
  const p = await page(t);
  p.push(0);
  assert.equal(p.pixels?.shadows.length, 2, 'countdown must paint both cars even at performance.now() = 0');
  assert.equal(p.paints, 1);
  p.push(149);
  assert.equal(p.paints, 1);
  p.push(150);
  assert.equal(p.paints, 2);
  p.push(151);
  assert.equal(p.paints, 2);
  p.push(4200);
  assert.ok(p.pixels.storms > 0, 'the new wave, not the countdown snapshot, was drawn');
  assert.equal(p.document.getElementById('clock').textContent, '0:59');
  p.frame(4300);
  p.push(4400);
  assert.equal(p.paints, 4, 'a recent animation frame suppresses the fallback');
  p.push(4401, {round:2, seat:1, time:-3000});
  assert.equal(p.paints, 5, 'a rematch draws immediately');
  assert.equal(p.frames.length, 1);
});

test('visibilitychange, resize and ResizeObserver redraw current state even during storm hit-stop', async t => {
  const p = await page(t);
  p.push(4000, {effects:[{seat:0, at:1000, kind:'storm', points:-15}]});
  const writes = p.clears;
  p.observer();
  assert.equal(p.clears, writes);
  assert.equal(p.pixels.shadows.length, 2);
  const paints = p.paints;
  p.push(4005, {seat:1});
  p.canvas.clientWidth = 390; p.canvas.clientHeight = 844;
  globalThis.devicePixelRatio = 3;
  p.document.hidden = false;
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual([p.canvas.width,p.canvas.height], [780,1688]);
  assert.equal(p.paints, paints + 1);
  p.canvas.clientWidth = 844; p.canvas.clientHeight = 390;
  p.window.dispatchEvent(new Event('resize'));
  assert.deepEqual([p.pixels.w,p.pixels.h], [1688,780]);
  p.canvas.clientWidth = 800;
  p.observer();
  assert.equal(p.pixels.w, 1600);
  assert.equal(p.frames.length, 1);
});

test('zero layout retries, and the coast keeps cruising behind lobby and results on one RAF loop', async t => {
  const p = await page(t);
  p.canvas.clientWidth = 0;
  p.frame(10);
  p.push(20);
  assert.equal(p.paints, 0);
  p.canvas.clientWidth = 960;
  p.push(30);
  assert.equal(p.paints, 1);
  p.push(300, {result:{reason:'left', winner:1}});
  p.frame(400);
  assert.equal(p.paints, 2, 'the result panel sits over a live scene');
  p.push(500, {type:'home'});
  p.frame(600);
  assert.equal(p.paints, 3);
  assert.equal(p.pixels.shadows.length, 2, 'both prototypes appear in the lobby');
  assert.equal(p.frames.length, 1);
});

test('the local car follows its server lane on screen', async t => {
  const p = await page(t);
  const at = lane => [{from:lane, target:lane}, {from:2, target:2}].map(o => ({name:'远岸', moved:-160, points:0, combo:0, best:0, charge:0, boost:0, rings:0, crowns:0, hits:0, ready:false, ...o}));
  const gap = [];
  for (const [round, lane] of [[1, 0], [2, 4]]) {
    for (let i = 0; i < 30; i++) p.push(round * 10000 + i * 160, {round, time:1000 + i * 160, players:at(lane), effects:[]});
    gap.push(p.pixels.shadows[0][0] - p.pixels.shadows[1][0]);
  }
  assert.ok(gap[0] < -100 && gap[1] > 100, `lane 0 is left and lane 4 is right of the rival: ${gap}`);
});

test('combo, overdrive and overtake feedback comes from authoritative snapshots once per event', async t => {
  const p = await page(t);
  const pilot = (points, combo, boost = 0) => ({
    name:'远岸', from:2, target:2, moved:-160, points, combo, best:combo, charge:0, boost, rings:0, crowns:0, hits:0, ready:false
  });
  p.push(4000, {time:1000, players:[pilot(10,1), pilot(30,2)], effects:[]});
  const effects = [{seat:0, at:1900, kind:'star', points:20}];
  p.push(5000, {time:2000, players:[pilot(50,3,4000), pilot(30,0)], effects});
  for (const text of ['+20 超频', '取得领跑']) assert.ok(p.callouts.includes(text), text);
  assert.equal(p.document.getElementById('combo').querySelector('strong').textContent, '3');
  p.push(5200, {time:2200, players:[pilot(50,3,4000), pilot(30,0)], effects});
  assert.equal(p.callouts.filter(text => text === '+20 超频').length, 1);
});
