// Leaderboard and recent games, computed from saved history.
import { app } from '../main.js';
import { store } from '../store.js';
import { AWARD_INFO } from '../engine/awards.js';
import { esc, modal, focusFirst, focusOn } from '../ui/dom.js';

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// History comes from disk/server: treat every field as untrusted and coerce to numbers.
export function aggregate(history) {
  const map = new Map();
  for (const rec of history) {
    if (!rec || !Array.isArray(rec.players)) continue;
    for (const raw of rec.players) {
      if (!raw || typeof raw !== 'object') continue;
      const p = {
        ...raw, id: raw.id ? String(raw.id) : null, name: String(raw.name ?? ''),
        darts: n(raw.darts), points: n(raw.points), marks: n(raw.marks), highTurn: n(raw.highTurn),
        awards: raw.awards && typeof raw.awards === 'object' ? raw.awards : {},
      };
      if (!p.id) continue;
      const a = map.get(p.id) || {
        id: p.id, name: p.name, games: 0, wins: 0, x01: { darts: 0, points: 0, games: 0 },
        cricket: { darts: 0, marks: 0, games: 0 }, highTurn: 0, awards: {}, last: 0, bestAvg: 0, bestMpr: 0,
      };
      a.games++;
      if (p.won) a.wins++;
      if (rec.game === 'x01') {
        a.x01.darts += p.darts; a.x01.points += p.points; a.x01.games++;
        if (p.darts >= 9) a.bestAvg = Math.max(a.bestAvg, (p.points / p.darts) * 3);
      }
      if (rec.game === 'cricket') {
        a.cricket.darts += p.darts; a.cricket.marks += p.marks; a.cricket.games++;
        if (p.darts >= 9) a.bestMpr = Math.max(a.bestMpr, (p.marks / p.darts) * 3);
      }
      if (rec.game === 'x01' || rec.game === 'countup') a.highTurn = Math.max(a.highTurn, p.highTurn || 0);
      for (const [id, k] of Object.entries(p.awards)) a.awards[id] = (a.awards[id] || 0) + n(k);
      a.last = Math.max(a.last, n(rec.date));
      map.set(p.id, a);
    }
  }
  for (const a of map.values()) {
    const prof = store.players.find((x) => x.id === a.id);
    if (prof) a.name = prof.name;
    a.avg = a.x01.darts ? (a.x01.points / a.x01.darts) * 3 : 0;
    a.mpr = a.cricket.darts ? (a.cricket.marks / a.cricket.darts) * 3 : 0;
  }
  return map;
}

let history = [];
let sortKey = 'avg';

const SORTS = [
  ['avg', '01 Average'],
  ['mpr', 'Cricket MPR'],
  ['wins', 'Wins'],
  ['games', 'Games'],
];

function fmtDate(t) {
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export async function showPlayerStats(id) {
  const all = await store.history(5000);
  const a = aggregate(all).get(id);
  const prof = store.players.find((p) => p.id === id);
  const name = prof ? prof.name : a ? a.name : 'Player';
  if (!a) { await modal({ title: name, html: '<p>No games played yet.</p>' }); return; }
  const awards = Object.entries(a.awards).map(([k, c]) => `<span class="chip">${esc((AWARD_INFO[k] || { label: k }).label)} ×${esc(c)}</span>`).join('') || '—';
  await modal({
    title: name,
    cls: 'wide',
    html: `<div class="stat-grid">
      <div><b>${a.games}</b><span>Games</span></div>
      <div><b>${a.wins}</b><span>Wins</span></div>
      <div><b>${a.games ? Math.round((a.wins / a.games) * 100) : 0}%</b><span>Win rate</span></div>
      <div><b>${a.avg.toFixed(1)}</b><span>01 3-dart avg</span></div>
      <div><b>${a.bestAvg.toFixed(1)}</b><span>Best 01 avg</span></div>
      <div><b>${a.mpr.toFixed(2)}</b><span>Cricket MPR</span></div>
      <div><b>${a.bestMpr.toFixed(2)}</b><span>Best MPR</span></div>
      <div><b>${a.highTurn}</b><span>High turn</span></div>
    </div><h3>Awards</h3><div class="chips">${awards}</div>`,
  });
}

function render() {
  const agg = [...aggregate(history).values()].sort((a, b) => (b[sortKey] || 0) - (a[sortKey] || 0));
  const recent = [...history].reverse().slice(0, 25);
  app.root.innerHTML = `
    <div class="stats">
      <header class="page-head"><button class="btn back" data-f data-act="back">‹ Back</button><div><h1>Stats</h1><div class="sub">${history.length} games recorded</div></div></header>
      <div class="stats-cols">
        <section class="panel">
          <h2>Leaderboard</h2>
          <div class="sort-row">${SORTS.map(([k, l]) => `<button class="btn small${k === sortKey ? ' primary' : ''}" data-f data-sort="${k}">${l}</button>`).join('')}</div>
          <table class="ltable"><tr><th>#</th><th>Player</th><th>01 Avg</th><th>MPR</th><th>W / G</th><th>180s</th></tr>
          ${agg.map((a, i) => `<tr data-f tabindex="0" data-pid="${esc(a.id)}"><td>${i + 1}</td><td>${esc(a.name)}</td><td>${a.avg.toFixed(1)}</td><td>${a.mpr.toFixed(2)}</td><td>${a.wins} / ${a.games}</td><td>${esc(a.awards.ton80 || 0)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Play some games with player profiles to fill the leaderboard.</td></tr>'}
          </table>
        </section>
        <section class="panel">
          <h2>Recent games</h2>
          <div class="recent">${recent.map((r) => {
            const w = (Array.isArray(r.winners) ? r.winners : []).map((i) => r.sides && r.sides[i] && r.sides[i].name).join(' & ');
            return `<div class="recent-row"><span class="rg">${esc(r.title)}</span><span class="rw">🏆 ${esc(w)}</span><span class="rd">${esc(fmtDate(n(r.date)))}</span></div>`;
          }).join('') || '<div class="empty">No games yet.</div>'}</div>
        </section>
      </div>
    </div>`;
  app.root.querySelector('[data-act="back"]').addEventListener('click', () => app.go('home'));
  app.root.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { sortKey = b.dataset.sort; render(); focusOn(app.root.querySelector(`[data-sort="${sortKey}"]`)); }));
  app.root.querySelectorAll('[data-pid]').forEach((r) => r.addEventListener('click', () => showPlayerStats(r.dataset.pid)));
}

export default {
  async enter() {
    app.root.innerHTML = '<div class="loading">Loading…</div>';
    history = await store.history(5000);
    render();
    focusFirst();
  },
  back() { app.go('home'); },
};
