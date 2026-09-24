// Synthesised sound effects (no audio assets needed) and a voice announcer.
import { net } from './net.js';
import { store } from './store.js';

let ctx = null;
let master = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  master.gain.value = store.settings.volume ?? 0.8;
  return ctx;
}

function tone(freq, t0, dur, { type = 'square', gain = 0.18, slide = 0, attack = 0.005 } = {}) {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  const start = c.currentTime + t0;
  o.frequency.setValueAtTime(freq, start);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(master);
  o.start(start);
  o.stop(start + dur + 0.02);
}

function noise(t0, dur, gain = 0.2) {
  const c = ac();
  if (!c) return;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = c.createBufferSource();
  const g = c.createGain();
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 2400;
  g.gain.value = gain;
  src.buffer = buf;
  src.connect(f).connect(g).connect(master);
  src.start(c.currentTime + t0);
}

const SFX = {
  click: () => tone(1400, 0, 0.04, { type: 'sine', gain: 0.08 }),
  nav: () => tone(900, 0, 0.03, { type: 'sine', gain: 0.05 }),
  hit1: () => { noise(0, 0.08, 0.25); tone(660, 0, 0.12, { type: 'triangle', gain: 0.2 }); },
  hit2: () => { noise(0, 0.08, 0.25); tone(660, 0, 0.1, { type: 'triangle' }); tone(990, 0.08, 0.14, { type: 'triangle' }); },
  hit3: () => { noise(0, 0.08, 0.25); [660, 880, 1320].forEach((f, i) => tone(f, i * 0.07, 0.14, { type: 'triangle' })); },
  bull: () => { noise(0, 0.1, 0.3); tone(400, 0, 0.35, { type: 'sawtooth', gain: 0.12, slide: 3 }); },
  dbull: () => { noise(0, 0.1, 0.3); tone(300, 0, 0.45, { type: 'sawtooth', gain: 0.14, slide: 4 }); tone(1200, 0.3, 0.3, { type: 'square', gain: 0.08 }); },
  miss: () => tone(180, 0, 0.18, { type: 'sine', gain: 0.15, slide: 0.6 }),
  dead: () => { noise(0, 0.06, 0.18); tone(330, 0, 0.08, { type: 'sine', gain: 0.1 }); },
  bust: () => [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.16, 0.22, { type: 'sawtooth', gain: 0.14 })),
  close: () => [523, 784].forEach((f, i) => tone(f, i * 0.08, 0.16, { type: 'square', gain: 0.1 })),
  next: () => [784, 523].forEach((f, i) => tone(f, i * 0.09, 0.12, { type: 'sine', gain: 0.12 })),
  award: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.2, { type: 'square', gain: 0.1 })),
  big: () => {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.08, 0.3, { type: 'square', gain: 0.1 }));
    [262, 330, 392].forEach((f) => tone(f, 0.5, 0.8, { type: 'sawtooth', gain: 0.06 }));
  },
  win: () => {
    const seq = [523, 523, 523, 659, 784, 659, 784, 1047];
    const tt = [0, 0.12, 0.24, 0.36, 0.6, 0.78, 0.9, 1.1];
    seq.forEach((f, i) => tone(f, tt[i], i === seq.length - 1 ? 0.8 : 0.16, { type: 'square', gain: 0.12 }));
    [262, 330, 392, 523].forEach((f) => tone(f, 1.1, 0.9, { type: 'triangle', gain: 0.08 }));
  },
  error: () => tone(150, 0, 0.25, { type: 'square', gain: 0.1 }),
  learn: () => [880, 1320].forEach((f, i) => tone(f, i * 0.06, 0.1, { type: 'sine', gain: 0.15 })),
};

let voices = [];
function loadVoices() {
  try { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch { voices = []; }
}
if (window.speechSynthesis) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}

export const audio = {
  unlock() { ac(); },

  play(name) {
    if (!store.settings.sfx) return;
    try { SFX[name] && SFX[name](); } catch (e) { console.warn(e); }
  },

  say(text, { interrupt = true } = {}) {
    const mode = store.settings.voice;
    if (!text || mode === 'off') return;
    const browserOk = window.speechSynthesis && voices.length > 0;
    if ((mode === 'browser' || mode === 'auto') && browserOk) {
      if (interrupt) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const en = voices.find((v) => /en[-_](GB|US)/i.test(v.lang)) || voices[0];
      if (en) u.voice = en;
      u.rate = 1.05;
      u.volume = store.settings.volume ?? 0.8;
      speechSynthesis.speak(u);
    } else if ((mode === 'system' || mode === 'auto') && net.online) {
      net.api('/api/speak', { method: 'POST', body: { text } }).catch(() => {});
    }
  },
};
