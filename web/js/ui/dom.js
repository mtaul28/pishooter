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

// ---- focus highlight ------------------------------------------------------------------
// The selected item carries an .is-focus class as well as :focus. While the browser window itself
// is unfocused (e.g. a system popup on the Pi) :focus stops matching and focus events don't fire,
// which would leave button-only players with no visible selection.
let marked = null;
function mark(el) {
  if (marked === el) return;
  if (marked) marked.classList.remove('is-focus');
  marked = el && el.matches && el.matches('[data-f]') ? el : null;
  if (marked) marked.classList.add('is-focus');
}

export function focusOn(el, opts) {
  el.focus(opts);
  mark(el);
}

document.addEventListener('focusin', (e) => mark(e.target)); // mouse, touch, Tab
document.addEventListener('focusout', (e) => {
  // Focus moved to nothing on the page (a click on the background): drop the highlight.
  // If the whole window lost focus instead, keep it.
  const el = e.target;
  setTimeout(() => { if (el === marked && document.hasFocus() && document.activeElement !== el) mark(null); }, 0);
});

export function focusables(root = scope()) {
  return $$('[data-f]', root).filter(visible);
}

export function focusFirst(root = scope()) {
  const els = focusables(root);
  const pref = els.find((e) => e.hasAttribute('data-autofocus')) || els[0];
  if (pref) focusOn(pref, { preventScroll: false });
}

export function ensureFocus() {
  const els = focusables();
  if (!els.includes(document.activeElement)) focusFirst();
}

function focusEl(el) {
  focusOn(el, { preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Move focus. UP/DOWN walk every item in on-screen order (wrapping), so the whole UI works
// with the G3's UP / DOWN / SELECT buttons. LEFT/RIGHT jump to the nearest item that way.
export function nav(dir) {
  const els = focusables();
  if (!els.length) return false;
  const cur = document.activeElement;
  if (!els.includes(cur)) { focusFirst(); return true; }
  if (dir === 'up' || dir === 'down') {
    const i = els.indexOf(cur);
    focusEl(els[(i + (dir === 'down' ? 1 : -1) + els.length) % els.length]);
    return true;
  }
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
  if (best) { focusEl(best); return true; }
  return false;
}

// ---- option rows (setup & settings) ----------------------------------------------------------
// SELECT on an option row enters edit mode: UP/DOWN change the value, SELECT (or BACK) leaves it.
// LEFT/RIGHT change the value directly; a mouse click or tap steps to the next value.
export const optEdit = { key: null };

export function optionAction(a, attr, cycle) {
  const el = document.activeElement;
  const key = el && el.dataset ? el.dataset[attr] : null;
  if (!key) { optEdit.key = null; return false; }
  if (a === 'select') {
    optEdit.key = optEdit.key === key ? null : key;
    el.classList.toggle('editing', optEdit.key === key);
    return true;
  }
  if (a === 'left' || a === 'right') { cycle(key, a === 'left' ? -1 : 1); return true; }
  if (optEdit.key === key && (a === 'up' || a === 'down')) { cycle(key, a === 'up' ? 1 : -1); return true; }
  if (optEdit.key && (a === 'back' || a === 'select_hold')) {
    optEdit.key = null;
    el.classList.remove('editing');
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
  if (action === 'back' || action === 'menu' || action === 'select_hold') { m.close(null); return true; }
  return true;
}

// ---- on-screen keyboard prompt ---------------------------------------------------
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM', '1234567890'];
// Arcade-style letter spinner for the UP / DOWN / SELECT buttons.
const SPIN = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ' ', ...'0123456789', '⌫'];

export function prompt({ title, value = '', max = 16 }) {
  let val = value;
  let self = null;
  let spinning = false; // true once UP/DOWN are used: SELECT then means "next letter"
  const html = `<input class="osk-input" maxlength="${max}" value="${esc(value)}" spellcheck="false" autocomplete="off">
    <div class="osk-hint">Buttons: UP/DOWN pick a letter · SELECT next letter (on ⌫: go back a letter) · hold SELECT when done</div>
    <div class="osk">${KEYS.map((row) => `<div class="osk-row">${[...row].map((k) => `<button class="key" data-f data-k="${k}">${k}</button>`).join('')}</div>`).join('')}
    <div class="osk-row"><button class="key wide" data-f data-k="SPACE">Space</button><button class="key wide" data-f data-k="DEL">⌫ Delete</button></div></div>`;
  return modal({
    title, html, cls: 'osk-modal',
    buttons: [{ label: 'Done', value: 'ok', cls: 'primary' }, { label: 'Cancel', value: null }],
    onMount(el, entry) {
      self = entry;
      const input = el.querySelector('.osk-input');
      input.addEventListener('input', () => { val = input.value; spinning = false; });
      el.querySelector('.osk').addEventListener('click', (e) => {
        const k = e.target.closest('[data-k]');
        if (!k) return;
        spinning = false;
        val = val.replace(/⌫/g, '');
        const key = k.dataset.k;
        if (key === 'DEL') val = val.slice(0, -1);
        else if (key === 'SPACE') val = (val + ' ').slice(0, max);
        else val = (val + (val.length && !val.endsWith(' ') ? key.toLowerCase() : key)).slice(0, max);
        input.value = val;
      });
      setTimeout(() => input.focus(), 30);
    },
    onAction(a) {
      const input = self.el.querySelector('.osk-input');
      if (a === 'select_hold') { self.close('ok'); return true; }
      if (document.activeElement !== input) return false;
      if (a === 'up' || a === 'down') {
        spinning = true;
        if (!val) val = 'A'; // first letter
        else {
          const i = SPIN.indexOf(val.slice(-1).toUpperCase());
          val = val.slice(0, -1) + SPIN[(Math.max(i, 0) + (a === 'up' ? 1 : -1) + SPIN.length) % SPIN.length];
        }
        input.value = val;
        return true;
      }
      if (a === 'select') {
        if (!spinning) { self.close('ok'); return true; } // typed on a keyboard: Enter confirms
        // On ⌫: step back one letter (it stays editable). Otherwise start the next letter.
        if (val.endsWith('⌫')) val = val.slice(0, -1);
        else if (val && val.length < max) val += 'A';
        input.value = val;
        return true;
      }
      return false;
    },
  }).then((r) => (r === 'ok' ? val.replace(/⌫/g, '').trim() : null));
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
