// Engine tests. Open /tests.html in a browser to run them.
import { parseHit } from './engine/segments.js';
import { checkout } from './engine/checkout.js';
import { createGame, Match } from './engine/registry.js';

const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, err: e.message }); }
}
function eq(a, b, msg = '') {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
}
const H = (c) => parseHit(c);
const sides = (...names) => names.map((n) => ({ name: n, members: [{ name: n }] }));
const play = (g, codes) => { const ev = []; for (const c of codes) ev.push(...(c === '>' ? g.nextTurn() : g.throwDart(H(c)))); return ev; };
const has = (ev, type) => ev.some((e) => e.type === type);

test('parse hits', () => {
  eq(H('T20').score, 60); eq(H('D16').score, 32); eq(H('SB').score, 25); eq(H('DB').score, 50);
  eq(H('SO7').score, 7); eq(H('miss').score, 0); eq(H('21'), null);
});

test('checkout table spot checks', () => {
  eq(checkout(170), ['T20', 'T20', 'DB']);
  eq(checkout(160), ['T20', 'T20', 'D20']);
  eq(checkout(100), ['T20', 'D20']);
  eq(checkout(40), ['D20']);
  eq(checkout(50), ['DB']);
  eq(checkout(81), ['T19', 'D12']);
  eq(checkout(169), null);
  eq(checkout(159), null);
  eq(checkout(100, 1), null);
  eq(checkout(60, 1, 'master'), ['T20']);
  eq(checkout(3, 3, 'open'), ['S3']);
  eq(checkout(121).length, 3);
  eq(checkout(2, 3, 'master'), ['D1']);
});

test('x01 basic scoring and win', () => {
  const g = createGame('x01', sides('A', 'B'), { start: 101, out: 'double' });
  play(g, ['T20', 'S1', 'MISS', '>']);
  eq(g.s.sides[0].score, 40);
  play(g, ['S20', '>']);
  eq(g.s.sides[1].score, 81);
  const ev = play(g, ['D20']);
  eq(g.finished, true); eq(g.s.winners, [0]); eq(has(ev, 'win'), true);
});

test('x01 bust rules', () => {
  const g = createGame('x01', sides('A'), { start: 40, out: 'double' });
  let ev = play(g, ['S20', 'S19']);
  eq(has(ev, 'bust'), true, 'leaving 1 busts');
  eq(g.s.sides[0].score, 40);
  eq(g.s.locked, true);
  play(g, ['>']);
  ev = play(g, ['S20', 'S20']);
  eq(has(ev, 'bust'), true, 'finishing on single busts');
  play(g, ['>', 'S10', 'D15']);
  eq(g.finished, true);
});

test('x01 double in', () => {
  const g = createGame('x01', sides('A'), { start: 301, in: 'double', out: 'double' });
  play(g, ['T20', 'D10', 'S5']);
  eq(g.s.sides[0].score, 276);
  play(g, ['>']);
  play(g, ['T20']);
  eq(g.s.sides[0].score, 216);
});

test('x01 fat bull and ton 80 award', () => {
  const g = createGame('x01', sides('A'), { start: 501, bull: 'fat' });
  const ev = play(g, ['T20', 'T20', 'T20']);
  eq(ev.filter((e) => e.type === 'award').map((e) => e.id), ['ton80']);
  play(g, ['>', 'SB']);
  eq(g.s.sides[0].score, 271);
});

test('x01 undo restores state', () => {
  const g = createGame('x01', sides('A', 'B'), { start: 501 });
  play(g, ['T20', 'T20', '>']);
  eq(g.s.cur, 1);
  g.undo();
  eq(g.s.cur, 0);
  g.undo();
  eq(g.s.sides[0].score, 441);
});

test('x01 round limit decides by lowest score', () => {
  const g = createGame('x01', sides('A', 'B'), { start: 501, rounds: 1 });
  play(g, ['T20', '>', 'T19', '>']);
  eq(g.finished, true); eq(g.s.winners, [0]);
});

test('cricket standard marks, scoring and win', () => {
  const g = createGame('cricket', sides('A', 'B'), { mode: 'standard', numbers: 'standard' });
  play(g, ['T20', 'T20', '>', '>']);
  eq(g.s.sides[0].points, 60);
  eq(g.s.sides[0].marks[20], 3);
  play(g, ['T19', 'T18', 'T17', '>', 'T20', '>']);
  eq(g.s.sides[1].marks[20], 3);
  play(g, ['T20']);
  eq(g.s.sides[0].points, 60, 'dead number does not score');
  play(g, ['T16', 'T15', '>', '>', 'DB', 'SB']);
  eq(g.finished, true); eq(g.s.winners, [0]);
});

test('cricket cut-throat gives points to opponents', () => {
  const g = createGame('cricket', sides('A', 'B', 'C'), { mode: 'cutthroat' });
  play(g, ['T20', 'T20', '>', 'T20', '>']);
  eq(g.s.sides[1].points, 60); eq(g.s.sides[2].points, 60);
  eq(g.s.sides[0].points, 0);
});

test('cricket white horse award', () => {
  const g = createGame('cricket', sides('A'), { mode: 'standard' });
  const ev = play(g, ['T20', 'T19', 'T18']);
  eq(ev.filter((e) => e.type === 'award').map((e) => e.id), ['whiteHorse']);
});

test('count-up ends after rounds', () => {
  const g = createGame('countup', sides('A', 'B'), { rounds: 2 });
  play(g, ['T20', '>', 'S1', '>', 'S1', '>', 'S1', '>']);
  eq(g.finished, true); eq(g.s.winners, [0]); eq(g.s.sides[0].score, 61);
});

test('shanghai instant win', () => {
  const g = createGame('shanghai', sides('A', 'B'), { rounds: 7, instant: 'on' });
  play(g, ['S1', '>', 'S1', '>']);
  const ev = play(g, ['S2', 'D2', 'T2']);
  eq(g.finished, true); eq(g.s.winners, [0]); eq(has(ev, 'award'), true);
});

test('round the clock with skip and bull', () => {
  const g = createGame('rtc', sides('A'), { ring: 'any', skip: 'on', bull: 'on' });
  play(g, ['T1', 'S4', 'D5']);
  eq(g.s.sides[0].pos, 6);
  g.s.sides[0].pos = 19;
  play(g, ['>', 'T20']);
  eq(g.s.sides[0].pos, 20, 'cannot skip the bull');
  play(g, ['SB']);
  eq(g.finished, true);
});

test('killer', () => {
  const g = createGame('killer', sides('A', 'B'), { lives: 1, ring: 'double', selfHit: 'lose' });
  const a = g.s.sides[0].number, b = g.s.sides[1].number;
  play(g, ['D' + b]);
  eq(g.s.sides[1].lives, 1, 'not a killer yet');
  play(g, ['D' + a, 'D' + b]);
  eq(g.finished, true); eq(g.s.winners, [0]);
});

test('baseball extra innings', () => {
  const g = createGame('baseball', sides('A', 'B'), { innings: 1 });
  play(g, ['S1', '>', 'S1', '>']);
  eq(g.finished, false);
  eq(g.s.round, 2);
  play(g, ['T2', '>', '>']);
  eq(g.finished, true); eq(g.s.winners, [0]);
});

test('halve-it halves on a miss', () => {
  const g = createGame('halveit', sides('A'), { preset: 'classic' });
  play(g, ['T15', '>']);
  eq(g.s.sides[0].score, 45);
  play(g, ['S1', '>']);
  eq(g.s.sides[0].score, 22);
});

test('gotcha resets matched score and busts', () => {
  const g = createGame('gotcha', sides('A', 'B'), { target: 301 });
  play(g, ['T20', '>', 'T20']);
  eq(g.s.sides[0].score, 0);
  const x = createGame('gotcha', sides('A'), { target: 20 });
  const ev = play(x, ['S10', 'S20']);
  eq(has(ev, 'bust'), true); eq(x.s.sides[0].score, 0);
});

test('golf counts last dart', () => {
  const g = createGame('golf', sides('A'), { holes: 9 });
  play(g, ['S5', 'D1', '>']);
  eq(g.s.sides[0].total, 1);
  play(g, ['>']);
  eq(g.s.sides[0].total, 6, 'no dart is 5 strokes');
});

test("bob's 27", () => {
  const g = createGame('bobs27', sides('A'), { survival: 'on' });
  play(g, ['D1', 'D1', 'S1', '>']);
  eq(g.s.sides[0].score, 31);
  play(g, ['>']);
  eq(g.s.sides[0].score, 27);
  g.s.sides[0].score = 2;
  play(g, ['>']);
  eq(g.finished, true);
});

test('teams rotate members', () => {
  const g = createGame('x01', [{ name: 'T1', members: [{ name: 'a' }, { name: 'b' }] }, { name: 'T2', members: [{ name: 'c' }, { name: 'd' }] }], { start: 501 });
  const who = [];
  for (let i = 0; i < 4; i++) { who.push(g.member.name); g.nextTurn(); }
  eq(who, ['a', 'c', 'b', 'd']);
});

test('match best of 3 and serialization', () => {
  const m = new Match({ gameId: 'x01', tileId: '301', title: '301', sides: sides('A', 'B'), options: { start: 40, out: 'open', legs: 3 } });
  play(m.game, ['D20']);
  eq(m.over, false);
  m.nextLeg();
  eq(m.game.s.cur, 1, 'loser starts leg 2');
  const r = Match.restore(JSON.parse(JSON.stringify(m.serialize())));
  play(r.game, ['>', 'D20']);
  eq(r.over, true); eq(r.matchWinners(), [0]);
});

// ---- render ------------------------------------------------------------------
const out = document.getElementById('out');
const failed = results.filter((r) => !r.ok);
out.innerHTML = `<h1 class="${failed.length ? 'bad' : 'good'}">${results.length - failed.length} / ${results.length} passed</h1>` +
  results.map((r) => `<div class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ' — ' + r.err}</div>`).join('');
window.testResults = results;
