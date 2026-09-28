// Main menu, G3 style: a scrolling wheel list driven by UP / DOWN / SELECT, with a preview panel.
// The top level lists the game categories plus Players / Stats / Settings; SELECT on a category
// opens its games, and holding SELECT (or the ◀ Back row) returns to the top level.
import { app } from '../main.js';
import { CATEGORIES, TILES, GAMES, defaultOptions, describeOption } from '../engine/registry.js';
import { esc } from '../ui/dom.js';
import { audio } from '../audio.js';
import { media } from '../media.js';

const SHOWN = 2; // rows visible above and below the selection

// Keywords matched against media-pack still images for the preview panel.
const ART = { '01': ['x01'], cricket: ['cricket'], party: ['family-fun', 'family'], bermuda: ['bermuda'] };

const CAT_DESC = {
  '01': 'Count down from 301, 501 or more. First to exactly zero wins.',
  cricket: 'Close 15 through 20 and the bull, and score on the numbers you own.',
  party: 'Killer, Shanghai, Gotcha, Baseball and more for groups of friends.',
  practice: 'Solo drills: Round the Clock, doubles, triples and Bob’s 27.',
};

const mainItems = () => [
  ...CATEGORIES.map((c) => {
    const tiles = TILES.filter((t) => t.cat === c.id);
    return { id: `cat:${c.id}`, cat: c.id, label: c.name, color: c.color, desc: CAT_DESC[c.id] || '',
      chips: [`${tiles.length} games`], sub: tiles.map((t) => t.name).join(' · '), art: ART[c.id] };
  }),
  { id: 'go:players', go: 'players', label: 'Players', color: 'violet', desc: 'Add, rename and remove player profiles.', icon: '👥' },
  { id: 'go:stats', go: 'stats', label: 'Stats', color: 'teal', desc: 'Averages, records and match history for every player.', icon: '📊' },
  { id: 'go:settings', go: 'settings', label: 'Settings', color: 'grey', desc: 'Board connection, calibration, sound, layout and media.', icon: '⚙' },
];

function catItems(catId) {
  const c = CATEGORIES.find((x) => x.id === catId);
  return [
    ...TILES.filter((t) => t.cat === catId).map((t) => {
      const g = GAMES[t.game];
      const opts = defaultOptions(t.game, t.preset);
      const chips = [g.min === g.max ? `${g.min} players` : `${g.min}–${g.max} players`];
      for (const k of Object.keys(t.preset)) if (g.options.some((o) => o.key === k)) chips.push(describeOption(t.game, k, opts[k]));
      if (g.teams) chips.push('Teams');
      return { id: `tile:${t.id}`, tile: t.id, label: t.name, color: c.color, desc: t.desc, chips, art: ART[t.id] || ART[t.game] || ART[catId] };
    }),
    { id: 'back', back: true, label: 'Main Menu', color: 'grey', desc: 'Go back to the game categories. Holding SELECT does the same.', icon: '↩' },
  ];
}

// Menu state survives leaving the screen, so BACK from game setup lands on the same game.
const state = { cat: null, main: 0, sub: {} };
let items = [];
let sel = 0;

const selIndex = () => (state.cat ? state.sub[state.cat] || 0 : state.main);

function setSel(i) {
  sel = (i + items.length) % items.length;
  if (state.cat) state.sub[state.cat] = sel; else state.main = sel;
}

function render() {
  items = state.cat ? catItems(state.cat) : mainItems();
  sel = Math.min(selIndex(), items.length - 1);
  const cat = state.cat && CATEGORIES.find((x) => x.id === state.cat);
  const bg = media.background();
  app.root.innerHTML = `
    <div class="g3menu"${bg ? ` style="--menu-bg:url('${esc(bg)}')"` : ''}>
      <header class="gm-head">
        <div class="logo"><span class="logo-dart">◎</span> PI<span>SHOOTER</span><b class="logo-g3">G3</b></div>
        <div class="gm-crumb">${cat ? `<span>Main Menu</span> ▸ <b class="c-${cat.color}">${esc(cat.name)}</b>` : '<b>Main Menu</b>'}</div>
      </header>
      <section class="gm-wheel" aria-label="menu">
        <div class="gm-band"></div>
        ${items.map((it, i) => `<div class="gm-item c-${it.color}" data-i="${i}">
            <span class="gm-arrow l">▶</span><span class="gm-label">${it.icon ? `<i>${it.icon}</i>` : ''}${esc(it.label)}</span><span class="gm-arrow r">◀</span></div>`).join('')}
      </section>
      <section class="gm-preview"></section>
      <footer class="gm-legend">
        <span><kbd>▲</kbd><kbd>▼</kbd> Choose</span>
        <span><kbd class="sel">SELECT</kbd> ${state.cat ? 'Play' : 'Open'}</span>
        ${state.cat ? '<span><kbd class="sel">HOLD SELECT</kbd> Back</span>' : ''}
      </footer>
    </div>`;

  const wheel = app.root.querySelector('.gm-wheel');
  wheel.addEventListener('click', (e) => {
    const row = e.target.closest('.gm-item');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (i === sel) choose(); else move(offset(i));
  });
  let wheelAt = 0;
  wheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (Date.now() - wheelAt < 90) return;
    wheelAt = Date.now();
    move(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  app.root.querySelector('.gm-preview').addEventListener('click', choose);
  place(true);
  preview();
}

// Circular distance from the selection, so the list wraps like a drum.
function offset(i) {
  const n = items.length;
  let d = (((i - sel) % n) + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

function place(instant = false) {
  app.root.querySelectorAll('.gm-item').forEach((el) => {
    const d = offset(Number(el.dataset.i));
    const prev = Number(el.dataset.o ?? d);
    el.dataset.o = d;
    const jump = instant || Math.abs(d - prev) > 1; // wrapped around: don't slide across the list
    if (jump) el.style.transition = 'none';
    el.style.setProperty('--y', `${d * 10.5 + Math.sign(d) * 2.2}vh`); // extra room around the big selected bar
    el.style.setProperty('--a', Math.abs(d));
    el.classList.toggle('on', d === 0);
    el.classList.toggle('hidden', Math.abs(d) > SHOWN);
    if (jump) { void el.offsetWidth; el.style.transition = ''; }
  });
}

function preview() {
  const it = items[sel];
  const art = media.art(it.art || []);
  const pv = app.root.querySelector('.gm-preview');
  pv.className = `gm-preview c-${it.color}`;
  pv.innerHTML = `
    <div class="gm-screen">${art ? `<img src="${esc(art)}" alt="">` : `<div class="gm-emblem"><span>${it.icon ? esc(it.icon) : esc(it.label)}</span></div>`}</div>
    <div class="gm-info">
      <div class="gm-title">${esc(it.label)}</div>
      <div class="gm-desc">${esc(it.desc)}</div>
      ${it.sub ? `<div class="gm-sub">${esc(it.sub)}</div>` : ''}
      ${it.chips ? `<div class="gm-chips">${it.chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>` : ''}
    </div>`;
}

function move(dir) {
  if (!items.length) return;
  setSel(sel + dir);
  audio.play('nav');
  place();
  preview();
}

function choose() {
  const it = items[sel];
  audio.play('click');
  if (it.back) { goBack(); return; }
  if (it.cat) { state.cat = it.cat; render(); return; }
  if (it.go) { app.go(it.go); return; }
  if (it.tile) app.go('setup', { tileId: it.tile });
}

function goBack() {
  if (!state.cat) return;
  state.main = Math.max(0, mainItems().findIndex((x) => x.cat === state.cat));
  state.cat = null;
  audio.play('nav');
  render();
}

export default {
  enter() { render(); },

  action(a) {
    if (a === 'up') { move(-1); return true; }
    if (a === 'down') { move(1); return true; }
    if (a === 'select' || a === 'next' || a === 'right') { choose(); return true; }
    if (a === 'select_hold' || a === 'back' || a === 'menu' || a === 'undo' || a === 'left') { goBack(); return true; }
    return false;
  },

  back() { goBack(); },
};
