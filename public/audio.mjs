const voices = { go:'飞行员，出发！', combo:'完美穿环！', finish:'抵达终点！' };
let context;
let enabled = localStorage.getItem('sound') !== 'off';
let voice;
const speech = window.speechSynthesis;
function chooseVoice() {
  voice = speech?.getVoices().find(v => v.localService && /^zh[-_]CN/i.test(v.lang));
}
chooseVoice();
speech?.addEventListener('voiceschanged', chooseVoice);

function bell(hz, duration, start = 0, level = .1, end = hz) {
  if (!enabled || !context) return;
  const t = context.currentTime + start;
  for (const [multiple, volume, length] of [[1,1,1], [2,.24,.6], [3.02,.09,.31]]) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.setValueAtTime(hz * multiple, t);
    tone.frequency.exponentialRampToValueAtTime(end * multiple, t + duration * length);
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(level * volume, t + .009);
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration * length);
    tone.connect(gain).connect(context.destination);
    tone.start(t);
    tone.stop(t + duration * length + .01);
  }
}

export function unlock() {
  if (!enabled || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume();
}
export function soundOn() { return enabled; }
export function toggle() {
  enabled = !enabled;
  localStorage.setItem('sound', enabled ? 'on' : 'off');
  if (!enabled) { speech?.cancel(); context?.suspend(); }
  else { unlock(); play('click'); }
}
export function play(kind, combo = 0) {
  if (!enabled) return;
  if (voices[kind] && voice) {
    const line = new SpeechSynthesisUtterance(voices[kind]);
    line.voice = voice;
    line.rate = 1.12;
    line.volume = .75;
    speech.cancel();
    speech.speak(line);
  }
  if (kind === 'click') bell(410,.15,0,.085,720);
  if (kind === 'turn') bell(285,.115,0,.04,410);
  if (kind === 'count') bell(480,.3);
  if (kind === 'go' || kind === 'finish') [530,795,1060].forEach((n,i) => bell(n,.65,i*.11));
  if (kind === 'star' || kind === 'ring') {
    const n = (kind === 'star' ? 610 : 769) * (1 + Math.min(12, combo) * .038);
    bell(n,.32); bell(n*1.5,.39,.065,.06);
  }
  if (kind === 'storm' || kind === 'lost') { bell(240,.51,0,.14,55); bell(196,.33,.048,.12,72); }
  if (kind === 'boost' || kind === 'shield') { bell(260,.48,0,.12,1400); bell(460,.61,.075,.09,1600); }
  if (kind === 'crown' || kind === 'split') [630,945,1260,1575].forEach((n,i) => bell(n,.5,i*.055,.075));
}
