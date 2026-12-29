const SOURCES = ['start', 'boost', 'combo', 'lead', 'win'];
// Higher priority interrupts; equal or lower priority is dropped while a line is active.
const PRIORITY = { boost: 1, combo: 1, lead: 2, start: 3, win: 3 };
const VOICE_GAP = .7;
const REPEAT_GAP = { boost: 6, combo: 9, lead: 7, start: 0, win: 0 };
// Skips leading silence and lands “出发” on the end of the 3-second countdown.
const START_OFFSET = .18, START_RATE = 1.05;

const STEP = 60 / 128 / 4;
const LOOKAHEAD = .14;
const CHORDS = [
  { root: 45, notes: [57, 60, 64, 69] }, { root: 41, notes: [57, 60, 65, 69] },
  { root: 48, notes: [55, 60, 64, 67] }, { root: 43, notes: [55, 59, 62, 67] },
  { root: 45, notes: [57, 60, 64, 71] }, { root: 41, notes: [57, 60, 65, 72] },
  { root: 38, notes: [57, 62, 65, 69] }, { root: 40, notes: [56, 59, 64, 68] }
];
const ARP = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2];
const LEAD_LINE = { 0: 76, 6: 74, 8: 72, 14: 71, 16: 69, 24: 72, 32: 67, 38: 69, 40: 72, 48: 74, 56: 71 };
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

let context, master, sfx, music, voices, echo, noiseBuffer, timer;
let enabled = localStorage.getItem('sound') !== 'off';
let racing = false, step = 0, nextStep = 0;
let current = null, quietUntil = 0;
const lastSaid = {};
const lines = new Map(), loading = new Map();

function gain(level, target) {
  const node = context.createGain();
  node.gain.value = level;
  node.connect(target);
  return node;
}

function build() {
  context = new AudioContext();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 5;
  limiter.connect(context.destination);
  master = gain(.9, limiter);
  sfx = gain(.8, master);
  voices = gain(1.15, master);
  music = gain(.0001, master);

  echo = context.createDelay(1);
  echo.delayTime.value = STEP * 3;
  const feedback = gain(.34, echo);
  echo.connect(feedback);
  echo.connect(gain(.4, music));

  noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  for (const name of SOURCES) {
    loading.set(name, fetch(`/assets/vo_${name}.mp3`)
      .then(response => { if (!response.ok) throw Error(`vo_${name}.mp3 ${response.status}`); return response.arrayBuffer(); })
      .then(bytes => context.decodeAudioData(bytes))
      .then(buffer => lines.set(name, buffer))
      .catch(error => console.warn('语音未载入', error)));
  }
}

function envelope(target, at, level, attack, length) {
  const node = context.createGain();
  node.gain.setValueAtTime(.0001, at);
  node.gain.exponentialRampToValueAtTime(level, at + attack);
  node.gain.exponentialRampToValueAtTime(.0001, at + length);
  node.connect(target);
  return node;
}

function tone(target, type, from, to, at, length, level, attack = .005, cutoff = 0) {
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + length);
  let output = envelope(target, at, level, attack, length);
  if (cutoff) {
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5;
    filter.frequency.setValueAtTime(cutoff, at);
    filter.frequency.exponentialRampToValueAtTime(cutoff * .3, at + length);
    filter.connect(output);
    output = filter;
  }
  osc.connect(output);
  osc.start(at);
  osc.stop(at + length + .02);
}

function hiss(target, type, from, to, at, length, level, attack = .003, q = .8) {
  const source = context.createBufferSource(), filter = context.createBiquadFilter();
  source.buffer = noiseBuffer;
  source.loop = true;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter).connect(envelope(target, at, level, attack, length));
  source.start(at, Math.random() * .5);
  source.stop(at + length + .02);
}

function sequence(i, at) {
  const beat = i % 16, chord = CHORDS[Math.floor(i / 16) % CHORDS.length], bar = Math.floor(i / 16);
  if (beat % 4 === 0) {
    tone(music, 'sine', 150, 44, at, .2, .85, .002);
    hiss(music, 'highpass', 3000, 3000, at, .012, .12);
  }
  if (beat % 8 === 4) {
    hiss(music, 'bandpass', 1900, 1300, at, .17, .42);
    tone(music, 'triangle', 220, 140, at, .1, .22);
  }
  hiss(music, 'highpass', 8200, 8200, at, beat % 4 === 2 ? .1 : .032, beat % 4 === 2 ? .15 : .065);
  if (bar % 8 === 7 && beat >= 12) hiss(music, 'bandpass', 900 + beat * 90, 600, at, .1, .34);

  // The bass rests under each kick, giving the off-beat pump.
  if (beat % 4) tone(music, 'sawtooth', hz(chord.root - 12 + (beat % 8 === 7 ? 12 : 0)), hz(chord.root - 12 + (beat % 8 === 7 ? 12 : 0)), at, STEP * .92, .34, .006, 620 + 260 * (beat % 4));

  const note = hz(chord.notes[ARP[beat]] + 12);
  tone(music, 'square', note, note, at, STEP * 1.1, .06, .004, 2600);
  tone(echo, 'square', note, note, at, STEP * .8, .035, .004, 2000);

  if (beat === 0) for (const n of chord.notes) tone(music, 'sawtooth', hz(n), hz(n) * 1.004, at, STEP * 15.5, .034, .22, 1100);
  const melody = bar % 16 >= 8 && LEAD_LINE[i % 64];
  if (melody) {
    tone(music, 'sawtooth', hz(melody), hz(melody), at, STEP * 5, .085, .02, 3200);
    tone(echo, 'sawtooth', hz(melody), hz(melody), at, STEP * 4, .04, .02, 2400);
  }
}

function schedule() {
  if (context.state !== 'running') return;
  if (nextStep < context.currentTime) nextStep = context.currentTime + .03;
  while (nextStep < context.currentTime + LOOKAHEAD) {
    sequence(step++, nextStep);
    nextStep += STEP;
  }
}

function level(node, value, seconds) {
  node.gain.cancelScheduledValues(context.currentTime);
  node.gain.setTargetAtTime(value, context.currentTime, seconds);
}

function syncMusic() {
  if (!context) return;
  const on = racing && enabled && !document.hidden;
  if (on && !timer) {
    level(music, .36, .12);
    timer = setInterval(schedule, 30);
    schedule();
  } else if (!on && timer) {
    clearInterval(timer);
    timer = null;
    level(music, .0001, .06);
  }
}

function say(name) {
  const buffer = lines.get(name), now = context.currentTime;
  if (!buffer) return false;
  const busy = current && now < current.until;
  if (busy && PRIORITY[name] <= PRIORITY[current.name]) return false;
  if (!busy && now < quietUntil && PRIORITY[name] < 2) return false;
  if (now - (lastSaid[name] ?? -Infinity) < REPEAT_GAP[name]) return false;
  if (busy) current.source.stop();

  const source = context.createBufferSource(), opening = name === 'start';
  source.buffer = buffer;
  source.playbackRate.value = opening ? START_RATE : 1;
  source.connect(voices);
  source.start(now, opening ? START_OFFSET : 0);
  const until = now + (buffer.duration - (opening ? START_OFFSET : 0)) / source.playbackRate.value;
  current = { name, source, until };
  quietUntil = until + VOICE_GAP;
  lastSaid[name] = now;

  music.gain.cancelScheduledValues(now);
  if (timer) {
    music.gain.setTargetAtTime(.17, now, .05);
    music.gain.setTargetAtTime(.36, until, .18);
  }
  return true;
}

const sounds = {
  click: at => tone(sfx, 'triangle', 880, 1320, at, .07, .16),
  turn(at) {
    hiss(sfx, 'bandpass', 700, 3400, at, .17, .3, .03, 1.6);
    tone(sfx, 'sawtooth', 190, 90, at, .14, .08, .01, 900);
  },
  count: at => tone(sfx, 'square', 440, 440, at, .13, .13, .004, 2400),
  go: at => tone(sfx, 'square', 880, 880, at, .42, .16, .004, 3200),
  star(at, combo) {
    const note = hz(81 + [0, 2, 4, 7, 9, 12][Math.min(5, combo)]);
    tone(sfx, 'sine', note, note, at, .34, .22, .003);
    tone(sfx, 'sine', note * 2.76, note * 2.76, at, .16, .07, .002);
    tone(sfx, 'triangle', note * 1.5, note * 1.5, at + .06, .3, .1, .003);
  },
  ring(at) {
    tone(sfx, 'triangle', 420, 980, at, .2, .22, .01);
    hiss(sfx, 'bandpass', 1200, 4200, at, .2, .12, .04, 3);
  },
  charged: at => [69, 76, 81].forEach((n, i) => tone(sfx, 'square', hz(n), hz(n), at + i * .06, .16, .09, .004, 3600)),
  boost(at) {
    tone(sfx, 'sine', 190, 32, at, .62, .75, .004);
    hiss(sfx, 'lowpass', 5200, 180, at, .72, .5, .004);
    tone(sfx, 'sawtooth', 110, 880, at, .55, .12, .05, 2600);
  },
  shield(at) {
    tone(sfx, 'sine', 1240, 620, at, .32, .2, .004);
    tone(sfx, 'triangle', 310, 930, at, .24, .14, .006);
  },
  storm(at) {
    tone(sfx, 'sawtooth', 240, 38, at, .42, .34, .003, 1600);
    for (let i = 0; i < 5; i++) hiss(sfx, 'bandpass', 2600 + i * 500, 900, at + i * .055, .045, .36, .002, 4);
  },
  lost: at => tone(sfx, 'square', 330, 150, at, .3, .14, .005, 1400),
  crown: at => [76, 81, 85, 88].forEach((n, i) => tone(sfx, 'triangle', hz(n), hz(n), at + i * .06, .42, .17, .004)),
  finish: at => [69, 72, 76, 81].forEach((n, i) => tone(sfx, 'sawtooth', hz(n), hz(n), at + i * .1, .7, .1, .008, 2800))
};
sounds.split = sounds.crown;

export function unlock() {
  if (!enabled || !window.AudioContext) return;
  if (!context) build();
  if (context.state === 'suspended' && !document.hidden) context.resume();
  syncMusic();
}
export function soundOn() { return enabled; }
export function toggle() {
  enabled = !enabled;
  localStorage.setItem('sound', enabled ? 'on' : 'off');
  if (enabled) { unlock(); play('click'); }
  else { syncMusic(); context?.suspend(); }
}
export function setRacing(on) {
  if (on && !racing) step = 0;
  racing = on;
  syncMusic();
}
// The first tap may start a race before the context runs or the clip is decoded.
async function opening() {
  const asked = performance.now();
  await Promise.all([context.resume(), loading.get('start')]);
  if (racing && enabled && !document.hidden && performance.now() - asked < 500) say('start');
}
export function play(kind, combo = 0) {
  if (kind === 'start' && enabled && context && !document.hidden) { opening(); return; }
  if (!enabled || !context || context.state !== 'running' || document.hidden) return;
  sounds[kind]?.(context.currentTime, combo);
  if (kind in PRIORITY) say(kind);
}

document.addEventListener('visibilitychange', () => {
  if (!context) return;
  if (document.hidden) { syncMusic(); context.suspend(); }
  else if (enabled) context.resume().then(syncMusic);
});
