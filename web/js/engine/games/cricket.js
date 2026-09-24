// Cricket: standard, cut-throat and no-score; standard, tactics (10-20) or wild-card numbers.
import { Game } from '../game.js';
import { markAwards } from '../awards.js';

const SETS = {
  standard: [20, 19, 18, 17, 16, 15, 25],
  tactics: [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 25],
};

export class Cricket extends Game {
  setup() {
    let targets;
    if (this.options.numbers === 'wild') {
      const pool = Array.from({ length: 20 }, (_, i) => i + 1);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      targets = [...pool.slice(0, 6).sort((a, b) => b - a), 25];
    } else {
      targets = SETS[this.options.numbers] || SETS.standard;
    }
    this.s.targets = targets;
    for (const sd of this.s.sides) {
      sd.marks = Object.fromEntries(targets.map((n) => [n, 0]));
      sd.points = 0;
    }
  }

  get mode() { return this.options.mode || 'standard'; }
  get maxRounds() { return Number(this.options.rounds) || 0; }
  get layout() { return 'cricket'; }

  beginTurn() { this.s.turnMarks = 0; }

  isDead(n) { return this.s.sides.every((sd) => sd.marks[n] >= 3); }

  onDart(h) {
    const s = this.s;
    const n = h.number;
    const ev = [];
    if (!s.targets.includes(n)) { h.dead = true; return ev; }
    if (this.isDead(n)) { h.dead = true; return ev; }
    const sd = this.side;
    const before = sd.marks[n];
    const closing = Math.min(h.mult, Math.max(0, 3 - before));
    const extra = h.mult - closing;
    sd.marks[n] = before + closing;
    let effective = closing;
    if (extra > 0 && this.mode !== 'noscore') {
      const val = n === 25 ? 25 : n;
      const open = s.sides.filter((x, i) => i !== s.cur && x.marks[n] < 3);
      if (open.length) {
        effective += extra;
        if (this.mode === 'cutthroat') open.forEach((x) => { x.points += extra * val; });
        else sd.points += extra * val;
        ev.push({ type: 'score', points: extra * val });
      }
    }
    h.marks = effective;
    this.stat.marks += effective;
    s.turnMarks += effective;
    if (before < 3 && sd.marks[n] >= 3) ev.push({ type: 'close', number: n });
    this.checkWin();
    return ev;
  }

  closedAll(sd) { return this.s.targets.every((n) => sd.marks[n] >= 3); }

  // In cut-throat another side can win on your turn (you push points onto everyone else),
  // so check every side, current thrower first.
  checkWin() {
    const s = this.s;
    const order = [s.cur, ...s.sides.map((_, i) => i).filter((i) => i !== s.cur)];
    for (const i of order) {
      const sd = s.sides[i];
      if (!this.closedAll(sd)) continue;
      const others = this.others(i);
      const ok =
        this.mode === 'noscore' ||
        (this.mode === 'cutthroat'
          ? others.every((x) => sd.points <= x.points)
          : others.every((x) => sd.points >= x.points));
      if (ok) { this.finish(i); return; }
    }
  }

  turnAwards() { return markAwards(this.s.darts, this.s.turnMarks, this.s.targets); }

  onRoundEnd() {
    if (this.maxRounds && this.s.round >= this.maxRounds) this.finish();
  }

  totalMarks(i) {
    const sd = this.s.sides[i];
    return this.s.targets.reduce((a, n) => a + sd.marks[n], 0);
  }

  compare(a, b) {
    const A = this.s.sides[a], B = this.s.sides[b];
    const dm = this.totalMarks(b) - this.totalMarks(a);
    if (this.mode === 'noscore') return dm;
    if (this.mode === 'cutthroat') return A.points - B.points || dm;
    return B.points - A.points || dm;
  }

  // ---- display -----------------------------------------------------------
  sideScore(i) { return this.mode === 'noscore' ? `${this.totalMarks(i)}` : String(this.s.sides[i].points); }

  mpr(i) {
    const sd = this.s.sides[i];
    let marks = 0, darts = 0;
    sd.members.forEach((_, j) => { const st = this.s.stats[`${i}:${j}`]; marks += st.marks; darts += st.darts; });
    return darts ? ((marks / darts) * 3).toFixed(2) : '0.00';
  }

  sideSub(i) { return `MPR ${this.mpr(i)}`; }

  dartSub(h) { return h.marks ? `${h.marks} mark${h.marks > 1 ? 's' : ''}` : ''; }

  turnTotalLabel() { return `${this.s.turnMarks} mark${this.s.turnMarks === 1 ? '' : 's'}`; }

  highlights() {
    if (this.s.locked) return [];
    return this.s.targets.filter((n) => !this.isDead(n)).map((n) => (n === 25 ? 'BULL' : 'N' + n));
  }

  describe() {
    const m = { standard: 'Standard', cutthroat: 'Cut-Throat', noscore: 'No-Score' }[this.mode];
    const n = { standard: '', tactics: ' · Tactics 10-20', wild: ' · Wild Card' }[this.options.numbers || 'standard'];
    return m + n;
  }
}
