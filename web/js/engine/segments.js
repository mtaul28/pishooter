// Dartboard segment model.
//
// A hit is a plain object: { code, number, ring, mult, score }
//   number: 1-20, 25 for bull, 0 for a miss
//   ring:   'SO' outer single, 'SI' inner single, 'S' single (inner/outer unknown),
//           'D' double, 'T' triple, 'SB' single (outer) bull, 'DB' double (inner) bull, 'MISS'
//   code:   compact id such as 'T20', 'SO5', 'D16', 'SB', 'DB', 'MISS'

export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

const RING_MULT = { S: 1, SI: 1, SO: 1, D: 2, T: 3, SB: 1, DB: 2, MISS: 0 };

export function makeHit(number, ring) {
  if (ring === 'MISS' || !number) return { code: 'MISS', number: 0, ring: 'MISS', mult: 0, score: 0 };
  const mult = RING_MULT[ring];
  const code = number === 25 ? ring : ring + number;
  return { code, number, ring, mult, score: number * mult };
}

export const MISS = Object.freeze(makeHit(0, 'MISS'));

export function parseHit(code) {
  if (code == null) return null;
  const c = String(code).toUpperCase().trim();
  if (c === 'MISS' || c === 'M' || c === '0') return makeHit(0, 'MISS');
  if (c === 'SB' || c === '25' || c === 'BULL' || c === 'S25') return makeHit(25, 'SB');
  if (c === 'DB' || c === '50' || c === 'D25' || c === 'DBULL') return makeHit(25, 'DB');
  const m = /^(SO|SI|S|D|T)?(\d{1,2})$/.exec(c);
  if (!m) return null;
  const n = Number(m[2]);
  if (n < 1 || n > 20) return null;
  return makeHit(n, m[1] || 'S');
}

export const isMiss = (h) => h.ring === 'MISS';
export const isDouble = (h) => h.ring === 'D' || h.ring === 'DB';
export const isTriple = (h) => h.ring === 'T';
export const isBull = (h) => h.number === 25;
export const isSingle = (h) => h.ring === 'S' || h.ring === 'SI' || h.ring === 'SO' || h.ring === 'SB';

// Code as it was physically hit (fat bull rewrites SB -> DB for scoring).
export const physicalCode = (h) => h.orig || h.code;

export function shortLabel(h) {
  if (!h) return '';
  switch (h.ring) {
    case 'MISS': return 'MISS';
    case 'SB': return 'BULL';
    case 'DB': return h.orig === 'SB' ? 'BULL' : 'D-BULL';
    case 'T': return 'T' + h.number;
    case 'D': return 'D' + h.number;
    default: return String(h.number);
  }
}

export function longLabel(h) {
  if (!h) return '';
  switch (h.ring) {
    case 'MISS': return 'Miss';
    case 'SB': return 'Bull';
    case 'DB': return h.orig === 'SB' ? 'Bull' : 'Double Bull';
    case 'T': return 'Triple ' + h.number;
    case 'D': return 'Double ' + h.number;
    default: return String(h.number);
  }
}

// Every physical segment, in calibration order (outer ring inward, clockwise from 20).
export const CALIBRATION_ORDER = [
  ...BOARD_ORDER.flatMap((n) => ['D' + n, 'SO' + n, 'T' + n, 'SI' + n]),
  'SB',
  'DB',
];

export function ringName(ring) {
  return {
    D: 'Double', SO: 'Outer single', T: 'Triple', SI: 'Inner single', S: 'Single',
    SB: 'Outer bull (25)', DB: 'Inner bull (50)', MISS: 'Miss',
  }[ring];
}

export function describeCode(code) {
  const h = parseHit(code);
  if (!h) return code;
  if (h.number === 25) return ringName(h.ring);
  return `${ringName(h.ring)} ${h.number}`;
}
