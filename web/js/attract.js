// Attract mode: after a period of inactivity on a menu screen, loop the media pack's
// attract videos/images (or a built-in PiShooter screen). Any input wakes it up.
import { store } from './store.js';
import { media } from './media.js';
import { TILES } from './engine/registry.js';
import { esc } from './ui/dom.js';

const IDLE_SCREENS = new Set(['home', 'results', 'stats', 'players']);

let timer = null;
let el = null;
let step = null;
let canStart = () => false;

function layer() {
  return document.getElementById('layer-attract');
}

function builtin() {
  const names = TILES.map((t) => t.name);
  let i = 0;
  const show = () => {
    if (!el) return;
    el.innerHTML = `<div class="attract-builtin">
      <div class="logo"><span class="logo-dart">◎</span> PI<span>SHOOTER</span><b class="logo-g3">G3</b></div>
      <div class="attract-game">${esc(names[i % names.length])}</div>
      <div class="attract-cta">Throw a dart or press any button to play</div></div>`;
    i++;
    step = setTimeout(show, 3500);
  };
  show();
}

function playlist(items) {
  let i = 0;
  const show = () => {
    if (!el) return;
    const it = items[i % items.length];
    i++;
    el.innerHTML = it.video
      ? `<video class="attract-media" src="${it.video}" autoplay muted playsinline></video>`
      : `<img class="attract-media" src="${it.image}" alt="">`;
    const v = el.querySelector('video');
    if (v) {
      const go = () => { clearTimeout(step); show(); };
      v.addEventListener('ended', go);
      v.addEventListener('error', go);
      step = setTimeout(go, 120000); // safety net for a stuck video
    } else {
      step = setTimeout(show, it.seconds * 1000);
    }
  };
  show();
}

export const attract = {
  get active() { return !!el; },

  // canStartFn() reports whether the app is on an idle-able screen with no dialog open.
  init(canStartFn) {
    canStart = canStartFn;
    this.poke();
  },

  // Call on every user input. Returns true when the input only woke attract mode up.
  poke() {
    clearTimeout(timer);
    const secs = Number(store.settings.attractAfter) || 0;
    if (secs > 0) timer = setTimeout(() => this.start(), secs * 1000);
    if (el) {
      this.stop();
      return true;
    }
    return false;
  },

  start(force = false) {
    if (el || (!force && !canStart())) { this.poke(); return; }
    el = document.createElement('div');
    el.className = 'attract';
    layer().appendChild(el);
    const items = media.attractItems();
    if (items.length) playlist(items); else builtin();
  },

  stop() {
    clearTimeout(step);
    if (el) el.remove();
    el = null;
  },

  isIdleScreen(name) { return IDLE_SCREENS.has(name); },
};
