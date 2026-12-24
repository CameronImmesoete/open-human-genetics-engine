/**
 * Decisions about averages that the automatic rules held back. Each names the study it was checked
 * against. "map" may color a surface, "pins" stays visible as a marked point only, "out" has no support.
 * A "map" decision can also correct the place, year, and study, and the usual cover test then applies.
 */

import { readFileSync } from 'node:fs';

const DECISIONS = new Set(['map', 'pins', 'out']);
const NUMBERS = ['lat', 'lon', 'year', 'people', 'unrelated', 'trueLat', 'trueLon', 'trueYear', 'minYear', 'maxYear'];

export function parseReviews(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/).map(l => l.split('\t'));
  return lines.map((cells, i) => {
    const row = Object.fromEntries(head.map((name, k) => [name, cells[k] ?? '']));
    for (const name of NUMBERS) row[name] = row[name] === '' ? null : Number(row[name]);
    row.members = row.members ? row.members.split(' ') : [];
    if (!DECISIONS.has(row.decision) || !row.reason || !row.source) throw new Error(`review line ${i + 2} lacks a decision, reason, or source`);
    if (row.decision === 'map' && !(row.unrelated >= 3)) throw new Error(`review line ${i + 2} needs three unrelated people`);
    if (row.kind === 'new' && row.members.length < 3) throw new Error(`review line ${i + 2} must name its people`);
    return row;
  });
}

export const readReviews = () => parseReviews(readFileSync(new URL('./m89-average-reviews.tsv', import.meta.url), 'utf8'));
