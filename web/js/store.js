// Persistence. Uses the server when available, localStorage otherwise.
import { net } from './net.js';

const LS = {
  get(k, d) {
    try { const v = localStorage.getItem('pishooter.' + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('pishooter.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
  },
  del(k) {
    try { localStorage.removeItem('pishooter.' + k); } catch { /* ignore */ }
  },
};

export const DEFAULT_SETTINGS = {
  volume: 0.8,
  sfx: true,
  voice: 'auto',        // off | auto | browser | system
  autoNext: 0,          // seconds; 0 = wait for the player-change button
  boardNav: true,       // use the dartboard to navigate menus
  showBoard: true,      // show the dartboard on the game screen
  clickBoard: true,     // allow clicking/tapping the on-screen board to score
  hitFlash: true,
  layout: 'arcade',     // game screen: 'arcade' (G3-style) or 'classic'
  mediaPack: true,      // use the local media pack (award animations) when one is installed
  hitAnims: true,       // per-dart hit animations from the media pack
  attractAfter: 180,    // seconds idle on a menu before attract mode; 0 = off
};

export const store = {
  settings: { ...DEFAULT_SETTINGS },
  players: [],
  mapping: {},
  input: null,
  gpio: null,
  hw: null,

  async load() {
    try {
      const st = await net.api('/api/state', { timeout: 2500 });
      net.online = true;
      this.settings = { ...DEFAULT_SETTINGS, ...(st.config.ui || {}) };
      this.input = st.config.input;
      this.gpio = st.config.gpio;
      this.players = st.players || [];
      this.mapping = st.mapping || {};
      this.hw = st.status;
    } catch (e) {
      if (e.status === 401) throw e; // server wants a PIN (LAN client)
      net.online = false;
      this.settings = { ...DEFAULT_SETTINGS, ...LS.get('settings', {}) };
      this.players = LS.get('players', []);
      this.mapping = {};
    }
  },

  async saveSettings() {
    if (net.online) await net.api('/api/config', { method: 'PUT', body: { ui: this.settings } });
    else LS.set('settings', this.settings);
  },

  async saveInput(input, gpio) {
    this.input = input;
    if (gpio) this.gpio = gpio;
    if (net.online) await net.api('/api/config', { method: 'PUT', body: { input, ...(gpio ? { gpio } : {}) } });
  },

  async savePlayers() {
    if (net.online) await net.api('/api/players', { method: 'PUT', body: this.players });
    else LS.set('players', this.players);
  },

  async saveMapping(mapping) {
    this.mapping = mapping;
    if (net.online) await net.api('/api/mapping', { method: 'PUT', body: mapping });
  },

  async addHistory(rec) {
    if (net.online) {
      try { await net.api('/api/history', { method: 'POST', body: rec }); return; } catch { /* fall back */ }
    }
    const h = LS.get('history', []);
    h.push(rec);
    LS.set('history', h.slice(-500));
  },

  async history(limit = 1000) {
    if (net.online) {
      try { return await net.api(`/api/history?limit=${limit}`); } catch { /* fall back */ }
    }
    return LS.get('history', []).slice(-limit);
  },

  // In-progress match, for crash/power-loss resume. Always local (fast, per kiosk).
  saveCurrent(data) { LS.set('current', data); },
  loadCurrent() { return LS.get('current', null); },
  clearCurrent() { LS.del('current'); },

  lastSetup(tileId) { return LS.get('setup.' + tileId, null); },
  saveSetup(tileId, v) { LS.set('setup.' + tileId, v); },
  lastRoster() { return LS.get('roster', null); },
  saveRoster(v) { LS.set('roster', v); },
};
