// Connection to the PiShooter server (hardware bridge + storage).
// When the page is opened without the server the app runs in offline/simulator mode.

const PIN_KEY = 'pishooter.pin';

// The project used to be called DartPi: carry browser-saved settings over to the new key names.
try {
  for (const k of Object.keys(localStorage)) {
    const nk = k.startsWith('dartpi.') && 'pishooter.' + k.slice(7);
    if (nk && localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k));
    if (nk) localStorage.removeItem(k);
  }
} catch { /* storage blocked */ }

function savedPin() {
  try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; }
}

export const net = {
  online: false,

  // PIN for phones/tablets when the server runs in LAN mode (not needed on the Pi itself).
  setPin(pin) {
    try { localStorage.setItem(PIN_KEY, pin); } catch { /* ignore */ }
  },
  ws: null,
  handlers: { message: () => {}, status: () => {} },

  async api(path, { method = 'GET', body, timeout = 4000 } = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (savedPin()) headers['X-PiShooter-Pin'] = savedPin();
      const res = await fetch(path, {
        method,
        signal: ctl.signal,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const err = new Error(`${method} ${path}: ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return res.status === 204 ? null : await res.json();
    } finally {
      clearTimeout(t);
    }
  },

  connect(handlers) {
    Object.assign(this.handlers, handlers);
    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const pin = savedPin();
      const ws = new WebSocket(`${proto}://${location.host}/ws${pin ? '?pin=' + encodeURIComponent(pin) : ''}`);
      this.ws = ws;
      ws.onopen = () => this.handlers.status(true);
      ws.onmessage = (e) => {
        try { this.handlers.message(JSON.parse(e.data)); } catch (err) { console.error(err); }
      };
      ws.onclose = () => {
        this.handlers.status(false);
        setTimeout(open, 2000);
      };
    };
    open();
  },

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  },
};
