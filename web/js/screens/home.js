// Main menu: game categories and tiles.
import { app } from '../main.js';
import { CATEGORIES, TILES } from '../engine/registry.js';
import { esc, $, focusFirst } from '../ui/dom.js';
import { audio } from '../audio.js';

let cat = CATEGORIES[0].id;
let lastTile = null;

function tilesHTML() {
  return TILES.filter((t) => t.cat === cat)
    .map((t) => `<button class="tile" data-f data-tile="${t.id}">
        <div class="tile-name">${esc(t.name)}</div>
        <div class="tile-desc">${esc(t.desc)}</div>
      </button>`)
    .join('');
}

function render() {
  const c = CATEGORIES.find((x) => x.id === cat);
  app.root.innerHTML = `
    <div class="home">
      <header class="brand">
        <div class="logo"><span class="logo-dart">◎</span> DART<span>PI</span></div>
        <div class="brand-sub">Electronic Dart Machine</div>
      </header>
      <nav class="cats">${CATEGORIES.map((x) => `<button class="cat cat-${x.color}${x.id === cat ? ' active' : ''}" data-f data-cat="${x.id}">${esc(x.name)}</button>`).join('')}</nav>
      <section class="tiles cat-${c.color}">${tilesHTML()}</section>
      <footer class="home-foot">
        <button class="btn" data-f data-go="players">👥 Players</button>
        <button class="btn" data-f data-go="stats">📊 Stats</button>
        <button class="btn" data-f data-go="settings">⚙ Settings</button>
      </footer>
      <div class="hint-bar">Arrows / board 20·3·11·6 to move · Enter / Bull to select</div>
    </div>`;

  app.root.querySelectorAll('[data-cat]').forEach((b) => {
    b.addEventListener('focus', () => selectCat(b.dataset.cat, false));
    b.addEventListener('click', () => { selectCat(b.dataset.cat, false); focusFirst($('.tiles')); });
  });
  app.root.querySelectorAll('[data-tile]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.play('click');
      lastTile = b.dataset.tile;
      app.go('setup', { tileId: b.dataset.tile });
    }),
  );
  app.root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => app.go(b.dataset.go)));
}

function selectCat(id, focus) {
  if (id === cat) return;
  cat = id;
  const c = CATEGORIES.find((x) => x.id === cat);
  app.root.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === cat));
  const tiles = $('.tiles');
  tiles.className = `tiles cat-${c.color}`;
  tiles.innerHTML = tilesHTML();
  tiles.querySelectorAll('[data-tile]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.play('click');
      lastTile = b.dataset.tile;
      app.go('setup', { tileId: b.dataset.tile });
    }),
  );
  if (focus) focusFirst(tiles);
}

export default {
  enter() {
    render();
    const t = lastTile && app.root.querySelector(`[data-tile="${lastTile}"]`);
    if (t) t.focus(); else focusFirst($('.tiles'));
  },
  back() {},
};
