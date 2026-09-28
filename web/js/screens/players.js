// Player profile management.
import { app } from '../main.js';
import { store } from '../store.js';
import { esc, modal, prompt, confirm, focusFirst, toast, focusOn } from '../ui/dom.js';
import { createProfile } from './setup.js';
import { showPlayerStats } from './stats.js';

function render(focusSel) {
  app.root.innerHTML = `
    <div class="players">
      <header class="page-head"><button class="btn back" data-f data-act="back">‹ Back</button><div><h1>Players</h1><div class="sub">Profiles keep lifetime stats</div></div></header>
      <div class="plist">
        ${store.players.map((p) => `<button class="pcard" data-f data-pid="${esc(p.id)}"><span class="avatar">${esc(String(p.name).slice(0, 1).toUpperCase())}</span><span>${esc(p.name)}</span></button>`).join('')}
        <button class="pcard add" data-f data-act="add"><span class="avatar">＋</span><span>New player</span></button>
      </div>
    </div>`;
  app.root.querySelector('[data-act="back"]').addEventListener('click', () => app.go('home'));
  app.root.querySelector('[data-act="add"]').addEventListener('click', add);
  app.root.querySelectorAll('[data-pid]').forEach((b) => b.addEventListener('click', () => edit(b.dataset.pid)));
  const f = focusSel && app.root.querySelector(focusSel);
  if (f) focusOn(f); else focusFirst();
}

async function add() {
  const name = await prompt({ title: 'New player name' });
  if (!name) return render('[data-act="add"]');
  if (store.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) { toast('That name is taken'); return render('[data-act="add"]'); }
  const p = await createProfile(name);
  render(`[data-pid="${CSS.escape(p.id)}"]`);
}

async function edit(id) {
  const p = store.players.find((x) => x.id === id);
  const r = await modal({
    title: p.name,
    buttons: [
      { label: 'View stats', value: 'stats', cls: 'primary' },
      { label: 'Rename', value: 'rename' },
      { label: 'Delete', value: 'delete', cls: 'danger' },
      { label: 'Close', value: null },
    ],
  });
  if (r === 'stats') await showPlayerStats(id);
  if (r === 'rename') {
    const name = await prompt({ title: 'Rename player', value: p.name });
    if (name) { p.name = name; await store.savePlayers(); }
  }
  if (r === 'delete' && (await confirm(`Delete ${p.name}?`, 'Their game history stays in the records.', 'Delete'))) {
    store.players = store.players.filter((x) => x.id !== id);
    await store.savePlayers();
    return render('[data-act="add"]');
  }
  render(`[data-pid="${CSS.escape(id)}"]`);
}

export default {
  enter() { render(); },
  back() { app.go('home'); },
};
