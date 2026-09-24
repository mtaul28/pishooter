// SVG dartboard. Segment paths carry data-code so clicks map straight to hits.
//
// Highlight specs: exact codes ('T20', 'SB'), 'N20' (every ring of 20),
// 'D*' / 'T*' (every double / triple), 'BULL' (both bulls).
import { BOARD_ORDER } from '../engine/segments.js';

// Regulation radii in mm, scaled into a 200-unit viewBox radius.
const R = { db: 6.35, sb: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170, num: 186 };

const pt = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
};

function sector(r0, r1, a0, a1) {
  const [x0, y0] = pt(r1, a0), [x1, y1] = pt(r1, a1), [x2, y2] = pt(r0, a1), [x3, y3] = pt(r0, a0);
  const f = (n) => n.toFixed(2);
  return `M${f(x0)},${f(y0)} A${r1},${r1} 0 0 1 ${f(x1)},${f(y1)} L${f(x2)},${f(y2)} A${r0},${r0} 0 0 0 ${f(x3)},${f(y3)} Z`;
}

// Centre point of a segment, for drawing dart markers.
export function segmentCenter(code) {
  if (code === 'SB') return pt((R.db + R.sb) / 2, 45);
  if (code === 'DB') return [0, 0];
  const m = /^(SO|SI|S|D|T)(\d+)$/.exec(code);
  if (!m) return null;
  const i = BOARD_ORDER.indexOf(Number(m[2]));
  const mid = { D: (R.dIn + R.dOut) / 2, T: (R.tIn + R.tOut) / 2, SO: (R.tOut + R.dIn) / 2, SI: (R.sb + R.tIn) / 2, S: (R.tOut + R.dIn) / 2 }[m[1]];
  return pt(mid, i * 18);
}

function expand(specs) {
  const set = new Set();
  for (const s of specs || []) {
    if (s === 'D*') BOARD_ORDER.forEach((n) => set.add('D' + n));
    else if (s === 'T*') BOARD_ORDER.forEach((n) => set.add('T' + n));
    else if (s === 'BULL') { set.add('SB'); set.add('DB'); }
    else if (/^N\d+$/.test(s)) ['D', 'SO', 'T', 'SI'].forEach((r) => set.add(r + s.slice(1)));
    else if (/^S\d+$/.test(s)) { set.add('SO' + s.slice(1)); set.add('SI' + s.slice(1)); }
    else set.add(s);
  }
  return set;
}

let staticCache = null;
function segments() {
  if (staticCache) return staticCache;
  const segs = [];
  BOARD_ORDER.forEach((n, i) => {
    const a0 = i * 18 - 9, a1 = i * 18 + 9;
    const dark = i % 2 === 0;
    segs.push({ code: 'D' + n, d: sector(R.dIn, R.dOut, a0, a1), cls: dark ? 'red' : 'green' });
    segs.push({ code: 'SO' + n, d: sector(R.tOut, R.dIn, a0, a1), cls: dark ? 'dark' : 'light' });
    segs.push({ code: 'T' + n, d: sector(R.tIn, R.tOut, a0, a1), cls: dark ? 'red' : 'green' });
    segs.push({ code: 'SI' + n, d: sector(R.sb, R.tIn, a0, a1), cls: dark ? 'dark' : 'light' });
  });
  const nums = BOARD_ORDER.map((n, i) => {
    const [x, y] = pt(R.num, i * 18);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="bn" data-num="${n}">${n}</text>`;
  }).join('');
  staticCache = { segs, nums };
  return staticCache;
}

/**
 * @param {object} o
 * @param {string[]} [o.highlights] highlight specs
 * @param {string[]} [o.markers] physical codes of darts to draw
 * @param {string} [o.flash] code of the most recent hit (flashes)
 * @param {boolean} [o.interactive] enable hover / click styling
 */
export function boardSVG(o = {}) {
  const { segs, nums } = segments();
  const hl = expand(o.highlights);
  const paths = segs
    .map((s) => `<path d="${s.d}" data-code="${s.code}" class="seg ${s.cls}${hl.has(s.code) ? ' hl' : ''}${o.flash === s.code ? ' flash' : ''}"/>`)
    .join('');
  const bulls =
    `<circle r="${R.sb}" data-code="SB" class="seg green${hl.has('SB') ? ' hl' : ''}${o.flash === 'SB' ? ' flash' : ''}"/>` +
    `<circle r="${R.db}" data-code="DB" class="seg red${hl.has('DB') ? ' hl' : ''}${o.flash === 'DB' ? ' flash' : ''}"/>`;
  const markers = (o.markers || [])
    .map((code, k) => {
      const c = segmentCenter(code);
      if (!c) return '';
      const [jx, jy] = [((k * 37) % 9) - 4, ((k * 53) % 9) - 4];
      return `<g class="dart" transform="translate(${(c[0] + jx).toFixed(1)},${(c[1] + jy).toFixed(1)})"><circle r="6"/><text y="2.5">${k + 1}</text></g>`;
    })
    .join('');
  return `<svg class="board${o.interactive ? ' interactive' : ''}" viewBox="-205 -205 410 410" xmlns="http://www.w3.org/2000/svg">
    <circle r="202" class="surround"/>
    <circle r="${R.dOut + 1.5}" class="wire-ring"/>
    ${paths}${bulls}${nums}${markers}
  </svg>`;
}
