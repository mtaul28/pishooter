// In-game screen: scoreboard, dart slots, board view, turn flow, awards and announcer.
import { app } from '../main.js';
import { store } from '../store.js';
import { audio } from '../audio.js';
import { Match } from '../engine/registry.js';
import { parseHit, shortLabel, physicalCode, MISS } from '../engine/segments.js';
import { boardSVG } from '../ui/board.js';
import { esc, flash, clearFlashes, modal, confirm, toast } from '../ui/dom.js';

let match = null;
let lastFlashCode = null;
let autoTimer = null;
let autoLeft = 0;

const game = () => match.game;

// ---- rendering ----------------------------------------------------------------------------
function markGlyph(n) {
  return ['', '<span class="mk m1">/</span>', '<span class="mk m2">✕</span>', '<span class="mk m3">⊗</span>'][Math.min(n, 3)];
}

function dartSlots() {
  const g = game();
  const slots = [0, 1, 2].map((i) => {
    const h = g.s.darts[i];
    if (!h) return `<div class="slot empty${i === g.s.darts.length && !g.s.locked ? ' next' : ''}"><span>${i + 1}</span></div>`;
    const cls = h.ring === 'MISS' ? 'miss' : h.dead ? 'dead' : h.ring === 'T' ? 'triple' : h.ring === 'D' || h.ring === 'DB' ? 'double' : '';
    const sub = g.dartSub(h);
    return `<div class="slot ${cls}${i === g.s.darts.length - 1 ? ' pop' : ''}"><div class="slot-label">${shortLabel(h)}</div><div class="slot-sub">${sub}</div></div>`;
  });
  return `<div class="darts">${slots.join('')}</div>`;
}

function memberLine(sd, active) {
  if (sd.members.length < 2) return '';
  return `<div class="sc-members">${sd.members
    .map((m, j) => `<span class="${active && j === sd.memberIdx ? 'up' : ''}">${esc(m.name)}</span>`)
    .join(' · ')}</div>`;
}

function legDots(i) {
  if (match.legs <= 1) return '';
  const w = match.legWins()[i];
  return `<div class="sc-legs">${Array.from({ length: match.toWin }, (_, k) => `<i class="${k < w ? 'on' : ''}"></i>`).join('')}</div>`;
}

function sideCards() {
  const g = game();
  return g.s.sides
    .map((sd, i) => {
      const active = i === g.s.cur && !g.finished;
      const won = g.finished && g.s.winners.includes(i);
      return `<div class="side-card${active ? ' active' : ''}${sd.out ? ' out' : ''}${won ? ' won' : ''}">
        <div class="sc-name">${esc(sd.name)}</div>${memberLine(sd, true)}
        <div class="sc-score">${esc(g.sideScore(i))}</div>
        <div class="sc-sub">${esc(g.sideSub(i))}</div>${legDots(i)}</div>`;
    })
    .join('');
}

function currentHeader() {
  const g = game();
  const sd = g.side;
  const who = sd.members.length > 1 ? `${esc(g.member.name)} <span class="team">${esc(sd.name)}</span>` : esc(sd.name);
  return `<div class="cur-name">${who}</div>`;
}

function standardCenter() {
  const g = game();
  const c = g.center();
  return `<section class="g-center">
    ${currentHeader()}
    ${c.label ? `<div class="cur-label">${esc(c.label)}</div>` : ''}
    <div class="cur-big${String(c.big).length > 4 ? ' long' : ''}">${esc(c.big)}</div>
    <div class="cur-hint">${esc(c.hint || '')}</div>
    ${dartSlots()}
    <div class="turn-total">${g.s.bust ? '<b class="bust">BUST</b>' : esc(g.turnTotalLabel())}</div>
  </section>`;
}

function cricketCenter() {
  const g = game();
  const s = g.s;
  const two = s.sides.length === 2;
  const head = (i) => {
    const sd = s.sides[i];
    const won = g.finished && s.winners.includes(i);
    return `<th class="${i === s.cur && !g.finished ? 'active' : ''}${won ? ' won' : ''}"><div class="ct-name">${esc(sd.name)}</div>
      ${memberLine(sd, i === s.cur)}<div class="ct-pts">${esc(g.sideScore(i))}</div><div class="ct-sub">${esc(g.sideSub(i))}</div>${legDots(i)}</th>`;
  };
  const cell = (i, n) => `<td class="${i === s.cur && !g.finished ? 'active' : ''}">${markGlyph(s.sides[i].marks[n])}</td>`;
  const numCell = (n) => `<td class="num">${n === 25 ? 'B' : n}</td>`;
  const order = s.sides.map((_, i) => i);
  const rows = s.targets
    .map((n) => {
      const dead = g.isDead(n) ? ' dead' : '';
      if (two) return `<tr class="${dead}">${cell(0, n)}${numCell(n)}${cell(1, n)}</tr>`;
      return `<tr class="${dead}">${numCell(n)}${order.map((i) => cell(i, n)).join('')}</tr>`;
    })
    .join('');
  const header = two ? `<tr>${head(0)}<th class="num"></th>${head(1)}</tr>` : `<tr><th class="num"></th>${order.map(head).join('')}</tr>`;
  return `<section class="g-center cricket">
    <div class="cur-strip">${currentHeader()}${dartSlots()}<div class="turn-total">${esc(g.turnTotalLabel())}</div></div>
    <table class="ctable n${s.sides.length}${two ? ' two' : ''}">${header}${rows}</table>
  </section>`;
}

function banner() {
  const g = game();
  if (g.finished) {
    const names = g.s.winners.map((i) => g.s.sides[i].name);
    const title = names.length > 1 ? `TIE: ${names.join(' & ')}` : `${names[0]} WINS${match.legs > 1 && !match.over ? ' THE LEG' : ''}!`;
    const next = match.over ? 'NEXT for results' : `NEXT to start leg ${match.legNumber + 1}`;
    return `<div class="g-banner win"><b>${esc(title)}</b><span>${next} · UNDO to correct</span></div>`;
  }
  if (g.s.locked) {
    const txt = g.s.bust ? 'BUST — REMOVE DARTS' : 'REMOVE DARTS';
    const auto = autoTimer ? ` (auto in ${autoLeft}s)` : '';
    return `<div class="g-banner"><b>${txt}</b><span>Press NEXT for the next player${auto}</span></div>`;
  }
  return '';
}

function render() {
  const g = game();
  const cricket = g.layout === 'cricket';
  const showBoard = store.settings.showBoard;
  const markers = g.s.darts.filter((h) => h.ring !== 'MISS').map(physicalCode);
  const legInfo = match.legs > 1 ? `Leg ${match.legNumber} · Best of ${match.legs}` : '';
  app.root.innerHTML = `
    <div class="game ${cricket ? 'layout-cricket' : 'layout-standard'}${showBoard ? '' : ' no-board'}">
      <header class="g-head">
        <div class="g-title">${esc(match.title)}<span class="g-desc">${esc(g.describe ? g.describe() : '')}</span></div>
        <div class="g-round">${esc(g.roundLabel())}</div>
        <div class="g-legs">${esc(legInfo)}</div>
      </header>
      <div class="g-body">
        ${cricket ? cricketCenter() : standardCenter()}
        ${showBoard ? `<aside class="g-board">${boardSVG({ highlights: g.highlights(), markers, flash: lastFlashCode, interactive: store.settings.clickBoard })}</aside>` : ''}
      </div>
      ${cricket ? '' : `<section class="g-sides n${g.s.sides.length}">${sideCards()}</section>`}
      ${banner()}
      <footer class="g-foot">
        <button class="btn" data-act="undo">↶ Undo</button>
        <button class="btn" data-act="miss">Miss</button>
        <button class="btn primary" data-act="next">Next ▶</button>
        <button class="btn" data-act="menu">☰ Menu</button>
      </footer>
    </div>`;
  app.root.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', (e) => { e.currentTarget.blur(); action(b.dataset.act); }),
  );
  if (store.settings.clickBoard) {
    const svg = app.root.querySelector('.board');
    svg && svg.addEventListener('click', (e) => {
      const seg = e.target.closest('[data-code]');
      if (seg) app.dart(parseHit(seg.dataset.code));
    });
  }
}

// ---- event handling ------------------------------------------------------------------------
function hitSound(h) {
  if (h.ring === 'MISS') return 'miss';
  if (h.dead) return 'dead';
  if (physicalCode(h) === 'DB') return 'dbull';
  if (h.number === 25) return 'bull';
  return h.ring === 'T' ? 'hit3' : h.ring === 'D' ? 'hit2' : 'hit1';
}

function sayTurnTotal() {
  const g = game();
  if (g.s.bust) return;
  if (match.gameId === 'x01' || match.gameId === 'countup') {
    const pts = g.s.darts.reduce((a, h) => a + (h.dead ? 0 : h.score), 0);
    audio.say(pts === 0 ? 'No score' : String(pts));
  }
}

function announceUp() {
  const g = game();
  const name = g.member.name;
  if (match.gameId === 'x01' && g.side.opened) {
    const co = g.suggestion();
    if (co && g.side.score <= 170) { audio.say(`${name}, you require ${g.side.score}`); return; }
  }
  audio.say(name);
}

function handle(events) {
  const g = game();
  let big = false;
  for (const e of events) {
    switch (e.type) {
      case 'hit':
        lastFlashCode = e.hit.ring === 'MISS' ? null : physicalCode(e.hit);
        audio.play(hitSound(e.hit));
        break;
      case 'bust':
        audio.play('bust');
        flash('BUST', { cls: 'bust', ms: 1300 });
        audio.say('Bust');
        big = true;
        break;
      case 'award':
        audio.play(e.tier >= 3 ? 'big' : 'award');
        flash(e.label, { cls: `award tier${e.tier}`, sub: g.member.name, ms: e.tier >= 3 ? 2400 : 1700 });
        audio.say(e.say);
        big = true;
        break;
      case 'close':
        audio.play('close');
        break;
      case 'killer':
        flash('KILLER!', { cls: 'award tier2', sub: e.name });
        audio.play('award');
        audio.say(`${e.name} is a killer`);
        break;
      case 'life':
        if (e.lives > 0) flash(`${e.name}  ${'♥'.repeat(e.lives)}`, { cls: 'info', ms: 900 });
        break;
      case 'eliminated':
        flash(`${e.name} IS OUT`, { cls: 'bust', ms: 1500 });
        audio.say(`${e.name} is out`);
        break;
      case 'gotcha':
        flash('GOTCHA!', { cls: 'award tier2', sub: `${e.name} back to zero` });
        audio.play('award');
        audio.say('Gotcha!');
        break;
      case 'halved':
        flash('HALVED!', { cls: 'bust', sub: e.name, ms: 1300 });
        audio.play('bust');
        break;
      case 'message':
        flash(e.text, { cls: 'info', ms: 1600 });
        break;
      case 'locked':
        toast('Remove your darts and press NEXT');
        break;
      case 'turn-end':
        if (!big) sayTurnTotal();
        startAuto();
        break;
      case 'next':
        clearFlashes(); // don't let the previous player's celebrations lag into this turn
        lastFlashCode = null;
        audio.play('next');
        announceUp();
        break;
      case 'win': {
        stopAuto();
        audio.play('win');
        const names = e.winners.map((i) => g.s.sides[i].name);
        const txt = names.length > 1 ? 'TIE GAME' : match.over ? 'GAME SHOT!' : 'LEG!';
        flash(txt, { cls: 'win', sub: names.join(' & '), ms: 2600 });
        audio.say(names.length > 1 ? 'Tie game' : `Game shot! ${names[0]} wins${match.over ? '' : ' the leg'}`);
        break;
      }
      default:
        break;
    }
  }
  save();
  render();
}

function save() {
  store.saveCurrent(match.serialize());
}

// ---- auto next ------------------------------------------------------------------------------
function startAuto() {
  stopAuto();
  const secs = Number(store.settings.autoNext) || 0;
  if (!secs) return;
  autoLeft = secs;
  autoTimer = setInterval(() => {
    autoLeft--;
    if (autoLeft <= 0) { stopAuto(); next(); } else render();
  }, 1000);
}

function stopAuto() {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
}

// ---- actions ----------------------------------------------------------------------------------
function next() {
  stopAuto();
  const g = game();
  if (g.finished) {
    clearFlashes();
    if (match.over) { finishMatch(); return; }
    match.nextLeg();
    audio.play('next');
    flash(`LEG ${match.legNumber}`, { cls: 'info', sub: `${game().side.name} throws first`, ms: 1500 });
    announceUp();
    lastFlashCode = null;
    save();
    render();
    return;
  }
  handle(g.nextTurn());
}

function undo() {
  stopAuto();
  if (game().undo()) {
    clearFlashes();
    audio.play('click');
    lastFlashCode = null;
    save();
    render();
  } else audio.play('error');
}

async function finishMatch() {
  const summary = match.summary();
  const winners = match.legs > 1 ? match.matchWinners() : game().s.winners;
  const rec = {
    id: 'g' + Date.now().toString(36),
    date: Date.now(),
    duration: Math.round((Date.now() - match.startedAt) / 1000),
    game: match.gameId,
    tile: match.tileId,
    title: match.title,
    options: match.options,
    legs: match.legs,
    legWins: match.legWins(),
    sides: match.sides.map((sd) => ({ name: sd.name, members: sd.members.map((m) => m.name) })),
    winners,
    placing: game().s.placing,
    players: summary.map((m) => ({ ...m, won: winners.includes(m.side) })),
  };
  store.clearCurrent();
  store.addHistory(rec).catch(() => {});
  app.go('results', { match, rec });
}

async function pauseMenu() {
  stopAuto();
  const r = await modal({
    title: 'Game menu',
    buttons: [
      { label: 'Resume', value: 'resume', cls: 'primary' },
      { label: 'Undo last dart', value: 'undo' },
      { label: 'Restart game', value: 'restart' },
      { label: 'Quit to main menu', value: 'quit', cls: 'danger' },
    ],
  });
  if (r === 'undo') undo();
  if (r === 'restart' && (await confirm('Restart this game?', 'All scores will be reset.', 'Restart'))) {
    match = new Match({ gameId: match.gameId, tileId: match.tileId, title: match.title, sides: match.sides, options: match.options });
    lastFlashCode = null;
    save();
    render();
  }
  if (r === 'quit' && (await confirm('Quit this game?', 'The game will not be saved to stats.', 'Quit'))) {
    store.clearCurrent();
    app.go('home');
  }
}

function action(a) {
  switch (a) {
    case 'select':
    case 'next': next(); return true;
    case 'undo':
    case 'back': undo(); return true;
    case 'miss': app.dart(MISS); return true;
    case 'menu': pauseMenu(); return true;
    default: return true; // swallow navigation keys during play
  }
}

export default {
  enter(params) {
    match = params.match;
    lastFlashCode = null;
    stopAuto();
    save();
    render();
    announceUp();
  },
  leave() {
    stopAuto();
    clearFlashes();
  },
  dart(hit) {
    const ev = game().throwDart(hit);
    if (ev.length === 1 && (ev[0].type === 'ignored' || ev[0].type === 'locked')) {
      if (ev[0].type === 'locked') {
        const b = app.root.querySelector('.g-banner');
        b && b.classList.remove('nudge');
        b && void b.offsetWidth;
        b && b.classList.add('nudge');
      }
      return;
    }
    stopAuto();
    handle(ev);
  },
  action,
};
