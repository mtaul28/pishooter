// App shell: screen routing and a single input pipeline for keyboard, touch,
// hardware buttons and dart hits from the board.
import { net } from './net.js';
import { store } from './store.js';
import { audio } from './audio.js';
import { parseHit, MISS } from './engine/segments.js';
import { Match } from './engine/registry.js';
import * as ui from './ui/dom.js';
import { media } from './media.js';
import { attract } from './attract.js';
import home from './screens/home.js';
import setup from './screens/setup.js';
import game from './screens/game.js';
import results from './screens/results.js';
import players from './screens/players.js';
import settings from './screens/settings.js';
import calibrate from './screens/calibrate.js';
import stats from './screens/stats.js';

const SCREENS = { home, setup, game, results, players, settings, calibrate, stats };

export const app = {
  root: document.getElementById('app'),
  screen: null,
  name: '',

  go(name, params = {}) {
    if (this.screen && this.screen.leave) this.screen.leave();
    this.name = name;
    this.screen = SCREENS[name];
    this.root.className = `screen-${name}`;
    this.screen.enter(params);
  },

  // Unified actions: up down left right select select_hold back next undo miss menu.
  // A G3-style panel needs only UP, DOWN and a multifunction SELECT (hold = back / game menu).
  action(a) {
    audio.unlock();
    if (attract.poke()) return; // the input only woke the machine up
    if (ui.modalOpen()) { ui.modalAction(a); return; }
    if (this.screen.action && this.screen.action(a)) return;
    if (a === 'select_hold') a = 'back';
    if (['up', 'down', 'left', 'right'].includes(a)) { if (ui.nav(a)) audio.play('nav'); return; }
    if (a === 'select' || a === 'next') { ui.activate(); return; }
    if (a === 'back' || a === 'menu') { if (this.screen.back) this.screen.back(); else if (this.name !== 'home') this.go('home'); }
  },

  // A scored dart (from the board, the miss sensor, or a click on the on-screen board).
  dart(hit) {
    audio.unlock();
    if (!hit) return;
    if (attract.poke()) return;
    if (!ui.modalOpen() && this.screen.dart) { this.screen.dart(hit); return; }
    if (store.settings.boardNav) {
      const a = { 20: 'up', 3: 'down', 11: 'left', 6: 'right', 25: 'select' }[hit.number];
      if (a) this.action(a);
    }
  },

  setHwStatus(st) {
    store.hw = st;
    const el = document.getElementById('hw');
    if (!el) return;
    if (!net.online) {
      el.className = 'hw sim';
      el.textContent = 'Simulator mode';
    } else if (!st) {
      el.className = 'hw off';
      el.textContent = 'Server offline';
    } else {
      el.className = `hw ${st.state === 'connected' ? 'on' : st.state === 'disabled' ? 'sim' : 'off'}`;
      el.textContent = st.state === 'connected' ? `Board: ${st.detail || 'connected'}` : st.state === 'disabled' ? 'No board input (touch/keyboard)' : `Board: ${st.detail || st.state}`;
    }
    if (this.screen && this.screen.hwChanged) this.screen.hwChanged();
  },
};

// ---- keyboard ---------------------------------------------------------------------------
const CODEMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Numpad8: 'up', Numpad2: 'down', Numpad4: 'left', Numpad6: 'right', Numpad5: 'select',
  Enter: 'select', NumpadEnter: 'select', Space: 'select',
  NumpadAdd: 'next', NumpadSubtract: 'undo', NumpadMultiply: 'miss', NumpadDivide: 'menu', Numpad0: 'miss',
  Backspace: 'back', Escape: 'menu', Delete: 'undo',
  KeyN: 'next', KeyU: 'undo', KeyM: 'miss', KeyZ: 'undo',
};

// SELECT keys act on release so that holding them can mean "select_hold" (like the G3 button).
const HOLD_KEYS = new Set(['Enter', 'NumpadEnter', 'Space', 'Numpad5']);
const HOLD_MS = 700;
let holdTimer = null;

document.addEventListener('keydown', (e) => {
  const inText = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT');
  if (inText && !['Enter', 'NumpadEnter', 'Escape', 'ArrowUp', 'ArrowDown'].includes(e.code)) return;
  if (e.code === 'F11' || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = CODEMAP[e.code];
  if (!a) return;
  e.preventDefault();
  if (HOLD_KEYS.has(e.code)) {
    if (e.repeat || holdTimer) return;
    holdTimer = setTimeout(() => { holdTimer = 'fired'; app.action('select_hold'); }, HOLD_MS);
    return;
  }
  if (e.repeat && !['up', 'down', 'left', 'right'].includes(a)) return;
  app.action(a);
});

document.addEventListener('keyup', (e) => {
  if (!HOLD_KEYS.has(e.code) || !holdTimer) return;
  e.preventDefault();
  if (holdTimer !== 'fired') {
    clearTimeout(holdTimer);
    holdTimer = null;
    app.action('select');
  }
  holdTimer = null;
});

// Dev helpers for the browser console: dart('T20'), pishooter.action('next').
window.dart = (code) => app.dart(parseHit(code));
window.pishooter = app;

// ---- idle cursor hiding (kiosk) -----------------------------------------------------
let idleTimer = null;
document.addEventListener('pointermove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 4000);
});
// A tap that wakes attract mode must not also press whatever is underneath it.
let wokeAt = 0;
document.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (attract.poke()) {
    wokeAt = Date.now();
    e.preventDefault();
    e.stopPropagation();
  }
}, { capture: true });
document.addEventListener('click', (e) => {
  if (Date.now() - wokeAt < 600) { e.preventDefault(); e.stopPropagation(); }
}, { capture: true });

// ---- server messages ----------------------------------------------------------------------
function onMessage(msg) {
  switch (msg.type) {
    case 'hit': {
      if (app.screen.raw && app.screen.raw(msg.raw, msg.code)) return;
      if (!msg.code) { ui.toast(`Unmapped contact ${msg.raw} — run board calibration`); return; }
      if (msg.code.startsWith('BTN:')) app.action(msg.code.slice(4));
      else app.dart(parseHit(msg.code));
      break;
    }
    case 'button':
      if (app.screen.rawButton && app.screen.rawButton(msg.name)) return;
      app.action(msg.name);
      break;
    case 'miss':
      if (app.name === 'game') app.dart(MISS);
      break;
    case 'status':
      app.setHwStatus(msg.status);
      break;
    default:
      break;
  }
}

// ---- boot -----------------------------------------------------------------------------------
async function loadWithPin() {
  for (;;) {
    try {
      await store.load();
      return;
    } catch (e) {
      if (e.status !== 401) throw e;
      const pin = await ui.prompt({ title: 'Enter the PiShooter PIN', max: 12 });
      if (pin === null) {
        document.getElementById('app').innerHTML = '<div class="loading">PIN required</div>';
        throw e;
      }
      net.setPin(pin);
    }
  }
}

async function boot() {
  await loadWithPin();
  await media.load();
  attract.init(() => attract.isIdleScreen(app.name) && !ui.modalOpen());
  const hw = document.createElement('div');
  hw.id = 'hw';
  document.body.appendChild(hw);
  app.setHwStatus(store.hw);
  if (net.online) {
    net.connect({
      message: onMessage,
      status: (up) => { if (!up) app.setHwStatus(null); },
    });
  }
  app.go('home');

  const saved = store.loadCurrent();
  if (saved) {
    const ok = await ui.modal({
      title: 'Resume game?',
      html: `<p>An unfinished game of <b>${ui.esc(saved.title)}</b> was found.</p>`,
      buttons: [{ label: 'Resume', value: true, cls: 'primary' }, { label: 'Discard', value: false }],
    });
    if (ok) {
      try { app.go('game', { match: Match.restore(saved) }); return; } catch (e) { console.error(e); }
    }
    store.clearCurrent();
  }
}

boot();
