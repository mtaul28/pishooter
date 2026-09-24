// Base class for all games.
//
// All mutable game state lives in `this.s` (plain JSON) so that undo, crash-resume
// and serialisation are trivial: every action pushes a JSON snapshot first.
//
// Turn flow:
//   throwDart(hit)  -> up to 3 darts per turn, then the turn locks ("remove darts")
//   nextTurn()      -> player change; unthrown darts count as misses
//   undo()          -> reverts the last dart or player change
//
// Subclasses override the hooks: setup, beginTurn, transformHit, onDart,
// onTurnEnd, onRoundEnd, compare, turnAwards, plus the display helpers.

import { makeHit } from './segments.js';
import { AWARD_INFO } from './awards.js';

const MAX_UNDO = 250;

export class Game {
  constructor(def, sides, options = {}, saved = null) {
    this.def = def;
    this.options = { ...options };
    if (saved) {
      this.s = saved.s;
      this.undoStack = saved.undo || [];
      return;
    }
    this.undoStack = [];
    const first = Math.min(Math.max(0, options.firstSide || 0), sides.length - 1);
    this.s = {
      sides: sides.map((sd) => ({
        name: sd.name,
        members: sd.members.map((m) => ({ id: m.id || null, name: m.name })),
        memberIdx: 0,
        out: false,
      })),
      cur: first,
      first,
      round: 1,
      darts: [],
      locked: false,
      bust: false,
      finished: false,
      winners: [],
      placing: [],
      outOrder: [],
      stats: {},
    };
    this.s.sides.forEach((sd, i) =>
      sd.members.forEach((_, j) => {
        this.s.stats[`${i}:${j}`] = { darts: 0, points: 0, marks: 0, hits: 0, turns: 0, highTurn: 0, awards: {} };
      }),
    );
    this.setup();
    this.beginTurn();
  }

  // ---- hooks -------------------------------------------------------------
  setup() {}
  beginTurn() {}
  transformHit(h) { return h; }
  onDart() { return []; }
  onTurnEnd() { return []; }
  onRoundEnd() { return []; }
  turnAwards() { return []; }
  compare() { return 0; } // <0 when side a ranks above side b
  get padMisses() { return true; }
  get maxRounds() { return 0; }

  // Display helpers used by the UI.
  get layout() { return 'standard'; }
  sideScore() { return ''; }
  sideSub() { return ''; }
  center() { return { big: this.sideScore(this.s.cur), label: '', hint: '' }; }
  highlights() { return []; }
  roundLabel() {
    return this.maxRounds ? `Round ${this.s.round} / ${this.maxRounds}` : `Round ${this.s.round}`;
  }
  turnTotalLabel() {
    const pts = this.s.darts.reduce((a, h) => a + (h.dead ? 0 : h.score), 0);
    return this.s.bust ? 'BUST' : String(pts);
  }
  // Small caption under a dart in the turn slots.
  dartSub(h) { return h.dead || h.ring === 'MISS' ? '' : String(h.score); }

  // ---- accessors ---------------------------------------------------------
  get side() { return this.s.sides[this.s.cur]; }
  get member() { return this.side.members[this.side.memberIdx]; }
  get memberKey() { return `${this.s.cur}:${this.side.memberIdx}`; }
  get stat() { return this.s.stats[this.memberKey]; }
  get dartsLeft() { return 3 - this.s.darts.length; }
  get finished() { return this.s.finished; }
  get canUndo() { return this.undoStack.length > 0; }
  others(i = this.s.cur) { return this.s.sides.filter((_, k) => k !== i); }
  alive() { return this.s.sides.map((_, i) => i).filter((i) => !this.s.sides[i].out); }

  // ---- actions -----------------------------------------------------------
  throwDart(hit) {
    if (this.s.finished) return [{ type: 'ignored' }];
    if (this.s.locked) return [{ type: 'locked' }];
    this.snapshot();
    return this._apply(hit, false);
  }

  _apply(hit, padding) {
    const s = this.s;
    const h = { ...this.transformHit({ ...hit }) };
    s.darts.push(h);
    const st = this.stat;
    st.darts++;
    const events = [{ type: 'hit', hit: h }];
    events.push(...(this.onDart(h) || []));
    if (!s.finished && !s.locked && s.darts.length >= 3) s.locked = true;
    if (!padding && !s.bust && (s.finished || s.darts.length >= 3)) {
      for (const id of this.turnAwards() || []) {
        st.awards[id] = (st.awards[id] || 0) + 1;
        events.push({ type: 'award', id, ...AWARD_INFO[id] });
      }
    }
    if (s.finished) events.push({ type: 'win', winners: s.winners });
    else if (s.locked && !padding) events.push({ type: 'turn-end', bust: s.bust });
    return events;
  }

  nextTurn() {
    const s = this.s;
    if (s.finished) return [];
    this.snapshot();
    const events = [];
    if (this.padMisses) {
      while (!s.locked && !s.finished && s.darts.length < 3) this._apply(makeHit(0, 'MISS'), true);
    }
    this.stat.turns++;
    if (!s.finished) events.push(...(this.onTurnEnd() || []));
    if (!s.finished) this._advance(events);
    if (s.finished) events.push({ type: 'win', winners: s.winners });
    else events.push({ type: 'next', side: s.cur });
    return events;
  }

  _advance(events) {
    const s = this.s;
    const n = s.sides.length;
    const sd = this.side;
    sd.memberIdx = (sd.memberIdx + 1) % sd.members.length;
    if (this.alive().length === 0) { this.finish(); return; }
    let next = s.cur;
    let wrapped = false;
    for (let k = 0; k < n * 2; k++) {
      next = (next + 1) % n;
      if (next === s.first) wrapped = true;
      if (!s.sides[next].out) break;
    }
    if (wrapped) {
      events.push(...(this.onRoundEnd() || []));
      if (s.finished) return;
      s.round++;
      // onRoundEnd may knock sides out (e.g. extra innings); skip them.
      while (s.sides[next].out) next = (next + 1) % n;
    }
    s.cur = next;
    s.darts = [];
    s.locked = false;
    s.bust = false;
    this.beginTurn();
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.s = JSON.parse(this.undoStack.pop());
    return true;
  }

  snapshot() {
    this.undoStack.push(JSON.stringify(this.s));
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  // Ends the game. `winner` forces a side to first place (e.g. x01 checkout);
  // everyone else is ranked with compare().
  finish(winner = null) {
    const s = this.s;
    const order = s.sides.map((_, i) => i);
    order.sort((a, b) => {
      if (a === winner) return -1;
      if (b === winner) return 1;
      return this.compare(a, b) || a - b;
    });
    s.placing = [];
    let place = 1;
    order.forEach((side, k) => {
      if (k > 0) {
        const prev = order[k - 1];
        const tied = prev !== winner && this.compare(prev, side) === 0;
        if (!tied) place = k + 1;
      }
      s.placing.push({ side, place });
    });
    s.winners = s.placing.filter((p) => p.place === 1).map((p) => p.side);
    s.finished = true;
    s.locked = true;
  }

  // Standard ordering helper for "out" games: alive first, then later elimination ranks higher.
  compareOut(a, b) {
    const A = this.s.sides[a], B = this.s.sides[b];
    if (A.out !== B.out) return A.out ? 1 : -1;
    if (A.out && B.out) return this.s.outOrder.indexOf(b) - this.s.outOrder.indexOf(a);
    return 0;
  }

  eliminate(i, events) {
    const sd = this.s.sides[i];
    if (sd.out) return;
    sd.out = true;
    this.s.outOrder.push(i);
    events.push({ type: 'eliminated', side: i, name: sd.name });
  }

  // Per-member results used by the results screen and history.
  summary() {
    return this.s.sides.flatMap((sd, i) =>
      sd.members.map((m, j) => {
        const st = this.s.stats[`${i}:${j}`];
        return {
          side: i, sideName: sd.name, id: m.id, name: m.name, ...st,
          ppd: st.darts ? st.points / st.darts : 0,
          mpr: st.darts ? (st.marks / st.darts) * 3 : 0,
        };
      }),
    );
  }

  serialize() {
    return { s: this.s, undo: this.undoStack };
  }
}
