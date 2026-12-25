/**
 * Exceptions for averages that the automatic rules hold back. Each entry names the people, and cites the
 * study that shows they stand for a local population, so the average may color a surface. It can also
 * correct the year.
 */

import { readFileSync } from 'node:fs';

const NUMBERS = ['lat', 'lon', 'trueYear', 'minYear', 'maxYear'];

export function parseReviews(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/).map(l => l.split('\t'));
  return lines.map((cells, i) => {
    const row = Object.fromEntries(head.map((name, k) => [name, cells[k] ?? '']));
    for (const name of NUMBERS) row[name] = row[name] === '' ? null : Number(row[name]);
    row.members = row.members ? row.members.split(' ') : [];
    if (!row.reason || !row.source) throw new Error(`review line ${i + 2} lacks a reason or source`);
    if (row.members.length < 3) throw new Error(`review line ${i + 2} must name at least three people`);
    return row;
  });
}

export const readReviews = () => parseReviews(readFileSync(new URL('./m89-average-reviews.tsv', import.meta.url), 'utf8'));
