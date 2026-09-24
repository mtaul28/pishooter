// Game catalog: engines, their options, and the menu tiles (presets) that launch them.
import { X01 } from './games/x01.js';
import { Cricket } from './games/cricket.js';
import { CountUp, Shanghai, RoundTheClock, Killer, Baseball, HalveIt, Gotcha, Golf, Bobs27 } from './games/party.js';

const opt = (key, label, choices, def) => ({ key, label, choices, def: def ?? choices[0][0] });
const ROUNDS = (d, list = [0, 10, 15, 20, 25]) =>
  opt('rounds', 'Round limit', list.map((n) => [n, n ? String(n) : 'None']), d);
const LEGS = opt('legs', 'Match', [[1, 'Single leg'], [3, 'Best of 3'], [5, 'Best of 5'], [7, 'Best of 7']], 1);
const BULL = opt('bull', 'Bull', [['split', 'Split (25/50)'], ['fat', 'Fat (50/50)']]);

export const GAMES = {
  x01: {
    name: '01', engine: X01, teams: true, legs: true, min: 1, max: 8,
    options: [
      opt('start', 'Start score', [[301, '301'], [501, '501'], [701, '701'], [901, '901'], [1001, '1001']], 501),
      opt('in', 'In', [['open', 'Open in'], ['double', 'Double in'], ['master', 'Master in']]),
      opt('out', 'Out', [['open', 'Open out'], ['double', 'Double out'], ['master', 'Master out']], 'double'),
      BULL,
      ROUNDS(0),
      LEGS,
    ],
  },
  cricket: {
    name: 'Cricket', engine: Cricket, teams: true, legs: true, min: 1, max: 8,
    options: [
      opt('mode', 'Scoring', [['standard', 'Standard'], ['cutthroat', 'Cut-Throat'], ['noscore', 'No-Score']]),
      opt('numbers', 'Numbers', [['standard', '15–20 + Bull'], ['tactics', 'Tactics 10–20'], ['wild', 'Wild Card']]),
      ROUNDS(20),
      LEGS,
    ],
  },
  countup: {
    name: 'Count-Up', engine: CountUp, teams: true, legs: true, min: 1, max: 8,
    options: [opt('rounds', 'Rounds', [[3, '3'], [5, '5'], [8, '8'], [10, '10'], [15, '15']], 8), BULL, LEGS],
  },
  shanghai: {
    name: 'Shanghai', engine: Shanghai, teams: true, legs: true, min: 1, max: 8,
    options: [
      opt('rounds', 'Rounds', [[7, '1 – 7'], [10, '1 – 10'], [20, '1 – 20']], 7),
      opt('instant', 'Shanghai wins', [['on', 'Instant win'], ['off', 'Bonus only']]),
      LEGS,
    ],
  },
  rtc: {
    name: 'Round the Clock', engine: RoundTheClock, teams: false, legs: true, min: 1, max: 8,
    options: [
      opt('ring', 'Must hit', [['any', 'Any segment'], ['single', 'Singles'], ['double', 'Doubles'], ['triple', 'Triples']]),
      opt('skip', 'Doubles/triples skip ahead', [['off', 'No'], ['on', 'Yes']]),
      opt('bull', 'Finish on bull', [['on', 'Yes'], ['off', 'No']]),
      ROUNDS(0, [0, 10, 15, 20]),
      LEGS,
    ],
  },
  killer: {
    name: 'Killer', engine: Killer, teams: false, legs: true, min: 2, max: 8,
    options: [
      opt('lives', 'Lives', [[3, '3'], [5, '5'], [1, '1']]),
      opt('ring', 'Target', [['double', 'Doubles'], ['triple', 'Triples'], ['any', 'Whole number']]),
      opt('selfHit', 'Hit own number as killer', [['lose', 'Lose a life'], ['ignore', 'No effect']]),
      LEGS,
    ],
  },
  baseball: {
    name: 'Baseball', engine: Baseball, teams: true, legs: true, min: 1, max: 8,
    options: [opt('innings', 'Innings', [[9, '9'], [7, '7'], [5, '5']]), LEGS],
  },
  halveit: {
    name: 'Halve-It', engine: HalveIt, teams: true, legs: true, min: 1, max: 8,
    options: [
      opt('preset', 'Targets', [['classic', 'Classic (9)'], ['bermuda', 'Bermuda Triangle (13)'], ['long', 'Long (12)']]),
      LEGS,
    ],
  },
  gotcha: {
    name: 'Gotcha', engine: Gotcha, teams: false, legs: true, min: 2, max: 8,
    options: [opt('target', 'Race to', [[301, '301'], [201, '201'], [501, '501']]), LEGS],
  },
  golf: {
    name: 'Golf', engine: Golf, teams: false, legs: true, min: 1, max: 8,
    options: [opt('holes', 'Holes', [[9, '9'], [18, '18']]), LEGS],
  },
  bobs27: {
    name: "Bob's 27", engine: Bobs27, teams: false, legs: false, min: 1, max: 8,
    options: [opt('survival', 'Knock out at zero', [['on', 'Yes'], ['off', 'No (play all 21)']])],
  },
};

// Menu tiles. `game` = engine key, `preset` = option overrides.
export const CATEGORIES = [
  { id: '01', name: '01 Games', color: 'red' },
  { id: 'cricket', name: 'Cricket', color: 'green' },
  { id: 'party', name: 'Party Games', color: 'gold' },
  { id: 'practice', name: 'Practice', color: 'blue' },
];

export const TILES = [
  { id: '301', cat: '01', game: 'x01', name: '301', preset: { start: 301, out: 'open' }, desc: 'Race from 301 to zero. Straight in, open out.' },
  { id: '501', cat: '01', game: 'x01', name: '501', preset: { start: 501, out: 'double' }, desc: 'The classic. Finish exactly on a double.' },
  { id: '701', cat: '01', game: 'x01', name: '701', preset: { start: 701, out: 'double' }, desc: 'Longer 01 game, great for teams.' },
  { id: '901', cat: '01', game: 'x01', name: '901', preset: { start: 901, out: 'double' }, desc: 'Long-form 01.' },
  { id: '1001', cat: '01', game: 'x01', name: '1001', preset: { start: 1001, out: 'double' }, desc: 'Marathon 01 for big teams.' },
  { id: 'd301', cat: '01', game: 'x01', name: 'Double In 301', preset: { start: 301, in: 'double', out: 'double' }, desc: 'Double to start, double to finish.' },
  { id: 'cricket', cat: 'cricket', game: 'cricket', name: 'Cricket', preset: { mode: 'standard' }, desc: 'Close 15–20 and bull, score on open numbers.' },
  { id: 'cutthroat', cat: 'cricket', game: 'cricket', name: 'Cut-Throat', preset: { mode: 'cutthroat' }, desc: 'Points go to your opponents. Lowest score wins.' },
  { id: 'noscore', cat: 'cricket', game: 'cricket', name: 'No-Score Cricket', preset: { mode: 'noscore' }, desc: 'First to close every number wins.' },
  { id: 'wild', cat: 'cricket', game: 'cricket', name: 'Wild Card Cricket', preset: { numbers: 'wild' }, desc: 'Six random numbers plus the bull.' },
  { id: 'tactics', cat: 'cricket', game: 'cricket', name: 'Tactics', preset: { numbers: 'tactics' }, desc: 'Cricket played on 10 through 20 and bull.' },
  { id: 'countup', cat: 'party', game: 'countup', name: 'Count-Up', preset: {}, desc: 'Highest score after 8 rounds wins.' },
  { id: 'shanghai', cat: 'party', game: 'shanghai', name: 'Shanghai', preset: {}, desc: 'Round N scores only on N. Single, double and triple in one turn wins.' },
  { id: 'killer', cat: 'party', game: 'killer', name: 'Killer', preset: {}, desc: 'Become a killer, then take everyone’s lives.' },
  { id: 'baseball', cat: 'party', game: 'baseball', name: 'Baseball', preset: {}, desc: 'Nine innings. Hit the inning number to score runs.' },
  { id: 'halveit', cat: 'party', game: 'halveit', name: 'Halve-It', preset: { preset: 'classic' }, desc: 'Hit the target or lose half your score.' },
  { id: 'bermuda', cat: 'party', game: 'halveit', name: 'Bermuda Triangle', preset: { preset: 'bermuda' }, desc: 'Thirteen rounds of Halve-It.' },
  { id: 'gotcha', cat: 'party', game: 'gotcha', name: 'Gotcha', preset: {}, desc: 'Race to exactly 301 — match a score to reset it.' },
  { id: 'golf', cat: 'party', game: 'golf', name: 'Golf', preset: {}, desc: 'Nine holes. Lowest strokes wins.' },
  { id: 'rtc', cat: 'practice', game: 'rtc', name: 'Round the Clock', preset: {}, desc: 'Hit 1 through 20 in order, then the bull.' },
  { id: 'rtcd', cat: 'practice', game: 'rtc', name: 'Doubles Around', preset: { ring: 'double' }, desc: 'Round the Clock on doubles only.' },
  { id: 'rtct', cat: 'practice', game: 'rtc', name: 'Triples Around', preset: { ring: 'triple' }, desc: 'Round the Clock on triples only.' },
  { id: 'bobs27', cat: 'practice', game: 'bobs27', name: "Bob's 27", preset: {}, desc: 'Doubles practice. Start at 27, don’t hit zero.' },
  { id: 'bullpractice', cat: 'practice', game: 'countup', name: '9-Dart Shootout', preset: { rounds: 3 }, desc: 'Highest total in nine darts.' },
];

export function defaultOptions(gameId, preset = {}) {
  const g = GAMES[gameId];
  const o = Object.fromEntries(g.options.map((x) => [x.key, x.def]));
  return { ...o, ...preset };
}

export function describeOption(gameId, key, value) {
  const o = GAMES[gameId].options.find((x) => x.key === key);
  const c = o && o.choices.find((x) => x[0] === value);
  return c ? c[1] : String(value);
}

export function createGame(gameId, sides, options, saved = null) {
  const g = GAMES[gameId];
  return new g.engine(g, sides, options, saved);
}

// A match is a series of legs of the same game; starting side rotates each leg.
export class Match {
  constructor({ gameId, tileId, title, sides, options }, saved = null) {
    this.gameId = gameId;
    this.tileId = tileId;
    this.title = title;
    this.sides = sides;
    this.options = options;
    this.legs = Number(options.legs) || 1;
    if (saved) {
      this.completed = saved.completed;
      this.legSummaries = saved.legSummaries || [];
      this.startedAt = saved.startedAt;
      this.game = createGame(gameId, sides, { ...options, firstSide: saved.firstSide }, saved.game);
      this.firstSide = saved.firstSide;
    } else {
      this.completed = [];
      this.legSummaries = [];
      this.startedAt = Date.now();
      this.firstSide = 0;
      this.game = createGame(gameId, sides, { ...options, firstSide: 0 });
    }
  }

  get toWin() { return Math.floor(this.legs / 2) + 1; }
  get legNumber() { return this.completed.length + 1; }

  legWins() {
    const w = this.sides.map(() => 0);
    const legs = [...this.completed];
    if (this.game.finished) legs.push(this.game.s.winners);
    for (const winners of legs) if (winners.length === 1) w[winners[0]]++;
    return w;
  }

  get over() {
    if (!this.game.finished) return false;
    if (this.legs <= 1) return true;
    return this.legWins().some((n) => n >= this.toWin) || this.legNumber >= this.legs;
  }

  matchWinners() {
    const w = this.legWins();
    const top = Math.max(...w);
    return w.map((n, i) => (n === top ? i : -1)).filter((i) => i >= 0);
  }

  nextLeg() {
    this.completed.push(this.game.s.winners);
    this.legSummaries.push(this.game.summary());
    this.firstSide = (this.firstSide + 1) % this.sides.length;
    this.game = createGame(this.gameId, this.sides, { ...this.options, firstSide: this.firstSide });
  }

  // Stats across all legs including the current one.
  summary() {
    const all = [...this.legSummaries, this.game.summary()];
    const acc = new Map();
    for (const leg of all) {
      for (const m of leg) {
        const k = `${m.side}:${m.name}`;
        const a = acc.get(k) || { ...m, darts: 0, points: 0, marks: 0, hits: 0, turns: 0, highTurn: 0, awards: {} };
        a.darts += m.darts; a.points += m.points; a.marks += m.marks; a.hits += m.hits; a.turns += m.turns;
        a.highTurn = Math.max(a.highTurn, m.highTurn);
        for (const [id, n] of Object.entries(m.awards)) a.awards[id] = (a.awards[id] || 0) + n;
        acc.set(k, a);
      }
    }
    return [...acc.values()].map((a) => ({
      ...a, ppd: a.darts ? a.points / a.darts : 0, mpr: a.darts ? (a.marks / a.darts) * 3 : 0,
    }));
  }

  serialize() {
    return {
      gameId: this.gameId, tileId: this.tileId, title: this.title, sides: this.sides, options: this.options,
      saved: {
        completed: this.completed, legSummaries: this.legSummaries, startedAt: this.startedAt,
        firstSide: this.firstSide, game: this.game.serialize(),
      },
    };
  }

  static restore(data) {
    return new Match(data, data.saved);
  }
}
