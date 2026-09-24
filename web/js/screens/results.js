// End-of-match results and stats.
import { app } from '../main.js';
import { Match } from '../engine/registry.js';
import { AWARD_INFO } from '../engine/awards.js';
import { esc, focusFirst } from '../ui/dom.js';

let match, rec;

function statCols(gameId) {
  if (gameId === 'x01') return [['3-Dart Avg', (m) => (m.ppd * 3).toFixed(1)], ['PPD', (m) => m.ppd.toFixed(2)], ['High Turn', (m) => m.highTurn], ['Darts', (m) => m.darts]];
  if (gameId === 'cricket') return [['MPR', (m) => m.mpr.toFixed(2)], ['Marks', (m) => m.marks], ['Darts', (m) => m.darts]];
  if (gameId === 'countup') return [['PPD', (m) => m.ppd.toFixed(2)], ['High Turn', (m) => m.highTurn], ['Darts', (m) => m.darts]];
  if (gameId === 'golf') return [['Strokes', (m) => m.points], ['Darts', (m) => m.darts]];
  return [['Hits', (m) => m.hits], ['Hit %', (m) => (m.darts ? Math.round((m.hits / m.darts) * 100) + '%' : '—')], ['Darts', (m) => m.darts]];
}

function render() {
  const g = match.game;
  const names = rec.winners.map((i) => match.sides[i].name);
  const cols = statCols(match.gameId);
  const placeOf = (side) => {
    if (match.legs > 1) {
      const w = rec.legWins;
      return 1 + w.filter((n) => n > w[side]).length;
    }
    return (rec.placing.find((p) => p.side === side) || {}).place || '';
  };
  const rows = [...rec.players]
    .sort((a, b) => placeOf(a.side) - placeOf(b.side) || a.side - b.side)
    .map((m) => {
      const awards = Object.entries(m.awards || {})
        .map(([id, n]) => `<span class="chip">${esc((AWARD_INFO[id] || { label: id }).label)}${n > 1 ? ' ×' + n : ''}</span>`)
        .join('');
      const team = match.sides[m.side].members.length > 1 ? ` <small>${esc(match.sides[m.side].name)}</small>` : '';
      return `<tr class="${m.won ? 'won' : ''}"><td class="place">${placeOf(m.side)}</td><td class="pname">${esc(m.name)}${team}</td>
        <td>${esc(g.sideScore(m.side))}</td>${match.legs > 1 ? `<td>${rec.legWins[m.side]}</td>` : ''}
        ${cols.map(([, f]) => `<td>${f(m)}</td>`).join('')}<td class="awards">${awards}</td></tr>`;
    })
    .join('');
  app.root.innerHTML = `
    <div class="results">
      <div class="trophy">🏆</div>
      <h1>${names.length > 1 ? 'TIE: ' + esc(names.join(' & ')) : esc(names[0]) + ' WINS!'}</h1>
      <div class="sub">${esc(match.title)}${match.legs > 1 ? ` · Best of ${match.legs}` : ''} · ${Math.floor(rec.duration / 60)}m ${rec.duration % 60}s</div>
      <table class="rtable">
        <tr><th>#</th><th>Player</th><th>Score</th>${match.legs > 1 ? '<th>Legs</th>' : ''}${cols.map(([h]) => `<th>${h}</th>`).join('')}<th>Awards</th></tr>
        ${rows}
      </table>
      <div class="results-actions">
        <button class="btn big primary" data-f data-act="rematch" data-autofocus>Rematch</button>
        <button class="btn big" data-f data-act="setup">Change settings</button>
        <button class="btn big" data-f data-act="home">Main menu</button>
      </div>
    </div>`;
  app.root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  focusFirst();
}

function act(a) {
  if (a === 'rematch') {
    // Rotate who throws first.
    const sides = [...match.sides.slice(1), match.sides[0]];
    app.go('game', { match: new Match({ gameId: match.gameId, tileId: match.tileId, title: match.title, sides, options: match.options }) });
  } else if (a === 'setup') app.go('setup', { tileId: match.tileId });
  else app.go('home');
}

export default {
  enter(p) { match = p.match; rec = p.rec; render(); },
  back() { app.go('home'); },
};
