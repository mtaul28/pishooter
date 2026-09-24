// Connection to the DartPi server (hardware bridge + storage).
// When the page is opened without the server the app runs in offline/simulator mode.

export const net = {
  online: false,
  ws: null,
  handlers: { message: () => {}, status: () => {} },

  async api(path, { method = 'GET', body, timeout = 4000 } = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(path, {
        method,
        signal: ctl.signal,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
      return res.status === 204 ? null : await res.json();
    } finally {
      clearTimeout(t);
    }
  },

  connect(handlers) {
    Object.assign(this.handlers, handlers);
    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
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
