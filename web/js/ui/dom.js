// DOM helpers: escaping, spatial focus navigation, modals, flashes, toasts, on-screen keyboard.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const modalLayer = () => document.getElementById('layer-modal');
const modals = [];

export function scope() {
  return modals.length ? modals[modals.length - 1].el : document.getElementById('app');
}

function visible(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !el.disabled;
}

export function focusables(root = scope()) {
  return $$('[data-f]', root).filter(visible);
}

export function focusFirst(root = scope()) {
  const els = focusables(root);
  const pref = els.find((e) => e.hasAttribute('data-autofocus')) || els[0];
  if (pref) pref.focus({ preventScroll: false });
}

export function ensureFocus() {
  const els = focusables();
  if (!els.includes(document.activeElement)) focusFirst();
}

// Move focus to the nearest focusable element in a direction.
export function nav(dir) {
  const els = focusables();
  if (!els.length) return false;
  const cur = document.activeElement;
  if (!els.includes(cur)) { focusFirst(); return true; }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of els) {
    if (el === cur) continue;
    const q = el.getBoundingClientRect();
    const x = q.left + q.width / 2, y = q.top + q.height / 2;
    const dx = x - cx, dy = y - cy;
    let main, cross;
    if (dir === 'left') { main = -dx; cross = Math.abs(dy); if (q.right > r.left + 2) continue; }
    else if (dir === 'right') { main = dx; cross = Math.abs(dy); if (q.left < r.right - 2) continue; }
    else if (dir === 'up') { main = -dy; cross = Math.abs(dx); if (q.bottom > r.top + 2) continue; }
    else { main = dy; cross = Math.abs(dx); if (q.top < r.bottom - 2) continue; }
    const score = main + cross * 2.5;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  return false;
}

export function activate() {
  const el = document.activeElement;
  if (el && el.hasAttribute('data-f')) { el.click(); return true; }
  return false;
}

// ---- modals ------------------------------------------------------------------
export function modalOpen() { return modals.length > 0; }

export function topModal() { return modals[modals.length - 1] || null; }

/**
 * Shows a modal and resolves with the chosen button's value (or null on back/cancel).
 * buttons: [{ label, value, cls }]
 */
export function modal({ title = '', html = '', buttons = [{ label: 'OK', value: true }], cls = '', onAction = null, onMount = null }) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = `modal-back ${cls}`;
    el.innerHTML = `<div class="modal">
      ${title ? `<h2>${esc(title)}</h2>` : ''}
      <div class="modal-body">${html}</div>
      <div class="modal-buttons">${buttons
        .map((b, i) => `<button class="btn ${b.cls || ''}" data-f data-i="${i}" ${i === 0 ? 'data-autofocus' : ''}>${esc(b.label)}</button>`)
        .join('')}</div></div>`;
    const entry = {
      el,
      onAction,
      close(v) {
        const idx = modals.indexOf(entry);
        if (idx >= 0) modals.splice(idx, 1);
        el.remove();
        const prev = modals[modals.length - 1];
        if (prev) focusFirst(prev.el);
        resolve(v);
      },
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (b && el.contains(b)) entry.close(buttons[Number(b.dataset.i)].value);
    });
    modals.push(entry);
    modalLayer().appendChild(el);
    onMount && onMount(el, entry);
    focusFirst(el);
  });
}

export const confirm = (title, html = '', yes = 'Yes', no = 'Cancel') =>
  modal({ title, html, buttons: [{ label: no, value: false }, { label: yes, value: true, cls: 'danger' }] });

// Handles a UI action while a modal is open. Returns true when consumed.
export function modalAction(action) {
  const m = topModal();
  if (!m) return false;
  if (m.onAction && m.onAction(action)) return true;
  if (['up', 'down', 'left', 'right'].includes(action)) { nav(action); return true; }
  if (action === 'select' || action === 'next') { activate(); return true; }
  if (action === 'back' || action === 'menu') { m.close(null); return true; }
  return true;
}

// ---- on-screen keyboard prompt ---------------------------------------------------
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM', '1234567890'];

export function prompt({ title, value = '', max = 16 }) {
  let val = value;
  let self = null;
  const html = `<input class="osk-input" maxlength="${max}" value="${esc(value)}" spellcheck="false" autocomplete="off">
    <div class="osk">${KEYS.map((row) => `<div class="osk-row">${[...row].map((k) => `<button class="key" data-f data-k="${k}">${k}</button>`).join('')}</div>`).join('')}
    <div class="osk-row"><button class="key wide" data-f data-k="SPACE">Space</button><button class="key wide" data-f data-k="DEL">⌫ Delete</button></div></div>`;
  return modal({
    title, html, cls: 'osk-modal',
    buttons: [{ label: 'Done', value: 'ok', cls: 'primary' }, { label: 'Cancel', value: null }],
    onMount(el, entry) {
      self = entry;
      const input = el.querySelector('.osk-input');
      input.addEventListener('input', () => { val = input.value; });
      el.querySelector('.osk').addEventListener('click', (e) => {
        const k = e.target.closest('[data-k]');
        if (!k) return;
        const key = k.dataset.k;
        if (key === 'DEL') val = val.slice(0, -1);
        else if (key === 'SPACE') val = (val + ' ').slice(0, max);
        else val = (val + (val.length && !val.endsWith(' ') ? key.toLowerCase() : key)).slice(0, max);
        input.value = val;
      });
      setTimeout(() => input.focus(), 30);
    },
    onAction(a) {
      // Enter while typing in the text box confirms.
      if (a === 'select' && document.activeElement && document.activeElement.classList.contains('osk-input')) {
        self.close('ok');
        return true;
      }
      return false;
    },
  }).then((r) => (r === 'ok' ? val.trim() : null));
}

// ---- flashes (big animated centre text) -----------------------------------------
const flashQueue = [];
let flashing = false;

export function flash(text, { cls = '', sub = '', ms = 1400 } = {}) {
  flashQueue.push({ text, cls, sub, ms });
  if (!flashing) nextFlash();
}

export function clearFlashes() {
  flashQueue.length = 0;
  document.getElementById('layer-flash').innerHTML = '';
  flashing = false;
}

function nextFlash() {
  const f = flashQueue.shift();
  const layer = document.getElementById('layer-flash');
  if (!f) { flashing = false; return; }
  flashing = true;
  layer.innerHTML = `<div class="flash ${f.cls}"><div class="flash-text">${esc(f.text)}</div>${f.sub ? `<div class="flash-sub">${esc(f.sub)}</div>` : ''}</div>`;
  setTimeout(() => {
    layer.innerHTML = '';
    nextFlash();
  }, f.ms);
}

// ---- toast -----------------------------------------------------------------------------
let toastTimer = null;
export function toast(text, ms = 2200) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
