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

/** Burials that may not enter an average, by a pattern for "site label", with the reason and its source. */
export function parseExclusions(text) {
  return text.trim().split(/\r?\n/).slice(1).map(line => {
    const [pattern, reason, source] = line.split('\t');
    if (!reason || !/^10\.\d{4}/.test(source ?? '')) throw new Error(`exclusion "${pattern}" lacks a reason or source`);
    return { re: new RegExp(pattern, 'i'), reason, source };
  });
}

export const readExclusions = () => parseExclusions(readFileSync(new URL('./m89-average-exclusions.tsv', import.meta.url), 'utf8'));

export const readReviews = () => parseReviews(readFileSync(new URL('./m89-average-reviews.tsv', import.meta.url), 'utf8'));
