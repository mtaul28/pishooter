// Game setup: options + player roster + teams.
import { app } from '../main.js';
import { GAMES, TILES, defaultOptions, Match } from '../engine/registry.js';
import { store } from '../store.js';
import { esc, optEdit, optionAction, modal, prompt, toast, focusFirst, focusOn } from '../ui/dom.js';
import { audio } from '../audio.js';

let tile, def, options, roster, teams;
let modifying = null; // the match being modified from the in-game menu (BACK returns to it)

export function newProfileId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export async function createProfile(name) {
  const p = { id: newProfileId(), name, created: Date.now() };
  store.players.push(p);
  await store.savePlayers();
  return p;
}

function sidesFromRoster() {
  if (teams && def.teams) {
    const A = roster.filter((_, i) => i % 2 === 0), B = roster.filter((_, i) => i % 2 === 1);
    return [
      { name: 'Team 1', members: A.map((p) => ({ id: p.id, name: p.name })) },
      { name: 'Team 2', members: B.map((p) => ({ id: p.id, name: p.name })) },
    ];
  }
  return roster.map((p) => ({ name: p.name, members: [{ id: p.id, name: p.name }] }));
}

function optionRows() {
  const rows = def.options.map((o) => {
    const c = o.choices.find((x) => x[0] === options[o.key]) || o.choices[0];
    return `<button class="opt-row${optEdit.key === o.key ? ' editing' : ''}" data-f data-opt="${o.key}">
      <span class="opt-label">${esc(o.label)}</span>
      <span class="opt-val"><i>‹</i>${esc(c[1])}<i>›</i></span></button>`;
  });
  if (def.teams) {
    rows.push(`<button class="opt-row${optEdit.key === '__teams' ? ' editing' : ''}" data-f data-opt="__teams">
      <span class="opt-label">Play as</span>
      <span class="opt-val"><i>‹</i>${teams ? '2 Teams' : 'Individuals'}<i>›</i></span></button>`);
  }
  return rows.join('');
}

function rosterRows() {
  return roster
    .map((p, i) => {
      const team = teams && def.teams ? `<span class="team-tag t${(i % 2) + 1}">Team ${(i % 2) + 1}</span>` : '';
      return `<button class="roster-row" data-f data-r="${i}"><span class="pnum">${i + 1}</span><span class="pname">${esc(p.name)}</span>${p.id ? '' : '<span class="guest">guest</span>'}${team}</button>`;
    })
    .join('');
}

function render(focusSel) {
  app.root.innerHTML = `
    <div class="setup">
      <header class="page-head"><button class="btn back" data-f data-act="back">‹ ${modifying ? 'Back to game' : 'Back'}</button>
        <div><h1>${modifying ? 'Modify: ' : ''}${esc(tile.name)}</h1><div class="sub">${modifying
          ? 'Change the options or players, then restart. Back (hold SELECT) returns to the game unchanged.'
          : esc(tile.desc)}</div></div></header>
      <div class="setup-cols">
        <section class="panel"><h2>Options</h2><div class="opts">${optionRows()}</div></section>
        <section class="panel"><h2>Players <span class="count">${roster.length} / ${def.max}</span></h2>
          <div class="roster">${rosterRows()}</div>
          <div class="roster-actions">
            <button class="btn" data-f data-act="add">＋ Add player</button>
            <button class="btn" data-f data-act="shuffle">🔀 Shuffle</button>
            <button class="btn" data-f data-act="clear">Clear</button>
          </div>
        </section>
      </div>
      <footer class="setup-foot"><button class="btn big primary" data-f data-act="start" data-autofocus>${modifying ? 'RESTART WITH CHANGES ▶' : 'START GAME ▶'}</button></footer>
    </div>`;

  app.root.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => cycle(b.dataset.opt, 1)));
  app.root.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => editPlayer(Number(b.dataset.r))));
  app.root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  const f = focusSel && app.root.querySelector(focusSel);
  if (f) focusOn(f); else focusFirst();
}

function cycle(key, dir) {
  audio.play('nav');
  if (key === '__teams') teams = !teams;
  else {
    const o = def.options.find((x) => x.key === key);
    const idx = o.choices.findIndex((c) => c[0] === options[key]);
    options[key] = o.choices[(idx + dir + o.choices.length) % o.choices.length][0];
  }
  render(`[data-opt="${key}"]`);
}

async function pickPlayer() {
  const taken = new Set(roster.map((p) => p.id).filter(Boolean));
  const avail = store.players.filter((p) => !taken.has(p.id));
  const buttons = [
    ...avail.map((p) => ({ label: p.name, value: p })),
    { label: '＋ New player', value: 'new', cls: 'primary' },
    { label: '＋ Guest', value: 'guest' },
    { label: 'Cancel', value: null },
  ];
  const r = await modal({ title: 'Add player', buttons, cls: 'picker' });
  if (!r) return null;
  if (r === 'guest') {
    let n = 1;
    while (roster.some((p) => p.name === `Guest ${n}`)) n++;
    return { id: null, name: `Guest ${n}` };
  }
  if (r === 'new') {
    const name = await prompt({ title: 'New player name' });
    if (!name) return null;
    const existing = store.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing && !taken.has(existing.id)) return existing;
    const p = await createProfile(name);
    return p;
  }
  return r;
}

async function editPlayer(i) {
  const p = roster[i];
  const r = await modal({
    title: p.name,
    buttons: [
      { label: 'Move up', value: 'up' },
      { label: 'Move down', value: 'down' },
      ...(p.id ? [] : [{ label: 'Rename guest', value: 'rename' }]),
      { label: 'Remove', value: 'remove', cls: 'danger' },
      { label: 'Cancel', value: null },
    ],
  });
  if (r === 'up' && i > 0) [roster[i - 1], roster[i]] = [roster[i], roster[i - 1]];
  if (r === 'down' && i < roster.length - 1) [roster[i + 1], roster[i]] = [roster[i], roster[i + 1]];
  if (r === 'remove') roster.splice(i, 1);
  if (r === 'rename') {
    const name = await prompt({ title: 'Guest name', value: p.name });
    if (name) p.name = name;
  }
  render(roster.length ? `[data-r="${Math.min(i, roster.length - 1)}"]` : '[data-act="add"]');
}

async function act(a) {
  if (a === 'back') { goBack(); return; }
  if (a === 'add') {
    if (roster.length >= def.max) { toast(`Maximum ${def.max} players`); return; }
    const p = await pickPlayer();
    if (p) roster.push({ id: p.id, name: p.name });
    render('[data-act="add"]');
  }
  if (a === 'shuffle') {
    for (let i = roster.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roster[i], roster[j]] = [roster[j], roster[i]];
    }
    render('[data-act="shuffle"]');
  }
  if (a === 'clear') { roster = []; render('[data-act="add"]'); }
  if (a === 'start') start();
}

function goBack() {
  if (modifying) app.go('game', { match: modifying });
  else app.go('home');
}

// Players and team mode of a running match, in roster order (teams alternate A, B, A, B...).
function rosterFromMatch(m) {
  const sd = m.sides;
  const asTeams = !!def.teams && sd.length === 2 && sd.every((s, i) => s.name === `Team ${i + 1}`);
  if (!asTeams) return { teams: false, roster: sd.map((s) => ({ id: s.members[0].id ?? null, name: s.members[0].name })) };
  const r = [];
  for (let i = 0; i < Math.max(sd[0].members.length, sd[1].members.length); i++) {
    for (const s of sd) if (s.members[i]) r.push({ id: s.members[i].id ?? null, name: s.members[i].name });
  }
  return { teams: true, roster: r };
}

function start() {
  const sides = sidesFromRoster();
  if (teams && def.teams && roster.length < 2) { toast('Teams need at least 2 players'); audio.play('error'); return; }
  if (sides.length < def.min) { toast(`${tile.name} needs at least ${def.min} players`); audio.play('error'); return; }
  if (sides.length > def.max) { toast(`Maximum ${def.max} players`); return; }
  // Keep only valid keys (drops stale saved options).
  const opts = Object.fromEntries(def.options.map((o) => [o.key, options[o.key]]));
  store.saveSetup(tile.id, { options: opts, teams });
  store.saveRoster(roster);
  audio.play('next');
  // Name the game after the menu entry its options now match (501 changed to start at 701 is "701").
  const presetMatches = (t) => Object.entries(t.preset).every(([k, v]) => opts[k] === v);
  const shown = presetMatches(tile) ? tile : TILES.find((t) => t.game === tile.game && presetMatches(t)) || tile;
  const match = new Match({ gameId: tile.game, tileId: shown.id, title: shown.name, sides, options: opts });
  app.go('game', { match });
}

export default {
  enter({ tileId, modify = null }) {
    optEdit.key = null;
    modifying = modify;
    tile = TILES.find((t) => t.id === tileId);
    def = GAMES[tile.game];
    const saved = modify ? { options: modify.options, ...rosterFromMatch(modify) } : store.lastSetup(tile.id);
    options = { ...defaultOptions(tile.game, tile.preset), ...(saved ? saved.options : {}) };
    for (const o of def.options) if (!o.choices.some((c) => c[0] === options[o.key])) options[o.key] = o.def;
    teams = saved ? !!saved.teams : false;
    roster = (modify && saved.roster) || store.lastRoster() || [{ id: null, name: 'Player 1' }, { id: null, name: 'Player 2' }];
    // Drop deleted profiles.
    roster = roster.filter((p) => !p.id || store.players.some((x) => x.id === p.id));
    roster = roster.slice(0, def.max);
    render('[data-act="start"]');
  },

  action(a) {
    if (optionAction(a, 'opt', cycle)) return true;
    if (a === 'next') { start(); return true; }
    return false;
  },

  back() { goBack(); },
};
