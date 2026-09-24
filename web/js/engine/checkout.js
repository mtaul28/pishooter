// Checkout suggestions for 01 games, computed by search rather than a fixed chart
// so it works for any out rule and number of darts left.
import { makeHit } from './segments.js';

const DOUBLE_PREF = [20, 16, 8, 18, 12, 10, 14, 4, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];

function setupDarts(fatBull) {
  const L = [];
  for (let n = 20; n >= 1; n--) L.push(makeHit(n, 'T'), makeHit(n, 'S'), makeHit(n, 'D'));
  if (!fatBull) L.push(makeHit(25, 'SB'));
  L.push(makeHit(25, 'DB'));
  return L;
}

function setupCost(h) {
  const r = 20 - h.number;
  switch (h.ring) {
    case 'T': return 3 + r * 0.05;
    case 'S': return 1 + r * 0.01;
    case 'D': return 4 + r * 0.02;
    case 'SB': return 3.5;
    default: return 4.2; // DB used as a setup dart
  }
}

// Cost of finishing on this dart, or Infinity when not allowed.
function finishCost(h, out) {
  if (out === 'open') {
    if (h.ring === 'S') return 0.2 + (20 - h.number) * 0.01;
    if (h.ring === 'D') return 0.6 + DOUBLE_PREF.indexOf(h.number) * 0.05;
    if (h.ring === 'T') return 1.5 + (20 - h.number) * 0.02;
    return 1.2;
  }
  if (h.ring === 'D') return DOUBLE_PREF.indexOf(h.number) * 0.05;
  if (h.ring === 'DB') return 1.0;
  if (out === 'master' && h.ring === 'T') return 1.5 + (20 - h.number) * 0.02;
  return Infinity;
}

const cache = new Map();

export function checkout(score, darts = 3, out = 'double', fatBull = false) {
  if (score <= 0 || darts <= 0) return null;
  const maxOut = out === 'open' || out === 'master' ? 180 : 170;
  if (score > maxOut) return null;
  const key = `${score}|${darts}|${out}|${fatBull}`;
  if (cache.has(key)) return cache.get(key);

  const setups = setupDarts(fatBull);
  const finals = setups.filter((h) => finishCost(h, out) < Infinity);
  let best = null;
  let bestCost = Infinity;
  const consider = (path, cost) => {
    if (cost < bestCost) { bestCost = cost; best = path; }
  };

  for (const f of finals) if (f.score === score) consider([f], finishCost(f, out));
  if (!best && darts >= 2) {
    for (const a of setups) {
      const rest = score - a.score;
      if (rest <= 0) continue;
      for (const f of finals) if (f.score === rest) consider([a, f], 10 + setupCost(a) + finishCost(f, out));
    }
  }
  if (!best && darts >= 3) {
    for (let i = 0; i < setups.length; i++) {
      const a = setups[i];
      if (a.score >= score) continue;
      for (let j = i; j < setups.length; j++) {
        const b = setups[j];
        const rest = score - a.score - b.score;
        if (rest <= 0) continue;
        for (const f of finals) {
          if (f.score === rest) consider([a, b, f], 20 + setupCost(a) + setupCost(b) + finishCost(f, out));
        }
      }
    }
  }
  const result = best ? best.map((h) => h.code) : null;
  cache.set(key, result);
  return result;
}
