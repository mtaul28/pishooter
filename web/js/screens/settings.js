// Settings: board input, gameplay, sound, system.
import { app } from '../main.js';
import { store } from '../store.js';
import { net } from '../net.js';
import { audio } from '../audio.js';
import { media } from '../media.js';
import { attract } from '../attract.js';
import { esc, confirm, focusFirst, toast } from '../ui/dom.js';

let ports = [];

const ONOFF = [[true, 'On'], [false, 'Off']];

function rows() {
  const s = store.settings;
  const r = [
    { section: 'Gameplay' },
    { key: 'autoNext', label: 'Next player', choices: [[0, 'Manual (button)'], [3, 'Auto after 3s'], [5, 'Auto after 5s'], [8, 'Auto after 8s'], [12, 'Auto after 12s']], val: s.autoNext },
    { key: 'boardNav', label: 'Navigate menus with the board', choices: ONOFF, val: s.boardNav },
    { key: 'layout', label: 'Game screen layout', choices: [['arcade', 'Arcade'], ['classic', 'Classic']], val: s.layout || 'arcade' },
    { key: 'showBoard', label: 'Show dartboard in game', choices: ONOFF, val: s.showBoard },
    { key: 'clickBoard', label: 'Tap on-screen board to score', choices: ONOFF, val: s.clickBoard },
    { section: 'Sound' },
    { key: 'volume', label: 'Volume', choices: Array.from({ length: 11 }, (_, i) => [i / 10, `${i * 10}%`]), val: Math.round(s.volume * 10) / 10 },
    { key: 'sfx', label: 'Sound effects', choices: ONOFF, val: s.sfx },
    { key: 'voice', label: 'Announcer voice', choices: [['auto', 'Auto'], ['browser', 'Browser voice'], ['system', 'System (espeak)'], ['off', 'Off']], val: s.voice },
    { section: 'Animations' },
    { key: 'attractAfter', label: 'Attract mode when idle', choices: [[0, 'Off'], [60, 'After 1 min'], [180, 'After 3 min'], [600, 'After 10 min']], val: s.attractAfter },
    ...(media.installed ? [
      { key: 'mediaPack', label: `Media pack (${media.name})`, choices: ONOFF, val: s.mediaPack !== false },
      { key: 'hitAnims', label: 'Dart hit animations', choices: ONOFF, val: s.hitAnims !== false },
    ] : []),
  ];
  if (net.online && store.input) {
    const portChoices = [['auto', 'Auto-detect'], ...ports.map((p) => [p.device, p.device])];
    if (!portChoices.some((c) => c[0] === store.input.port)) portChoices.push([store.input.port, store.input.port]);
    r.unshift(
      { section: 'Dartboard' },
      { key: 'in.type', label: 'Board connection', choices: [['serial', 'USB (DartPi controller)'], ['ble', 'Bluetooth (Granboard)'], ['none', 'None (touch / keyboard)']], val: store.input.type },
      ...(store.input.type === 'serial' ? [{ key: 'in.port', label: 'Serial port', choices: portChoices, val: store.input.port }] : []),
      ...(store.input.type === 'ble' ? [{ key: 'in.ble_name', label: 'Bluetooth name contains', choices: [['GRANBOARD', 'GRANBOARD'], ['', 'Any board']], val: store.input.ble_name }] : []),
      { key: 'gpio.enabled', label: 'Pi GPIO buttons', choices: ONOFF, val: !!(store.gpio && store.gpio.enabled) },
    );
  }
  return r;
}

function render(focusSel) {
  const hw = store.hw;
  const mapped = Object.keys(store.mapping || {}).length;
  app.root.innerHTML = `
    <div class="settings">
      <header class="page-head"><button class="btn back" data-f data-act="back">‹ Back</button><div><h1>Settings</h1>
        <div class="sub">${net.online ? `Board status: ${esc(hw ? `${hw.state}${hw.detail ? ' — ' + hw.detail : ''}` : 'unknown')}` : 'Simulator mode — start the DartPi server to use a real board'}</div></div></header>
      <div class="settings-cols">
        <section class="panel">${rows().map((r) => r.section
          ? `<h2>${esc(r.section)}</h2>`
          : `<button class="opt-row" data-f data-set="${r.key}"><span class="opt-label">${esc(r.label)}</span><span class="opt-val"><i>‹</i>${esc((r.choices.find((c) => c[0] === r.val) || [0, String(r.val)])[1])}<i>›</i></span></button>`).join('')}
        </section>
        <section class="panel actions">
          ${net.online ? `<h2>Board setup</h2>
          <button class="btn wide" data-f data-act="calibrate">🎯 Calibrate board <small>${mapped} contacts mapped</small></button>
          <button class="btn wide" data-f data-act="buttons">🔘 Learn board buttons</button>
          <button class="btn wide" data-f data-act="test">🧪 Test board</button>
          <button class="btn wide" data-f data-act="reconnect">🔌 Reconnect board</button>` : ''}
          <h2>Display</h2>
          <button class="btn wide" data-f data-act="fullscreen">⛶ Toggle fullscreen</button>
          <button class="btn wide" data-f data-act="soundtest">🔊 Test sound</button>
          <button class="btn wide" data-f data-act="attract">🎬 Preview attract mode</button>
          <button class="btn wide" data-f data-act="reload">⟳ Reload app</button>
          ${net.online ? `<h2>System</h2>
          <button class="btn wide danger" data-f data-act="reboot">Restart Raspberry Pi</button>
          <button class="btn wide danger" data-f data-act="shutdown">Shut down Raspberry Pi</button>` : ''}
          <div class="about">DartPi · open-source electronic dart machine</div>
        </section>
      </div>
    </div>`;
  app.root.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => cycle(b.dataset.set, 1)));
  app.root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  const f = focusSel && app.root.querySelector(focusSel);
  if (f) f.focus(); else focusFirst();
}

async function cycle(key, dir) {
  const row = rows().find((r) => r.key === key);
  const idx = row.choices.findIndex((c) => c[0] === row.val);
  const val = row.choices[(idx + dir + row.choices.length) % row.choices.length][0];
  audio.play('nav');
  try {
    if (key.startsWith('in.')) {
      await store.saveInput({ ...store.input, [key.slice(3)]: val });
    } else if (key === 'gpio.enabled') {
      await store.saveInput(store.input, { ...(store.gpio || {}), enabled: val });
    } else {
      store.settings[key] = val;
      await store.saveSettings();
      if (key === 'volume') audio.play('hit2');
      if (key === 'attractAfter') attract.poke();
      if (key === 'mediaPack') media.applySkin();
    }
  } catch (e) {
    toast('Could not save: ' + e.message);
  }
  render(`[data-set="${key}"]`);
}

async function act(a) {
  switch (a) {
    case 'back': app.go('home'); break;
    case 'calibrate': app.go('calibrate', { mode: 'wizard' }); break;
    case 'buttons': app.go('calibrate', { mode: 'buttons' }); break;
    case 'test': app.go('calibrate', { mode: 'test' }); break;
    case 'reconnect':
      net.send({ type: 'reconnect' });
      toast('Reconnecting…');
      break;
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => toast('Fullscreen not allowed'));
      break;
    case 'soundtest':
      audio.play('win');
      audio.say('Game shot, and the match!');
      break;
    case 'reload': location.reload(); break;
    case 'attract': attract.start(true); break;
    case 'reboot':
    case 'shutdown':
      if (await confirm(a === 'reboot' ? 'Restart the Raspberry Pi?' : 'Shut down the Raspberry Pi?', '', a === 'reboot' ? 'Restart' : 'Shut down')) {
        net.api('/api/system', { method: 'POST', body: { action: a } }).catch(() => toast('Command failed'));
      }
      break;
    default: break;
  }
}

export default {
  async enter() {
    if (net.online) {
      try { ports = await net.api('/api/ports'); } catch { ports = []; }
    }
    render();
  },
  action(a) {
    const el = document.activeElement;
    if ((a === 'left' || a === 'right') && el && el.dataset.set) { cycle(el.dataset.set, a === 'left' ? -1 : 1); return true; }
    return false;
  },
  hwChanged() {
    const sub = app.root.querySelector('.page-head .sub');
    if (sub && net.online && store.hw) sub.textContent = `Board status: ${store.hw.state}${store.hw.detail ? ' — ' + store.hw.detail : ''}`;
  },
  back() { app.go('home'); },
};
