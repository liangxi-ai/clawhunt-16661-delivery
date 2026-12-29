import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

// Node has no Web Audio, so this records what the real module schedules on a
// controllable clock. Clip lengths approximate the bundled recordings.
const LENGTHS = { start: 2.78, boost: 1.8, combo: 1.9, lead: 1.92, win: 1.92 };
const spoken = [];
let context, oscillators = 0, loads = [];

class Node {
  gain = param(); frequency = param(); Q = param(); delayTime = param();
  threshold = param(); ratio = param(); playbackRate = param();
  connect(target) { return target; }
  start() { if (this.buffer?.name) spoken.push(this.buffer.name); }
  stop() { if (this.buffer?.name) spoken.push(`stop ${this.buffer.name}`); }
}
function param() {
  return { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
}
class AudioContext {
  state = 'running'; currentTime = 0; sampleRate = 8000; destination = {};
  constructor() { context = this; }
  createGain() { return new Node(); }
  createDelay() { return new Node(); }
  createBiquadFilter() { return new Node(); }
  createDynamicsCompressor() { return new Node(); }
  createBufferSource() { return new Node(); }
  createOscillator() { oscillators++; return new Node(); }
  createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
  async decodeAudioData(name) { return { name, duration: LENGTHS[name] }; }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
}

const document = Object.assign(new EventTarget(), { hidden: false });
const store = new Map();
Object.assign(globalThis, {
  document, window: { AudioContext }, AudioContext,
  localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
  fetch: async url => {
    loads.push(url);
    return { ok: true, arrayBuffer: async () => url.match(/vo_(\w+)\.mp3/)[1] };
  }
});
const audio = await import('../public/audio.mjs');

function visibility(hidden) {
  document.hidden = hidden;
  document.dispatchEvent(new Event('visibilitychange'));
}
// Listens for more than one beat, because the arrangement leaves rests between notes.
async function scheduled() {
  const before = oscillators;
  for (let i = 0; i < 8; i++) {
    context.currentTime += .12;
    await wait(35);
  }
  return oscillators - before;
}

test('voiceovers load from the package and never stack', async () => {
  audio.unlock();
  await wait(5);
  assert.deepEqual(loads.sort(), Object.keys(LENGTHS).map(name => `/assets/vo_${name}.mp3`).sort());
  for (const url of loads) assert.ok((await readFile(new URL('..' + url, import.meta.url))).length > 10000, url);

  context.currentTime = 10;
  audio.play('boost');
  audio.play('combo');
  assert.deepEqual(spoken, ['boost'], 'an equal-priority line is dropped, not layered');
  audio.play('lead');
  assert.deepEqual(spoken, ['boost', 'stop boost', 'lead'], 'a higher-priority line replaces the active one');
  context.currentTime = 12.2;
  audio.play('combo');
  assert.equal(spoken.length, 3, 'a short gap precedes minor lines');
  context.currentTime = 13;
  audio.play('combo');
  assert.equal(spoken.at(-1), 'combo');
  context.currentTime = 16;
  audio.play('combo');
  assert.equal(spoken.length, 4, 'the same line has its own cooldown');
  context.currentTime = 18.2;
  audio.play('lead');
  assert.equal(spoken.at(-1), 'lead', 'an overtake is announced even just after another line');
  audio.play('win');
  assert.equal(spoken.at(-1), 'win');
});

test('house soundtrack plays in lobby and race, but never while hidden or muted', async t => {
  t.after(() => { if (audio.soundOn()) audio.toggle(); });
  assert.ok(await scheduled() > 0, 'the lounge bed starts with the first tap');
  audio.setRacing(true);
  audio.setPace(1);
  assert.ok(await scheduled() > 0);

  visibility(true);
  assert.equal(context.state, 'suspended');
  assert.equal(await scheduled(), 0);
  audio.play('boost');
  assert.notEqual(spoken.at(-1), 'boost');
  visibility(false);
  await wait(5);
  assert.equal(context.state, 'running');
  assert.ok(await scheduled() > 0);

  audio.toggle();
  assert.equal(audio.soundOn(), false);
  assert.equal(store.get('sound'), 'off');
  assert.equal(context.state, 'suspended');
  visibility(true);
  visibility(false);
  assert.equal(context.state, 'suspended', 'returning to the tab must not undo mute');
  assert.equal(await scheduled(), 0);
  audio.toggle();
  await wait(5);
  assert.ok(await scheduled() > 0);

});
