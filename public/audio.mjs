const SOURCES = ['start', 'boost', 'combo', 'lead', 'win'];
// Higher priority interrupts; equal or lower priority is dropped while a line is active.
const PRIORITY = { boost: 1, combo: 1, lead: 2, start: 3, win: 3 };
const VOICE_GAP = .7;
const REPEAT_GAP = { boost: 6, combo: 9, lead: 7, start: 0, win: 0 };

const STEP = 60 / 118 / 4;
const SWING = STEP * .14;
const LOOKAHEAD = .14;
const LEVEL = { race: .5, lobby: .3, ducked: .17 };
// Eight bars in D minor: Dm9, B♭maj9, Fmaj9, C6/9, Gm9, Am7, B♭maj9, C9sus.
const CHORDS = [
  { root: 38, notes: [57, 60, 64, 65] }, { root: 34, notes: [57, 60, 62, 65] },
  { root: 41, notes: [57, 60, 64, 67] }, { root: 36, notes: [55, 57, 62, 64] },
  { root: 43, notes: [57, 58, 62, 65] }, { root: 45, notes: [55, 60, 64, 67] },
  { root: 34, notes: [57, 60, 62, 65] }, { root: 36, notes: [55, 58, 62, 65] }
];
const COMP = { 0: 1, 3: .62, 6: .78, 10: .7, 13: .5 };
const BASS = { 2: 0, 3: 0, 6: 0, 7: 12, 10: 0, 11: 7, 14: 0, 15: 12 };
const LEAD_LINE = { 0: 76, 6: 74, 10: 72, 16: 69, 26: 72, 32: 74, 38: 72, 42: 67, 48: 69, 58: 64 };
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

let context, master, sfx, music, tune, voices, echo, noiseBuffer, timer, wind, windTone, turbine, turbineTone;
let enabled = localStorage.getItem('sound') !== 'off';
let racing = false, step = 0, nextStep = 0, pace = 0;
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
  // The whole mix opens up with speed, like a filter sweep under a DJ's hand.
  tune = context.createBiquadFilter();
  tune.type = 'lowpass';
  tune.Q.value = .6;
  tune.frequency.value = 1400;
  tune.connect(music);

  echo = context.createDelay(1);
  echo.delayTime.value = STEP * 3;
  const feedback = gain(.34, echo);
  echo.connect(feedback);
  echo.connect(gain(.5, tune));

  noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  drone();
  for (const name of SOURCES) {
    loading.set(name, fetch(`/assets/vo_${name}.mp3`)
      .then(response => { if (!response.ok) throw Error(`vo_${name}.mp3 ${response.status}`); return response.arrayBuffer(); })
      .then(bytes => context.decodeAudioData(bytes))
      .then(buffer => lines.set(name, buffer))
      .catch(error => console.warn('语音未载入', error)));
  }
}

/** Continuous wind and turbine beds; setPace moves their level and pitch. */
function drone() {
  wind = gain(.0001, sfx);
  windTone = context.createBiquadFilter();
  windTone.type = 'bandpass';
  windTone.Q.value = .5;
  windTone.connect(wind);
  const air = context.createBufferSource();
  air.buffer = noiseBuffer;
  air.loop = true;
  air.connect(windTone);
  air.start();
  turbine = gain(.0001, sfx);
  turbineTone = [1, 1.503, 4.01].map((ratio, i) => {
    const osc = context.createOscillator();
    osc.type = i ? 'sine' : 'triangle';
    osc.connect(gain([.5, .25, .07][i], turbine));
    osc.start();
    return { osc, ratio };
  });
  settle();
}

function settle() {
  const now = context.currentTime, on = racing ? pace : 0;
  wind.gain.setTargetAtTime(on ? .035 + on * .075 : .0001, now, .25);
  windTone.frequency.setTargetAtTime(420 + on * 1100, now, .3);
  turbine.gain.setTargetAtTime(on ? .02 + on * .035 : .0001, now, .25);
  for (const { osc, ratio } of turbineTone) osc.frequency.setTargetAtTime((78 + on * 74) * ratio, now, .35);
  tune.frequency.setTargetAtTime(racing ? 1500 + on * on * 9500 : 1300, now, .4);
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

/** Two-operator FM: a soft bark on the attack, then a pure, bell-like body. */
function rhodes(target, midi, at, length, level) {
  const f = hz(midi), carrier = context.createOscillator(), modulator = context.createOscillator();
  carrier.frequency.value = f;
  modulator.frequency.value = f * 2;
  const depth = context.createGain();
  depth.gain.setValueAtTime(f * 1.5 * (.4 + level * 8), at);
  depth.gain.exponentialRampToValueAtTime(f * .08, at + .45);
  modulator.connect(depth);
  depth.connect(carrier.frequency);
  carrier.connect(envelope(target, at, level, .006, length));
  for (const osc of [carrier, modulator]) { osc.start(at); osc.stop(at + length + .02); }
  tone(target, 'sine', f * 5.98, f * 5.98, at, .09, level * .12, .002);
}

function sequence(i, start) {
  const beat = i % 16, bar = Math.floor(i / 16), chord = CHORDS[bar % CHORDS.length];
  const at = start + (beat % 2 ? SWING : 0), drums = racing && bar >= 1;
  if (drums) {
    if (beat % 4 === 0) tone(music, 'sine', 118, 43, at, .24, .7, .003);
    if (beat % 8 === 4) {
      hiss(music, 'bandpass', 1750, 1650, at, .05, .3, .001, 5);
      tone(music, 'triangle', 820, 790, at, .035, .2, .001);
    }
    if (bar % 4 === 3 && beat === 15) hiss(music, 'bandpass', 1750, 1650, at, .04, .14, .001, 5);
    if (beat % 4 === 2) hiss(tune, 'highpass', 7600, 7200, at, .11, .11);
    else hiss(tune, 'highpass', 9200, 9200, at, .024, beat % 2 ? .035 : .055);
  }

  const comp = COMP[beat];
  if (comp && (racing || beat === 0 || beat === 6)) {
    chord.notes.forEach((n, k) => rhodes(tune, n, at + k * .006, beat ? STEP * 3.4 : STEP * 9, .075 * comp));
    if (beat === 6) for (const n of chord.notes) rhodes(echo, n, at, STEP * 2, .03);
  }
  // Deep sub stays clear of the kick, so the low end breathes on its own.
  if (beat in BASS && (racing || beat === 2 || beat === 10)) {
    const f = hz(chord.root + BASS[beat]);
    tone(music, 'sine', f, f, at, STEP * (racing ? 1.3 : 5), .3, .01);
    if (racing) tone(tune, 'triangle', f * 2, f * 2, at, STEP, .07, .006, 700);
  }
  if (beat === 0) for (const n of chord.notes) tone(tune, 'sawtooth', hz(n), hz(n) * 1.003, at, STEP * 15.5, .012, .5, 900);

  const melody = racing && bar % 16 >= 8 && LEAD_LINE[i % 64];
  if (melody) {
    tone(tune, 'triangle', hz(melody), hz(melody), at, STEP * 6, .075, .03);
    tone(echo, 'sine', hz(melody), hz(melody), at, STEP * 4, .06, .03);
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
  const on = enabled && !document.hidden, volume = LEVEL[racing ? 'race' : 'lobby'];
  if (on && !timer) {
    timer = setInterval(schedule, 30);
    schedule();
  } else if (!on && timer) {
    clearInterval(timer);
    timer = null;
    level(music, .0001, .06);
  }
  if (on) level(music, volume, .4);
  settle();
}

function say(name) {
  const buffer = lines.get(name), now = context.currentTime;
  if (!buffer) return false;
  const busy = current && now < current.until;
  if (busy && PRIORITY[name] <= PRIORITY[current.name]) return false;
  if (!busy && now < quietUntil && PRIORITY[name] < 2) return false;
  if (now - (lastSaid[name] ?? -Infinity) < REPEAT_GAP[name]) return false;
  if (busy) current.source.stop();

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(voices);
  source.start(now);
  const until = now + buffer.duration;
  current = { name, source, until };
  quietUntil = until + VOICE_GAP;
  lastSaid[name] = now;

  music.gain.cancelScheduledValues(now);
  if (timer) {
    music.gain.setTargetAtTime(LEVEL.ducked, now, .08);
    music.gain.setTargetAtTime(LEVEL[racing ? 'race' : 'lobby'], until, .3);
  }
  return true;
}

const sounds = {
  click: at => tone(sfx, 'sine', 620, 540, at, .045, .1, .002),
  turn(at) {
    hiss(sfx, 'bandpass', 520, 1900, at, .2, .17, .05, 1.1);
    tone(sfx, 'sine', 128, 96, at, .18, .1, .02);
  },
  count: at => tone(sfx, 'sine', 587, 587, at, .16, .16, .003),
  go(at) {
    tone(sfx, 'sine', 880, 880, at, .6, .16, .003);
    hiss(sfx, 'lowpass', 300, 2600, at, .8, .2, .2);
  },
  star(at, combo) {
    // Struck glass, climbing the pentatonic of the current key with the combo.
    const note = hz(81 + [0, 0, 3, 5, 8, 10, 12][Math.min(6, combo)]);
    tone(sfx, 'sine', note, note, at, .5, .15, .002);
    tone(sfx, 'sine', note * 2.76, note * 2.76, at, .22, .04, .001);
    tone(sfx, 'sine', note * 5.4, note * 5.4, at, .08, .018, .001);
  },
  ring(at) {
    hiss(sfx, 'bandpass', 380, 1500, at, .3, .26, .07, 1);
    for (const n of [62, 69]) tone(sfx, 'sine', hz(n), hz(n), at, .32, .07, .03);
  },
  charged: at => [69, 74, 76].forEach((n, i) => rhodes(sfx, n, at + i * .07, .5, .08)),
  boost(at) {
    tone(sfx, 'sine', 96, 34, at, .9, .5, .01);
    hiss(sfx, 'lowpass', 260, 3400, at, 1.1, .34, .16);
    tone(sfx, 'triangle', 150, 420, at, .9, .06, .2);
  },
  shield(at) {
    tone(sfx, 'sine', 392, 294, at, .3, .16, .004);
    hiss(sfx, 'bandpass', 2200, 800, at, .18, .12, .004, 1.5);
  },
  storm(at) {
    tone(sfx, 'triangle', 130, 36, at, .5, .5, .003);
    for (let i = 0; i < 5; i++) hiss(sfx, 'bandpass', 2400 - i * 280, 700, at + i * .05, .04, .26, .001, 5);
  },
  lost: at => [65, 62].forEach((n, i) => tone(sfx, 'sine', hz(n), hz(n), at + i * .11, .24, .11, .005)),
  crown: at => [74, 77, 81, 84].forEach((n, i) => rhodes(sfx, n, at + i * .065, .8, .09)),
  finish: at => [62, 69, 72, 76, 77].forEach((n, i) => rhodes(sfx, n, at + i * .09, 2, .09))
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
/** 0…1 speed feel: 0.55 at race pace, 1 in overdrive. */
export function setPace(value) {
  if (value === pace) return;
  pace = value;
  if (context) settle();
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
