// Board calibration: learn which raw matrix contact belongs to which segment.
//   wizard  - walk every segment (82 steps) and press it
//   buttons - learn board buttons that arrive as raw codes (e.g. Bluetooth boards)
//   test    - live view of mapped hits
import { app } from '../main.js';
import { store } from '../store.js';
import { audio } from '../audio.js';
import { CALIBRATION_ORDER, describeCode, parseHit, shortLabel } from '../engine/segments.js';
import { boardSVG } from '../ui/board.js';
import { esc, confirm, toast, focusFirst } from '../ui/dom.js';

// Board buttons arrive as single contacts (no press/release), so SELECT can't be held here:
// a separate MENU button covers "back / game menu".
const BUTTON_STEPS = [
  ['up', 'UP'],
  ['down', 'DOWN'],
  ['select', 'SELECT / PLAYER CHANGE'],
  ['menu', 'MENU / BACK'],
  ['undo', 'UNDO / BOUNCE-OUT'],
];

let mode = 'wizard';
let step = 0;
let mapping = {};
let lastRaw = '';
let lastAccept = 0;
let conflict = null;
let testLog = [];
let testCode = null;

const steps = () => (mode === 'buttons' ? BUTTON_STEPS.map((b) => 'BTN:' + b[0]) : CALIBRATION_ORDER);
const target = () => steps()[step];
const rawFor = (code) => Object.keys(mapping).filter((r) => mapping[r] === code);

function targetText(code) {
  if (code.startsWith('BTN:')) return `Press the board's ${BUTTON_STEPS.find((b) => 'BTN:' + b[0] === code)[1]} button`;
  return `Press ${describeCode(code).toUpperCase()}`;
}

function highlightFor(code) {
  if (!code || code.startsWith('BTN:')) return [];
  return [code];
}

function render() {
  if (mode === 'test') return renderTest();
  const code = target();
  const done = step >= steps().length;
  const learned = Object.values(mapping).filter((c) => (mode === 'buttons' ? c.startsWith('BTN:') : !c.startsWith('BTN:'))).length;
  app.root.innerHTML = `
    <div class="calib">
      <header class="page-head"><button class="btn back" data-f data-act="cancel">‹ Cancel</button>
        <div><h1>${mode === 'buttons' ? 'Learn board buttons' : 'Board calibration'}</h1>
        <div class="sub">${mode === 'buttons' ? 'For boards that send their buttons as contacts (e.g. Bluetooth boards). Controller buttons wired to the PiShooter firmware work without this.' : 'Press each highlighted segment firmly with a dart tip or your finger. Order: double, outer single, triple, inner single — clockwise from 20.'}</div></div></header>
      <div class="calib-body">
        <section class="calib-info">
          ${done ? '<div class="calib-target done">All done!</div><p>Save to store the mapping on the PiShooter.</p>'
            : `<div class="calib-step">Step ${step + 1} of ${steps().length}</div><div class="calib-target">${esc(targetText(code))}</div>
               <div class="calib-cur">${rawFor(code).length ? `Currently: contact ${esc(rawFor(code).join(', '))}` : 'Not mapped yet'}</div>`}
          ${conflict ? `<div class="calib-warn">Contact <b>${esc(conflict.raw)}</b> is already assigned to <b>${esc(describeCode(conflict.code))}</b>.<br>Check the dart hit the right segment, or assign anyway.</div>` : ''}
          <div class="calib-raw">Last contact: <b>${esc(lastRaw || '—')}</b> · ${learned} learned</div>
          <div class="calib-actions">
            ${conflict ? '<button class="btn primary" data-f data-act="force">Assign anyway</button>' : ''}
            ${done ? '' : '<button class="btn" data-f data-act="skip">Skip ▶</button>'}
            <button class="btn" data-f data-act="prev">◀ Back</button>
            <button class="btn primary" data-f data-act="save"${done ? ' data-autofocus' : ''}>💾 Save${done ? '' : ' now'}</button>
            ${mode === 'wizard' ? '<button class="btn danger" data-f data-act="clear">Clear all</button>' : ''}
          </div>
        </section>
        <aside class="calib-board">${boardSVG({ highlights: done ? [] : highlightFor(code) })}</aside>
      </div>
    </div>`;
  bind();
}

function renderTest() {
  const h = testCode && parseHit(testCode);
  app.root.innerHTML = `
    <div class="calib">
      <header class="page-head"><button class="btn back" data-f data-act="cancel">‹ Back</button>
        <div><h1>Board test</h1><div class="sub">Throw or press segments. Each contact shows what it maps to.</div></div></header>
      <div class="calib-body">
        <section class="calib-info">
          <div class="calib-target">${h ? esc(shortLabel(h)) : testCode ? esc(testCode) : 'Waiting for a hit…'}</div>
          <div class="calib-log">${testLog.map((l) => `<div>${esc(l)}</div>`).join('')}</div>
          <div class="calib-actions"><button class="btn" data-f data-act="calibrate">Calibrate</button></div>
        </section>
        <aside class="calib-board">${boardSVG({ highlights: h ? [h.code] : [] })}</aside>
      </div>
    </div>`;
  bind();
}

function bind() {
  app.root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  focusFirst();
}

function accept(raw, code) {
  // A contact may only point at one segment.
  for (const r of rawFor(code)) if (mode === 'buttons') delete mapping[r];
  mapping[raw] = code;
  conflict = null;
  lastAccept = Date.now();
  audio.play('learn');
  step++;
  if (step >= steps().length) audio.play('win');
  render();
}

function onRaw(raw) {
  lastRaw = raw;
  if (step >= steps().length) { render(); return; }
  if (Date.now() - lastAccept < 350) return; // contact bounce
  const code = target();
  const existing = mapping[raw];
  if (!existing || existing === code) { accept(raw, code); return; }
  // Inner and outer single often share a contact on the membrane: store as generic single.
  const a = parseHit(existing), b = parseHit(code);
  if (a && b && a.number === b.number && ['SI', 'SO', 'S'].includes(a.ring) && ['SI', 'SO'].includes(b.ring)) {
    mapping[raw] = 'S' + b.number;
    toast(`Inner & outer ${b.number} share a contact — stored as single ${b.number}`);
    conflict = null;
    lastAccept = Date.now();
    audio.play('learn');
    step++;
    render();
    return;
  }
  conflict = { raw, code: existing };
  audio.play('error');
  render();
}

async function act(a) {
  switch (a) {
    case 'cancel':
      if (mode !== 'test' && JSON.stringify(mapping) !== JSON.stringify(store.mapping) && !(await confirm('Discard calibration changes?', '', 'Discard'))) return;
      app.go('settings');
      break;
    case 'skip': conflict = null; step = Math.min(step + 1, steps().length); render(); break;
    case 'prev': conflict = null; step = Math.max(0, step - 1); render(); break;
    case 'force':
      if (conflict) { const raw = conflict.raw; delete mapping[raw]; accept(raw, target()); }
      break;
    case 'clear':
      if (await confirm('Clear all segment mappings?', 'Button mappings are kept.', 'Clear')) {
        for (const r of Object.keys(mapping)) if (!mapping[r].startsWith('BTN:')) delete mapping[r];
        step = 0;
        render();
      }
      break;
    case 'save':
      try {
        await store.saveMapping(mapping);
        toast(`Saved ${Object.keys(mapping).length} contacts`);
        audio.play('close');
        app.go('settings');
      } catch (e) {
        toast('Save failed: ' + e.message);
      }
      break;
    case 'calibrate': mode = 'wizard'; step = 0; render(); break;
    default: break;
  }
}

export default {
  enter(p) {
    mode = p.mode || 'wizard';
    mapping = { ...store.mapping };
    step = 0;
    conflict = null;
    lastRaw = '';
    testLog = [];
    testCode = null;
    render();
  },
  // Consume every raw contact while this screen is open.
  raw(raw, code) {
    if (mode === 'test') {
      testCode = code;
      testLog.unshift(`${raw} → ${code ? describeCode(code) : 'UNMAPPED'}`);
      testLog = testLog.slice(0, 12);
      audio.play(code ? 'hit1' : 'error');
      render();
    } else onRaw(raw);
    return true;
  },
  // Clicking the on-screen board does nothing here.
  dart() {},
  action(a) {
    if (mode === 'test') return false;
    if (a === 'next') { act('skip'); return true; }
    if (a === 'undo') { act('prev'); return true; }
    return false;
  },
  back() { act('cancel'); },
};
