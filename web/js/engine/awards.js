// Turn awards, in the spirit of league/arcade machines.
import { isBull, isMiss, physicalCode } from './segments.js';

export const AWARD_INFO = {
  ton80:        { label: 'TON 80!', tier: 3, say: 'One hundred and eighty!' },
  highTon:      { label: 'HIGH TON', tier: 2, say: 'High ton!' },
  lowTon:       { label: 'LOW TON', tier: 1, say: 'Low ton!' },
  hatTrick:     { label: 'HAT TRICK', tier: 2, say: 'Hat trick!' },
  threeInBlack: { label: '3 IN THE BLACK', tier: 3, say: 'Three in the black!' },
  threeInBed:   { label: '3 IN A BED', tier: 2, say: 'Three in a bed!' },
  whiteHorse:   { label: 'WHITE HORSE', tier: 3, say: 'White horse!' },
  m5:           { label: '5 MARKS', tier: 1, say: 'Five marks!' },
  m6:           { label: '6 MARKS', tier: 1, say: 'Six marks!' },
  m7:           { label: '7 MARKS', tier: 2, say: 'Seven marks!' },
  m8:           { label: '8 MARKS', tier: 2, say: 'Eight marks!' },
  m9:           { label: '9 MARKS', tier: 3, say: 'Nine marks!' },
  bigFinish:    { label: 'TON OUT!', tier: 3, say: 'Ton out!' },
  shanghai:     { label: 'SHANGHAI!', tier: 3, say: 'Shanghai!' },
};

function bullAwards(darts) {
  if (darts.length !== 3 || !darts.every(isBull)) return [];
  return darts.every((h) => physicalCode(h) === 'DB') ? ['threeInBlack'] : ['hatTrick'];
}

function sameBed(darts) {
  return darts.length === 3 && !isMiss(darts[0]) && darts.every((h) => physicalCode(h) === physicalCode(darts[0]));
}

// Point-scoring games (01, count-up).
export function pointAwards(darts, points) {
  const a = [];
  if (darts.length === 3) {
    if (points === 180) a.push('ton80');
    else if (points >= 151) a.push('highTon');
    else if (points >= 100) a.push('lowTon');
  }
  const bulls = bullAwards(darts);
  a.push(...bulls);
  if (!bulls.length && points !== 180 && sameBed(darts)) a.push('threeInBed');
  return a;
}

// Mark-based games (cricket). `marks` = marks scored on live targets this turn.
export function markAwards(darts, marks, targets) {
  const a = [];
  const triples = darts.filter((h) => h.ring === 'T' && targets.includes(h.number) && !h.dead);
  const distinct = new Set(triples.map((h) => h.number));
  if (triples.length === 3 && distinct.size === 3) a.push('whiteHorse');
  else if (triples.length === 3 && distinct.size === 1) a.push('threeInBed');
  else if (marks >= 5) a.push('m' + Math.min(marks, 9));
  if (targets.includes(25)) a.push(...bullAwards(darts));
  return a;
}
