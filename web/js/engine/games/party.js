// Count-Up, Shanghai, Round the Clock, Killer, Baseball, Halve-It, Gotcha, Golf, Bob's 27.
import { Game } from '../game.js';
import { isBull, isDouble, isSingle, isTriple, makeHit } from '../segments.js';
import { pointAwards } from '../awards.js';

const sum = (arr) => arr.reduce((a, b) => a + b, 0);

function sidePoints(game, i) {
  const sd = game.s.sides[i];
  let pts = 0, darts = 0;
  sd.members.forEach((_, j) => { const st = game.s.stats[`${i}:${j}`]; pts += st.points; darts += st.darts; });
  return { pts, darts };
}

// ---------------------------------------------------------------------------
export class CountUp extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.score = 0; }); }
  get maxRounds() { return Number(this.options.rounds) || 8; }
  transformHit(h) {
    return this.options.bull === 'fat' && h.ring === 'SB' ? { ...makeHit(25, 'DB'), orig: 'SB' } : h;
  }
  beginTurn() { this.s.turnPoints = 0; }
  onDart(h) {
    this.side.score += h.score;
    this.stat.points += h.score;
    this.s.turnPoints += h.score;
  }
  turnAwards() {
    this.stat.highTurn = Math.max(this.stat.highTurn, this.s.turnPoints);
    return pointAwards(this.s.darts, this.s.turnPoints);
  }
  onRoundEnd() { if (this.s.round >= this.maxRounds) this.finish(); }
  compare(a, b) { return this.s.sides[b].score - this.s.sides[a].score; }
  sideScore(i) { return String(this.s.sides[i].score); }
  sideSub(i) {
    const { pts, darts } = sidePoints(this, i);
    return darts ? `PPD ${(pts / darts).toFixed(2)}` : '';
  }
  center() { return { big: String(this.side.score), label: 'Score', hint: '' }; }
}

// ---------------------------------------------------------------------------
export class Shanghai extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.score = 0; }); }
  get maxRounds() { return Number(this.options.rounds) || 7; }
  get target() { return Math.min(this.s.round, 20); }
  isShanghai() {
    const d = this.s.darts.filter((h) => h.number === this.target);
    return d.some(isSingle) && d.some((h) => h.ring === 'D') && d.some(isTriple);
  }
  onDart(h) {
    if (h.number !== this.target) { h.dead = true; return; }
    this.side.score += h.score;
    this.stat.points += h.score;
    this.stat.hits++;
    if (this.options.instant !== 'off' && this.isShanghai()) this.finish(this.s.cur);
  }
  turnAwards() { return this.isShanghai() ? ['shanghai'] : []; }
  onRoundEnd() { if (this.s.round >= this.maxRounds) this.finish(); }
  compare(a, b) { return this.s.sides[b].score - this.s.sides[a].score; }
  sideScore(i) { return String(this.s.sides[i].score); }
  center() { return { big: String(this.side.score), label: `Target ${this.target}`, hint: 'Single + Double + Triple = SHANGHAI' }; }
  highlights() { return this.s.locked ? [] : ['N' + this.target]; }
}

// ---------------------------------------------------------------------------
export class RoundTheClock extends Game {
  setup() {
    const seq = Array.from({ length: 20 }, (_, i) => i + 1);
    if (this.options.bull !== 'off') seq.push(25);
    this.s.seq = seq;
    this.s.sides.forEach((sd) => { sd.pos = 0; });
  }
  get maxRounds() { return Number(this.options.rounds) || 0; }
  get ring() { return this.options.ring || 'any'; }
  targetOf(i) { const sd = this.s.sides[i]; return this.s.seq[Math.min(sd.pos, this.s.seq.length - 1)]; }
  ringOk(h) {
    switch (this.ring) {
      case 'double': return isDouble(h);
      case 'triple': return isTriple(h) || h.ring === 'DB';
      case 'single': return isSingle(h);
      default: return h.ring !== 'MISS';
    }
  }
  onDart(h) {
    const sd = this.side;
    const t = this.targetOf(this.s.cur);
    if (h.number !== t || !this.ringOk(h)) { h.dead = true; return []; }
    this.stat.hits++;
    this.stat.points++;
    let adv = this.options.skip === 'on' && this.ring === 'any' && t !== 25 ? h.mult : 1;
    const bullIdx = this.s.seq.indexOf(25);
    let next = sd.pos + adv;
    if (bullIdx >= 0 && sd.pos < bullIdx) next = Math.min(next, bullIdx);
    sd.pos = next;
    if (sd.pos >= this.s.seq.length) { this.finish(this.s.cur); }
    return [];
  }
  onRoundEnd() { if (this.maxRounds && this.s.round >= this.maxRounds) this.finish(); }
  compare(a, b) { return this.s.sides[b].pos - this.s.sides[a].pos; }
  label(n) {
    const pre = { double: 'D', triple: 'T' }[this.ring] || '';
    return n === 25 ? 'BULL' : pre + n;
  }
  sideScore(i) {
    const sd = this.s.sides[i];
    return sd.pos >= this.s.seq.length ? 'DONE' : this.label(this.targetOf(i));
  }
  sideSub(i) { return `${this.s.sides[i].pos} / ${this.s.seq.length}`; }
  center() { return { big: this.sideScore(this.s.cur), label: 'Target', hint: '' }; }
  highlights() {
    if (this.s.locked) return [];
    const t = this.targetOf(this.s.cur);
    if (t === 25) return this.ring === 'double' || this.ring === 'triple' ? ['DB'] : ['BULL'];
    return { double: ['D' + t], triple: ['T' + t], single: ['SO' + t, 'SI' + t] }[this.ring] || ['N' + t];
  }
  turnTotalLabel() { return `${this.s.darts.filter((h) => !h.dead).length} hit`; }
  dartSub(h) { return h.dead || h.ring === 'MISS' ? '' : 'HIT'; }
}

// ---------------------------------------------------------------------------
export class Killer extends Game {
  setup() {
    const pool = Array.from({ length: 20 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const lives = Number(this.options.lives) || 3;
    this.s.sides.forEach((sd, i) => { sd.number = pool[i]; sd.lives = lives; sd.killer = false; });
  }
  get ring() { return this.options.ring || 'double'; }
  hitsFor(h) {
    if (this.ring === 'double') return h.ring === 'D' ? 1 : 0;
    if (this.ring === 'triple') return h.ring === 'T' ? 1 : 0;
    return h.number >= 1 && h.number <= 20 ? h.mult : 0;
  }
  onDart(h) {
    const s = this.s;
    const ev = [];
    const j = s.sides.findIndex((x) => x.number === h.number && !x.out);
    const k = j >= 0 ? this.hitsFor(h) : 0;
    if (!k) { h.dead = true; return ev; }
    const sd = this.side;
    if (j === s.cur) {
      if (!sd.killer) {
        sd.killer = true;
        this.stat.hits++;
        ev.push({ type: 'killer', side: j, name: sd.name });
      } else if (this.options.selfHit === 'lose') {
        this.loseLives(j, k, ev);
        h.self = true;
      } else h.dead = true;
    } else if (sd.killer) {
      this.stat.hits++;
      this.stat.points += k;
      this.loseLives(j, k, ev);
    } else h.dead = true;
    return ev;
  }
  loseLives(j, k, ev) {
    const x = this.s.sides[j];
    x.lives = Math.max(0, x.lives - k);
    ev.push({ type: 'life', side: j, name: x.name, lives: x.lives });
    if (x.lives === 0) {
      this.eliminate(j, ev);
      if (j === this.s.cur) this.s.locked = true;
    }
    const alive = this.alive();
    if (alive.length <= 1) this.finish(alive[0] ?? null);
  }
  compare(a, b) {
    return this.compareOut(a, b) || this.s.sides[b].lives - this.s.sides[a].lives;
  }
  target(i) { const n = this.s.sides[i].number; return ({ double: 'D', triple: 'T' }[this.ring] || '') + n; }
  sideScore(i) {
    const sd = this.s.sides[i];
    return sd.out ? 'OUT' : '♥'.repeat(sd.lives);
  }
  sideSub(i) {
    const sd = this.s.sides[i];
    return `${this.target(i)}${sd.killer ? ' · KILLER' : ''}`;
  }
  center() {
    const sd = this.side;
    return {
      big: this.target(this.s.cur),
      label: sd.killer ? 'You are a KILLER' : 'Your number',
      hint: sd.killer ? 'Hit opponents’ numbers to take their lives' : `Hit ${this.target(this.s.cur)} to become a killer`,
    };
  }
  highlights() {
    if (this.s.locked) return [];
    const sd = this.side;
    const nums = sd.killer ? this.s.sides.filter((x, i) => i !== this.s.cur && !x.out).map((x) => x.number) : [sd.number];
    const pre = { double: 'D', triple: 'T' }[this.ring];
    return nums.map((n) => (pre ? pre + n : 'N' + n));
  }
  turnTotalLabel() { return ''; }
  dartSub(h) { return h.dead || h.ring === 'MISS' ? '' : h.self ? '−♥ self' : h.number === this.side.number ? 'KILLER' : 'KILL'; }
}

// ---------------------------------------------------------------------------
export class Baseball extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.runs = 0; sd.innings = []; }); }
  get innings() { return Number(this.options.innings) || 9; }
  get maxRounds() { return this.innings; }
  get target() { return Math.min(this.s.round, 20); }
  onDart(h) {
    if (h.number !== this.target) { h.dead = true; return; }
    const sd = this.side;
    sd.runs += h.mult;
    sd.innings[this.s.round - 1] = (sd.innings[this.s.round - 1] || 0) + h.mult;
    this.stat.points += h.mult;
    this.stat.hits++;
  }
  onRoundEnd() {
    const s = this.s;
    if (s.round < this.innings) return [];
    const alive = this.alive();
    const top = Math.max(...alive.map((i) => s.sides[i].runs));
    const leaders = alive.filter((i) => s.sides[i].runs === top);
    if (leaders.length === 1 || s.round >= 20) { this.finish(); return []; }
    const ev = [{ type: 'message', text: 'EXTRA INNINGS' }];
    alive.filter((i) => !leaders.includes(i)).forEach((i) => this.eliminate(i, ev));
    return ev;
  }
  compare(a, b) { return this.s.sides[b].runs - this.s.sides[a].runs; }
  roundLabel() {
    return this.s.round > this.innings ? `Extra inning ${this.s.round}` : `Inning ${this.s.round} / ${this.innings}`;
  }
  sideScore(i) { return String(this.s.sides[i].runs); }
  sideSub(i) { return `Runs`; }
  center() { return { big: String(this.side.runs), label: `Inning ${this.s.round} — hit ${this.target}s`, hint: 'Single 1 run · Double 2 · Triple 3' }; }
  highlights() { return this.s.locked ? [] : ['N' + this.target]; }
  turnTotalLabel() { return `${sum(this.s.darts.filter((h) => !h.dead).map((h) => h.mult))} runs`; }
  dartSub(h) { return h.dead || h.ring === 'MISS' ? '' : `${h.mult} run${h.mult > 1 ? 's' : ''}`; }
}

// ---------------------------------------------------------------------------
const HALVE_PRESETS = {
  classic: [15, 16, 'D', 17, 18, 'T', 19, 20, 'B'],
  bermuda: [12, 13, 14, 'D', 15, 16, 17, 'T', 18, 19, 20, 'SB', 'DB'],
  long: [20, 16, 'D', 17, 'T', 18, 19, 'D', 15, 'T', 14, 'B'],
};

export class HalveIt extends Game {
  setup() {
    this.s.plan = HALVE_PRESETS[this.options.preset] || HALVE_PRESETS.classic;
    this.s.sides.forEach((sd) => { sd.score = 0; });
  }
  get maxRounds() { return this.s.plan.length; }
  get target() { return this.s.plan[this.s.round - 1]; }
  matches(h, t) {
    if (t === 'D') return isDouble(h);
    if (t === 'T') return isTriple(h);
    if (t === 'B') return isBull(h);
    if (t === 'SB' || t === 'DB') return h.ring === t;
    return h.number === t;
  }
  beginTurn() { this.s.turnHits = 0; }
  onDart(h) {
    if (!this.matches(h, this.target)) { h.dead = true; return; }
    this.side.score += h.score;
    this.stat.points += h.score;
    this.stat.hits++;
    this.s.turnHits++;
  }
  onTurnEnd() {
    if (this.s.turnHits > 0) return [];
    const sd = this.side;
    sd.score = Math.floor(sd.score / 2);
    return [{ type: 'halved', name: sd.name }];
  }
  onRoundEnd() { if (this.s.round >= this.maxRounds) this.finish(); }
  compare(a, b) { return this.s.sides[b].score - this.s.sides[a].score; }
  targetLabel(t) {
    return { D: 'ANY DOUBLE', T: 'ANY TRIPLE', B: 'BULL', SB: 'OUTER BULL', DB: 'INNER BULL' }[t] || String(t);
  }
  sideScore(i) { return String(this.s.sides[i].score); }
  center() {
    const next = this.s.plan[this.s.round];
    return {
      big: String(this.side.score), label: `Target: ${this.targetLabel(this.target)}`,
      hint: `Miss the target and your score is halved${next !== undefined ? ` · Next: ${this.targetLabel(next)}` : ''}`,
    };
  }
  highlights() {
    if (this.s.locked) return [];
    const t = this.target;
    if (t === 'D') return ['D*', 'DB'];
    if (t === 'T') return ['T*'];
    if (t === 'B') return ['BULL'];
    if (t === 'SB' || t === 'DB') return [t];
    return ['N' + t];
  }
}

// ---------------------------------------------------------------------------
export class Gotcha extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.score = 0; }); }
  get goal() { return Number(this.options.target) || 301; }
  beginTurn() { this.side.turnStart = this.side.score; }
  onDart(h) {
    const s = this.s;
    const sd = this.side;
    const ns = sd.score + h.score;
    if (ns > this.goal) {
      this.stat.points -= sd.score - sd.turnStart;
      sd.score = sd.turnStart;
      s.bust = true;
      s.locked = true;
      return [{ type: 'bust' }];
    }
    sd.score = ns;
    this.stat.points += h.score;
    const ev = [];
    if (ns === this.goal) { this.finish(s.cur); return ev; }
    s.sides.forEach((x, i) => {
      if (i !== s.cur && ns > 0 && x.score === ns) {
        ev.push({ type: 'gotcha', side: i, name: x.name, from: x.score });
        x.score = 0;
      }
    });
    return ev;
  }
  compare(a, b) { return this.s.sides[b].score - this.s.sides[a].score; }
  sideScore(i) { return String(this.s.sides[i].score); }
  sideSub(i) { return `Needs ${this.goal - this.s.sides[i].score}`; }
  center() {
    return { big: String(this.side.score), label: `Race to exactly ${this.goal}`, hint: 'Match an opponent’s score to send them back to zero!' };
  }
}

// ---------------------------------------------------------------------------
export function golfStrokes(h, hole) {
  if (h.number !== hole) return 5;
  return { D: 1, T: 2, SI: 3, S: 3, SO: 4 }[h.ring] ?? 5;
}

export class Golf extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.holes = []; sd.total = 0; }); }
  get padMisses() { return false; }
  get maxRounds() { return Number(this.options.holes) || 9; }
  get hole() { return this.s.round; }
  onDart(h) {
    const st = golfStrokes(h, this.hole);
    h.strokes = st;
    if (st === 5) h.dead = true;
    return [];
  }
  onTurnEnd() {
    const sd = this.side;
    const last = this.s.darts[this.s.darts.length - 1];
    const strokes = last ? last.strokes : 5;
    sd.holes.push(strokes);
    sd.total += strokes;
    this.stat.points += strokes;
    return strokes === 1 ? [{ type: 'message', text: 'HOLE IN ONE!' }] : [];
  }
  onRoundEnd() { if (this.s.round >= this.maxRounds) this.finish(); }
  compare(a, b) { return this.s.sides[a].total - this.s.sides[b].total; }
  roundLabel() { return `Hole ${this.hole} / ${this.maxRounds}`; }
  sideScore(i) { return String(this.s.sides[i].total); }
  sideSub(i) {
    const sd = this.s.sides[i];
    const par = sd.holes.length * 3;
    const d = sd.total - par;
    return sd.holes.length ? `${d === 0 ? 'Even' : d > 0 ? '+' + d : d} vs par 3` : 'Par 3 per hole';
  }
  center() {
    const last = this.s.darts[this.s.darts.length - 1];
    return {
      big: last ? String(last.strokes) : '—',
      label: `Hole ${this.hole}`,
      hint: last && !this.s.locked
        ? 'Keep it (press NEXT) or throw again — your last dart counts'
        : 'Double 1 · Triple 2 · Inner single 3 · Outer single 4 · Miss 5',
    };
  }
  highlights() { return this.s.locked ? [] : ['N' + this.hole]; }
  turnTotalLabel() {
    const last = this.s.darts[this.s.darts.length - 1];
    return last ? `${last.strokes} stroke${last.strokes === 1 ? '' : 's'}` : '';
  }
  dartSub(h) { return `${h.strokes} str`; }
}

// ---------------------------------------------------------------------------
export class Bobs27 extends Game {
  setup() { this.s.sides.forEach((sd) => { sd.score = 27; }); }
  get maxRounds() { return 21; }
  get target() { return this.s.round <= 20 ? this.s.round : 25; }
  get value() { return this.target === 25 ? 50 : this.target * 2; }
  beginTurn() { this.s.turnHits = 0; }
  onDart(h) {
    const ok = this.target === 25 ? h.ring === 'DB' : h.ring === 'D' && h.number === this.target;
    if (!ok) { h.dead = true; return; }
    this.side.score += this.value;
    this.stat.points += this.value;
    this.stat.hits++;
    this.s.turnHits++;
  }
  onTurnEnd() {
    const ev = [];
    if (this.s.turnHits === 0) {
      this.side.score -= this.value;
      if (this.side.score <= 0 && this.options.survival !== 'off') this.eliminate(this.s.cur, ev);
    }
    if (this.alive().length === 0) this.finish();
    return ev;
  }
  onRoundEnd() { if (this.s.round >= 21) this.finish(); }
  compare(a, b) { return this.compareOut(a, b) || this.s.sides[b].score - this.s.sides[a].score; }
  sideScore(i) { return this.s.sides[i].out ? 'OUT' : String(this.s.sides[i].score); }
  sideSub(i) {
    const { darts } = sidePoints(this, i);
    const hits = this.s.sides[i].members.reduce((a, _, j) => a + this.s.stats[`${i}:${j}`].hits, 0);
    return darts ? `Doubles ${Math.round((hits / darts) * 100)}%` : '';
  }
  center() {
    const t = this.target === 25 ? 'D-BULL' : 'D' + this.target;
    return { big: String(this.side.score), label: `Target ${t}`, hint: `Each hit +${this.value} · Miss all three −${this.value}` };
  }
  highlights() { return this.s.locked ? [] : [this.target === 25 ? 'DB' : 'D' + this.target]; }
}
