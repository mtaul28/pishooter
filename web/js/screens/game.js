// In-game screen: scoreboard, dart slots, board view, turn flow, awards and announcer.
import { app } from '../main.js';
import { store } from '../store.js';
import { audio } from '../audio.js';
import { media } from '../media.js';
import { Match } from '../engine/registry.js';
import { parseHit, shortLabel, longLabel, physicalCode, MISS } from '../engine/segments.js';
import { boardSVG } from '../ui/board.js';
import { esc, flash, clearFlashes, modal, confirm, toast } from '../ui/dom.js';

let match = null;
let lastFlashCode = null;
let autoTimer = null;
let autoLeft = 0;
let pendingHit = null; // code of the dart whose hit animation plays after the next render
let pendingBoxFx = []; // [{ event, side }] clips to play inside player score boxes after the next render
const boxAnimating = new Set(); // sides whose score box is showing a clip (its text is hidden)
// The Temp Score box hides its text while a hit clip is actually on screen.
const hitPlaying = () => !!document.querySelector('#layer-media video.fx-hit');
let background = null; // pack background chosen for this match

const arcade = () => store.settings.layout !== 'classic';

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
    return `<div class="g-banner win"><b>${esc(title)}</b><span>${next} · UP › Unthrow to correct</span></div>`;
  }
  if (g.s.locked) {
    const txt = g.s.bust ? 'BUST — REMOVE DARTS' : 'REMOVE DARTS';
    const auto = autoTimer ? ` (auto in ${autoLeft}s)` : '';
    return `<div class="g-banner"><b>${txt}</b><span>Press NEXT for the next player${auto}</span></div>`;
  }
  return '';
}

// ---- arcade (G3-style) layout ---------------------------------------------------------------------
// Player boxes down both sides, header across the top, play area in the middle, a dart ticker
// along the bottom, and a Temp Score box where each dart's hit animation plays.
const DART_ICON = `<svg class="dart-icon" viewBox="0 0 120 24" aria-hidden="true"><path d="M2 12 L22 10 L22 14 Z" fill="#cfd6e6"/>
  <rect x="22" y="9" width="44" height="6" rx="3" fill="#8a93a8"/><rect x="30" y="8" width="26" height="8" rx="2" fill="#c9a54a"/>
  <rect x="66" y="10.5" width="22" height="3" fill="#cfd6e6"/><path d="M86 12 L118 1 L112 12 L118 23 Z" fill="#e3263f"/></svg>`;

function sidePoints(i) {
  const g = game();
  let pts = 0, darts = 0, marks = 0;
  g.s.sides[i].members.forEach((_, j) => { const st = g.s.stats[`${i}:${j}`]; pts += st.points; darts += st.darts; marks += st.marks; });
  return { pts, darts, marks };
}

function sideStat(i) {
  const g = game();
  const { pts, darts, marks } = sidePoints(i);
  if (g.layout === 'cricket') return { v: darts ? ((marks / darts) * 3).toFixed(2) : '0.00', l: 'MPR' };
  if (['x01', 'countup', 'shanghai', 'halveit', 'gotcha'].includes(match.gameId)) return { v: darts ? (pts / darts).toFixed(2) : '0.00', l: 'PPD' };
  return { v: g.sideSub(i) || '—', l: '' };
}

function nextUpName() {
  const g = game();
  const n = g.s.sides.length;
  for (let k = 1; k <= n; k++) {
    const sd = g.s.sides[(g.s.cur + k) % n];
    if (!sd.out) return sd.members.length > 1 ? sd.members[k === n ? (sd.memberIdx + 1) % sd.members.length : sd.memberIdx].name : sd.name;
  }
  return '';
}

function arcadeBox(i) {
  const g = game();
  const sd = g.s.sides[i];
  const up = i === g.s.cur && !g.finished;
  const won = g.finished && g.s.winners.includes(i);
  const member = sd.members.length > 1 ? `<div class="ab-member">${esc(sd.members[sd.memberIdx].name)}</div>` : '';
  const score = String(g.sideScore(i));
  return `<div class="ar-box${up ? ' up' : ''}${sd.out ? ' out' : ''}${won ? ' won' : ''}${boxAnimating.has(i) ? ' animating' : ''}" data-side="${i}">
    <div class="ab-name">${esc(sd.name)}</div>${member}
    <div class="ab-score${score.length > 4 ? ' long' : ''}">${esc(score)}</div>${legDots(i)}</div>`;
}

function arcadeTicker() {
  const g = game();
  const slots = [0, 1, 2].map((i) => {
    const h = g.s.darts[i];
    if (!h) return `<div class="tk-slot empty${i === g.s.darts.length && !g.s.locked ? ' next' : ''}" data-slot="${i}">${g.s.locked ? '' : DART_ICON}</div>`;
    const cls = h.ring === 'MISS' || h.dead ? ' dim' : h.ring === 'T' ? ' triple' : h.ring === 'D' || h.ring === 'DB' ? ' double' : '';
    const sub = g.dartSub(h);
    return `<div class="tk-slot${cls}" data-slot="${i}">${esc(longLabel(h))}${sub && sub !== String(h.score) ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }).join('<i class="tk-sep"></i>');
  // The lower row normally shows each player's stat; it becomes the message strip when the turn or game is over.
  let lower;
  if (g.finished) {
    const names = g.s.winners.map((i) => g.s.sides[i].name);
    const title = names.length > 1 ? `TIE: ${names.join(' & ')}` : `${names[0]} WINS${match.legs > 1 && !match.over ? ' THE LEG' : ''}`;
    lower = `<div class="tk-msg win">${esc(title)}<small>${match.over ? 'NEXT for results' : `NEXT for leg ${match.legNumber + 1}`} · UP › Unthrow to correct</small></div>`;
  } else if (g.s.locked) {
    const auto = autoTimer ? ` · auto in ${autoLeft}s` : '';
    lower = `<div class="tk-msg flash">${g.s.bust ? 'BUST · ' : ''}REMOVE DARTS<small>Next up: ${esc(nextUpName())}${auto}</small></div>`;
  } else {
    lower = g.s.sides.map((sd, i) => {
      const st = sideStat(i);
      return `<div class="tk-stat${i === g.s.cur ? ' up' : ''}${sd.out ? ' out' : ''}"><b>${esc(st.v)}</b><i>${esc(st.l)}</i></div>`;
    }).join('');
  }
  return `<footer class="ar-ticker"><div class="tk-darts">${slots}</div><div class="tk-stats">${lower}</div></footer>`;
}

function arcadeCenter(showBoard, markers) {
  const g = game();
  if (g.layout === 'cricket') {
    const s = g.s;
    const left = s.sides.map((_, i) => i).filter((i) => i % 2 === 0);
    const right = s.sides.map((_, i) => i).filter((i) => i % 2 === 1);
    const col = (i) => `<th class="${i === s.cur && !g.finished ? 'up' : ''}">${i + 1}</th>`;
    const cell = (i, n) => `<td class="${i === s.cur && !g.finished ? 'up' : ''}">${markGlyph(s.sides[i].marks[n])}</td>`;
    const rows = s.targets.map((n) => `<tr class="${g.isDead(n) ? 'dead' : ''}">${left.map((i) => cell(i, n)).join('')}<td class="num">${n === 25 ? 'B' : n}</td>${right.map((i) => cell(i, n)).join('')}</tr>`).join('');
    return `<main class="ar-main cricket"><table class="ar-cricket n${s.sides.length}" style="--rows:${s.targets.length}"><tr>${left.map(col).join('')}<th class="num"></th>${right.map(col).join('')}</tr>${rows}</table></main>`;
  }
  const c = g.center();
  const sd = g.side;
  const who = sd.members.length > 1 ? `${esc(g.member.name)} <small>${esc(sd.name)}</small>` : esc(sd.name);
  const board = showBoard ? `<div class="ar-board">${boardSVG({ highlights: g.highlights(), markers, flash: lastFlashCode, interactive: store.settings.clickBoard })}</div>` : '';
  return `<main class="ar-main${showBoard ? ' with-board' : ''}">
    <div class="ar-info"><div class="ai-name">${who}</div>${c.label ? `<div class="ai-label">${esc(c.label)}</div>` : ''}
      <div class="ai-big${String(c.big).length > 4 ? ' long' : ''}">${esc(c.big)}</div><div class="ai-hint">${esc(c.hint || '')}</div></div>${board}</main>`;
}

function renderArcade() {
  const g = game();
  const cricket = g.layout === 'cricket';
  const showBoard = store.settings.showBoard && !cricket;
  const markers = g.s.darts.filter((h) => h.ring !== 'MISS').map(physicalCode);
  const idx = g.s.sides.map((_, i) => i);
  const legInfo = match.legs > 1 ? ` · Leg ${match.legNumber}/${match.legs}` : '';
  const temp = g.s.bust ? 'BUST' : String(g.turnTotalLabel());
  app.root.innerHTML = `
    <div class="game arcade${cricket ? ' layout-cricket' : ''} n${g.s.sides.length}"${background ? ` style="--ar-bg:url('${background}')"` : ''}>
      <aside class="ar-col left">${idx.filter((i) => i % 2 === 0).map(arcadeBox).join('')}</aside>
      <aside class="ar-col right">${idx.filter((i) => i % 2 === 1).map(arcadeBox).join('')}</aside>
      <header class="ar-head"><div class="ah-game">${esc(match.title)}<small>${esc((g.describe ? g.describe() : '') + legInfo)}</small></div>
        <div class="ah-badge"><span class="logo-dart">◎</span></div><div class="ah-round">${esc(g.roundLabel())}</div></header>
      ${arcadeCenter(showBoard, markers)}
      <div class="ar-logo"><div class="logo">PI<span>SHOOTER</span><b class="logo-g3">G3</b></div>
        <div class="ar-btns"><button data-act="undo" title="Undo">↶</button><button data-act="miss" title="Miss">✕</button><button data-act="next" title="Next">▶</button><button data-act="menu" title="Menu">☰</button></div></div>
      ${arcadeTicker()}
      <div class="ar-temp${hitPlaying() ? ' animating' : ''}"><div class="t-label">Temp Score</div><div class="t-val${temp.length > 4 ? ' long' : ''}">${esc(temp)}</div></div>
    </div>`;
  bindGame();
}

function bindGame() {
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
  // Clips that play inside a player's score box (Gotcha). The box re-renders when done.
  media.reposition();
  for (const { event, side } of pendingBoxFx.splice(0)) {
    const v = media.playIn(event, `.ar-box[data-side="${side}"]`);
    if (!v) { boxAnimating.delete(side); continue; }
    const done = () => { if (boxAnimating.delete(side)) render(); };
    v.addEventListener('ended', done);
    v.addEventListener('error', done);
  }
  // Play the latest dart's animation inside the Temp Score box (arcade, as on the G3) or
  // mid-screen (classic). The box's own score is hidden until the animation finishes.
  if (pendingHit) {
    const code = pendingHit;
    pendingHit = null;
    const v = media.hit(code, arcade() ? '.ar-temp' : null);
    if (v && arcade()) {
      app.root.querySelector('.ar-temp').classList.add('animating');
      const done = () => {
        const box = app.root.querySelector('.ar-temp');
        if (box && !hitPlaying()) box.classList.remove('animating');
      };
      v.addEventListener('ended', done);
      v.addEventListener('error', done);
    }
  }
}

function render() {
  if (arcade()) { renderArcade(); return; }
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
  bindGame();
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
  // Changing player clears the last turn's effects first, so effects raised in this same batch
  // (e.g. Bermuda Triangle's HALVED skull at the end of the turn) still get to play.
  if (events.some((e) => e.type === 'next')) {
    clearFlashes();
    media.clear();
    boxAnimating.clear();
  }
  for (const e of events) {
    switch (e.type) {
      case 'hit':
        lastFlashCode = e.hit.ring === 'MISS' ? null : physicalCode(e.hit);
        audio.play(hitSound(e.hit));
        // Like the G3, show what was hit even when it doesn't score (e.g. a 12 in cricket).
        pendingHit = physicalCode(e.hit);
        break;
      case 'bust':
        big = true;
        if (media.play('bust')) break;
        audio.play('bust');
        flash('BUST', { cls: 'bust', ms: 1300 });
        audio.say('Bust');
        break;
      case 'award':
        big = true;
        if (media.play(e.id)) break;
        audio.play(e.tier >= 3 ? 'big' : 'award');
        flash(e.label, { cls: `award tier${e.tier}`, sub: g.member.name, ms: e.tier >= 3 ? 2400 : 1700 });
        audio.say(e.say);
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
        // Arcade: the 3-2-1 GOTCHA clip plays in the victim's score box, then it shows 0.
        if (arcade() && media.has('gotcha')) {
          boxAnimating.add(e.side);
          pendingBoxFx.push({ event: 'gotcha', side: e.side });
          break;
        }
        if (media.play('gotcha')) break;
        flash('GOTCHA!', { cls: 'award tier2', sub: `${e.name} back to zero` });
        audio.play('award');
        audio.say('Gotcha!');
        break;
      case 'halved': {
        const clip = media.play('halved');
        if (!clip || !clip.sound) audio.play('bust'); // the G3 skull clip is silent
        if (clip) break;
        flash('HALVED!', { cls: 'bust', sub: e.name, ms: 1300 });
        break;
      }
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
        lastFlashCode = null;
        audio.play('next');
        announceUp();
        break;
      case 'win': {
        stopAuto();
        const names = e.winners.map((i) => g.s.sides[i].name);
        if (media.play('win')) break;
        audio.play('win');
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
    media.clear();
    boxAnimating.clear();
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

// The G3 in-game menu (UP, or hold SELECT). "Unthrow" comes first so UP then SELECT fixes a
// bounce-out; hold SELECT closes the menu.
async function gameMenu() {
  stopAuto();
  const r = await modal({
    title: 'Game Menu',
    html: `<div class="gmenu-sub">${esc(match.title)} · ${esc(game().roundLabel())}</div>`,
    cls: 'g3-modal',
    buttons: [
      { label: 'Unthrow Last Dart', value: 'undo' },
      { label: 'Resume Game', value: 'resume' },
      { label: 'Modify Game', value: 'modify' },
      { label: 'Restart Game', value: 'restart' },
      { label: 'Cancel Game', value: 'quit', cls: 'danger' },
    ],
  });
  if (r === 'undo') undo();
  // Setup, filled in from this game. Backing out of it returns here with the game untouched.
  if (r === 'modify') app.go('setup', { tileId: match.tileId, modify: match });
  if (r === 'restart' && (await confirm('Restart this game?', 'All scores will be reset.', 'Restart'))) {
    match = new Match({ gameId: match.gameId, tileId: match.tileId, title: match.title, sides: match.sides, options: match.options });
    lastFlashCode = null;
    save();
    render();
  }
  if (r === 'quit' && (await confirm('Cancel this game?', 'Scores will not be saved to stats.', 'Cancel Game', 'Keep Playing'))) {
    store.clearCurrent();
    app.go('home');
  }
}

function action(a) {
  switch (a) {
    // G3 panel: SELECT = player change, UP (or hold SELECT) = game menu, DOWN = miss.
    // A dedicated UNDO button or key still unthrows the last dart directly.
    case 'select':
    case 'next': next(); return true;
    case 'undo':
    case 'back': undo(); return true;
    case 'down':
    case 'miss': app.dart(MISS); return true;
    case 'up':
    case 'select_hold':
    case 'menu': gameMenu(); return true;
    default: return true; // swallow navigation keys during play
  }
}

export default {
  enter(params) {
    match = params.match;
    background = media.background();
    lastFlashCode = null;
    stopAuto();
    save();
    render();
    announceUp();
  },
  leave() {
    stopAuto();
    clearFlashes();
    media.clear();
  },
  dart(hit) {
    const ev = game().throwDart(hit);
    if (ev.length === 1 && (ev[0].type === 'ignored' || ev[0].type === 'locked')) {
      if (ev[0].type === 'locked') {
        const b = app.root.querySelector('.g-banner, .tk-msg');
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
