import test from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../lib/race.mjs';
import { HUES } from '../public/icons.mjs';

// Run the real SSE handler and canvas renderer. Animation frames only run when
// the test explicitly releases one, like a page throttled in a background tab.
async function page(t) {
  let now = 0, stream, observer, paints = 0, clears = 0;
  const frames = [], images = [], cards = [element(), element()];
  function element() {
    const parts = new Map();
    return Object.assign(new EventTarget(), {
      classList: {toggle() {}}, children: [], style: {},
      querySelector(name) {
        if (!parts.has(name)) parts.set(name, element());
        return parts.get(name);
      },
      querySelectorAll: () => [], setAttribute() {}, append() {}, replaceChildren() {},
      close() { this.open = false; }, showModal() { this.open = true; }
    });
  }
  const window = new EventTarget(), document = element();
  document.hidden = true;
  document.getElementById = document.querySelector;
  document.querySelectorAll = selector => selector === '.score' ? cards : [];
  document.createElement = element;
  const canvas = document.getElementById('flight');
  let pixels;
  const context = {
    setTransform() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, fill() {},
    stroke() { if (this.strokeStyle === HUES.storm) pixels.storms++; },
    measureText: text => ({ width: text.length * 20 }),
    fillRect() {}, strokeText() {}, ellipse() {}, arc() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    clearRect(x,y,w,h) { paints++; pixels = {w,h,planes:[],labels:[],storms:0}; },
    drawImage(image) { if (image.complete) pixels.planes.push(image.src); },
    fillText(text) { pixels.labels.push(text); }
  };
  canvas.getContext = () => context;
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
    Image: class { constructor() { this.complete = true; images.push(this); } },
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
  const race = new Race(['夜航','零号'], 0, () => .5);
  return {
    canvas, images, document, window, frames, observer,
    get pixels() { return pixels; }, get paints() { return paints; }, get clears() { return clears; },
    push(at, overrides={}) {
      now = at;
      const msg = {type:'race', seat:0, round:1, ...race.snapshot(at), ...overrides};
      stream.onmessage({data:JSON.stringify(msg)});
    },
    frame(at) { now = at; frames.shift()(now); }
  };
}

const duo = ['/assets/ship_aurora.png','/assets/ship_crimson.png'];

test('background race paints immediately and stale SSE snapshots refresh without extra RAF loops', async t => {
  const p = await page(t);
  p.push(0);
  assert.deepEqual(p.pixels?.planes, duo, 'countdown must paint even at performance.now() = 0');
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
  assert.deepEqual(p.pixels.planes, [...duo].reverse(), 'rematch draws the new local pilot immediately');
  assert.equal(p.frames.length, 1);
});

test('visibilitychange, resize and ResizeObserver redraw current state even during storm hit-stop', async t => {
  const p = await page(t);
  p.push(4000, {effects:[{seat:0, at:1000, kind:'storm', points:-15}]});
  const writes = p.clears;
  p.observer();
  assert.equal(p.clears, writes);
  assert.deepEqual(p.pixels.planes, duo);
  p.push(4005, {seat:1});
  p.canvas.clientWidth = 390; p.canvas.clientHeight = 844;
  globalThis.devicePixelRatio = 3;
  p.document.hidden = false;
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual([p.canvas.width,p.canvas.height], [780,1688]);
  assert.deepEqual(p.pixels.planes, [...duo].reverse(), 'resume uses the latest unpainted packet');
  p.canvas.clientWidth = 844; p.canvas.clientHeight = 390;
  p.window.dispatchEvent(new Event('resize'));
  assert.deepEqual([p.pixels.w,p.pixels.h], [844,390]);
  p.canvas.clientWidth = 800;
  p.observer();
  assert.equal(p.pixels.w, 800);
  assert.equal(p.frames.length, 1);
});

test('zero layout retries on the next snapshot, late images repaint, and finished races stay idle', async t => {
  const p = await page(t);
  p.canvas.clientWidth = 0;
  p.images[1].complete = false;
  p.push(0);
  assert.equal(p.paints, 0);
  p.canvas.clientWidth = 960;
  p.push(10);
  assert.deepEqual(p.pixels.planes, [duo[1]]);
  p.images[1].complete = true;
  p.images[1].onload();
  assert.deepEqual(p.pixels.planes, duo);
  const paints = p.paints;
  p.push(300, {result:{reason:'left', winner:1}});
  p.window.dispatchEvent(new Event('resize'));
  p.push(400, {type:'home'});
  p.observer();
  p.frame(500);
  assert.equal(p.paints, paints);
  assert.equal(p.frames.length, 1);
});

test('combo, overdrive and overtake feedback comes from authoritative snapshots once per event', async t => {
  const p = await page(t);
  const pilot = (points, combo, boost = 0) => ({
    name:'夜航', from:2, target:2, moved:-160, points, combo, best:combo, charge:0, boost, rings:0, crowns:0, hits:0, ready:false
  });
  p.push(4000, {time:1000, players:[pilot(10,1), pilot(30,2)], effects:[]});
  const effects = [{seat:0, at:1900, kind:'star', points:20}];
  p.push(5000, {time:2000, players:[pilot(50,3,4000), pilot(30,0)], effects});
  for (const text of ['+20 超频', '连击 ×3', '反超领航！']) assert.ok(p.pixels.labels.includes(text), text);
  p.push(5200, {time:2200, players:[pilot(50,3,4000), pilot(30,0)], effects});
  assert.equal(p.pixels.labels.filter(text => text === '+20 超频').length, 1);
});
