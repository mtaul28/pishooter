// 301 / 501 / 701 / 901 / 1001 with double/master in & out, fat or split bull, round limit.
import { Game } from '../game.js';
import { isDouble, isTriple, makeHit, parseHit, shortLabel } from '../segments.js';
import { checkout } from '../checkout.js';
import { pointAwards } from '../awards.js';

const RULE_NAMES = { open: 'Open', double: 'Double', master: 'Master' };

export class X01 extends Game {
  setup() {
    for (const sd of this.s.sides) {
      sd.score = Number(this.options.start) || 501;
      sd.opened = this.options.in === 'open' || !this.options.in;
    }
  }

  get maxRounds() { return Number(this.options.rounds) || 0; }
  get fatBull() { return this.options.bull === 'fat'; }
  get outRule() { return this.options.out || 'double'; }

  transformHit(h) {
    return this.fatBull && h.ring === 'SB' ? { ...makeHit(25, 'DB'), orig: 'SB' } : h;
  }

  beginTurn() {
    const sd = this.side;
    sd.turnStart = sd.score;
    sd.turnOpened = sd.opened;
    this.s.turnPoints = 0;
  }

  onDart(h) {
    const sd = this.side;
    const ev = [];
    if (!sd.opened) {
      const ok = this.options.in === 'double' ? isDouble(h) : isDouble(h) || isTriple(h);
      if (!ok) { h.dead = true; return ev; }
      sd.opened = true;
      ev.push({ type: 'opened' });
    }
    const out = this.outRule;
    const rem = sd.score - h.score;
    const finishOk = out === 'open' || isDouble(h) || (out === 'master' && isTriple(h));
    if (rem < 0 || (rem === 1 && out !== 'open') || (rem === 0 && !finishOk)) {
      sd.score = sd.turnStart;
      sd.opened = sd.turnOpened;
      this.stat.points -= this.s.turnPoints;
      this.s.turnPoints = 0;
      this.s.bust = true;
      this.s.locked = true;
      ev.push({ type: 'bust' });
      return ev;
    }
    sd.score = rem;
    this.s.turnPoints += h.score;
    this.stat.points += h.score;
    if (rem === 0) {
      ev.push({ type: 'checkout', score: sd.turnStart });
      this.finish(this.s.cur);
    }
    return ev;
  }

  turnAwards() {
    const st = this.stat;
    st.highTurn = Math.max(st.highTurn, this.s.turnPoints);
    const a = pointAwards(this.s.darts, this.s.turnPoints);
    if (this.s.finished && this.s.turnPoints >= 100) a.push('bigFinish');
    return a;
  }

  onRoundEnd() {
    if (this.maxRounds && this.s.round >= this.maxRounds) this.finish();
  }

  compare(a, b) { return this.s.sides[a].score - this.s.sides[b].score; }

  // ---- display -----------------------------------------------------------
  sideScore(i) { return String(this.s.sides[i].score); }

  sideSub(i) {
    const sd = this.s.sides[i];
    if (!sd.opened) return this.options.in === 'double' ? 'Double in' : 'Master in';
    const darts = sd.members.reduce((a, _, j) => a + this.s.stats[`${i}:${j}`].darts, 0);
    const pts = sd.members.reduce((a, _, j) => a + this.s.stats[`${i}:${j}`].points, 0);
    return darts ? `Avg ${((pts / darts) * 3).toFixed(1)}` : '';
  }

  suggestion() {
    const sd = this.side;
    if (!sd.opened || this.s.locked) return null;
    return checkout(sd.score, this.dartsLeft, this.outRule, this.fatBull);
  }

  center() {
    const sd = this.side;
    let hint = '';
    if (!sd.opened) hint = this.options.in === 'double' ? 'Hit a double to start' : 'Hit a double or triple to start';
    else {
      const co = this.suggestion();
      if (co) hint = co.map((c) => shortLabel(parseHit(c))).join('  ·  ');
    }
    return { big: String(sd.score), label: 'Remaining', hint };
  }

  highlights() {
    const sd = this.side;
    if (this.s.locked) return [];
    if (!sd.opened) return this.options.in === 'double' ? ['D*', 'DB'] : ['D*', 'T*', 'DB'];
    const co = this.suggestion();
    return co ? [co[0]] : [];
  }

  describe() {
    const o = this.options;
    const parts = [];
    if (o.in && o.in !== 'open') parts.push(`${RULE_NAMES[o.in]} in`);
    parts.push(`${RULE_NAMES[this.outRule]} out`);
    if (this.fatBull) parts.push('Fat bull');
    return parts.join(' · ');
  }
}
