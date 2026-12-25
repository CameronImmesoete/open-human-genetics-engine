/**
 * First and second degree relatives, as recorded by the Poseidon archives and a few papers. Used to keep one family
 * from standing for a whole population in a site average.
 *
 * Rebuild with: node scripts/m89-archive-kinship.mjs --archives <dir>
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findFiles, readTable } from './build-m89-archive-ledger.mjs';
import { canonicalId, isUsableId } from './m89-archive-reconcile.mjs';

const KINSHIP_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'm89-archive-kinship.tsv');
/** The archives write "2.5d" for a pair that is second or third degree, so it counts as close. */
const CLOSEST_DISTANT_DEGREE = 3;

const idOf = name => canonicalId(String(name).trim().replace(/_(?:MNT|ss|noUDG|merged|published|all)(?=[._]|$)/gi, ''));

/** Pairs from AADR text such as "1.0d daughter-mother:AV1:AV2,2.5d:CL102:CL84". */
export function aadrPairs(text) {
  return [...String(text ?? '').matchAll(/([\d.]+)d[^:,;]*:([^:,;]+):([^:,;]+)/g)]
    .filter(m => Number(m[1]) < CLOSEST_DISTANT_DEGREE)
    .map(m => [m[2], m[3]]);
}

const CLOSE_RE = /\b[12]d\b|\b2\/3d\b|\b(?:1st|2nd|first|second)\b|sibling|brother|sister|twin|father|mother|\bson|daughter|parent/i;
const SAMPLE_RE = /[A-Za-z]{1,10}[-_]?\d[\w.]*/g;
const pairsOf = names => names.flatMap((a, i) => names.slice(i + 1).map(b => [a, b]));

/**
 * Pairs from the family notes of AADR v54, such as "Bohemia Family A (2 members) (2d: PRU002-PRU004 | 3d: ...)" or
 * "(I13752 and I5511 are siblings)". A sentence about several people counts all of them as related.
 */
export function familyNotePairs(text) {
  const notes = String(text ?? '').replace(/^.*?members?\s*\)/is, '');
  return notes.split(/[;|]/).flatMap(note => {
    const listed = /^[\s(]*([^:]*):(.*)$/s.exec(note);
    if (listed) return CLOSE_RE.test(listed[1]) ? listed[2].split(',').flatMap(item => pairsOf(item.match(SAMPLE_RE) ?? [])) : [];
    const names = note.match(SAMPLE_RE)?.filter(name => !/^(?:d|son)\d/i.test(name)) ?? [];
    if (names.length <= 4) return CLOSE_RE.test(note) ? pairsOf(names) : [];
    return note.split(/[,.]\s/).filter(part => CLOSE_RE.test(part)).flatMap(part => pairsOf(part.match(SAMPLE_RE) ?? []));
  });
}

/** Relatives that a study wrote into a group name, as in "Czech_EBA_Unetice_father.MIB010". */
export function groupNamePairs(name, groups) {
  const relation = /[._](?:[12]d(?:\.rel)?|father|mother|son|daughter|brother|sister|sib(?:ling)?s?|parent|child|uncle|aunt|nephew|niece|half[._]?(?:brother|sister|sib))(?:[._]or[._](?:[a-z]+|[123]d))*(?:[._]rel)?[._](?:of[._])?([A-Za-z]{1,8}[-_]?\d+[A-Za-z0-9]*)/gi;
  return [...String(groups ?? '').matchAll(relation)].map(m => [name, m[1]]);
}

/** Relatives whom only the text of a paper names, with its DOI. */
const PUBLISHED_PAIRS = [
  ['imd003', 'joy001', '10.1126/sciadv.ady8614'], ['dsh008', 'dsh009', '10.1038/s41467-025-67906-y'], ['dsh008', 'dsh009', '10.1038/s41467-025-67906-y'], ['mbv250', 'mbv251', '10.1126/sciadv.aeb8588'], ['mbv330', 'mbv332', '10.1126/sciadv.aeb8588'],
];

/** Pairs from the parallel lists that community packages use, such as "a;b" and "first;third". */
export function communityPairs(name, relatedTo, degrees) {
  const degree = String(degrees ?? '').split(';');
  return String(relatedTo ?? '').split(';').flatMap((other, i) => (/^\s*(?:identical|first|second)\s*$/i.test(degree[i] ?? '') ? [[name, other]] : []));
}

export function parseKinship(text) {
  const links = new Map();
  const add = (a, b) => (links.get(a) ?? links.set(a, new Set()).get(a)).add(b);
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [a, b] = line.split('\t');
    add(a, b);
    add(b, a);
  }
  return links;
}

export const readKinship = (file = KINSHIP_PATH) => parseKinship(readFileSync(file, 'utf8'));

/** A relatedness test for people whose known sample names `idsOf(person)` returns. */
export function relatedness(links, idsOf) {
  const cache = new Map();
  const ids = p => cache.get(p) ?? cache.set(p, [...idsOf(p)]).get(p);
  return (a, b) => ids(a).some(x => links.has(x) && ids(b).some(y => links.get(x).has(y)));
}

function main(dir) {
  const pairs = new Set();
  const add = ([a, b]) => {
    const [x, y] = [idOf(a), idOf(b)].sort();
    if (x !== y && isUsableId(x) && isUsableId(y)) pairs.add(`${x}\t${y}`);
  };
  // A later release that calls a pair third degree or further corrects an older note.
  const distant = new Set();
  const older = [];
  for (const file of findFiles(path.join(dir, 'aadr-archive'), '.janno')) {
    for (const r of readTable(file)) {
      aadrPairs(r.AADR_Family_Relations).forEach(add);
      for (const m of (r.AADR_Family_Relations ?? '').matchAll(/([\d.]+)d[^:,;]*:([^:,;]+):([^:,;]+)/g)) {
        if (Number(m[1]) >= CLOSEST_DISTANT_DEGREE) distant.add([idOf(m[2]), idOf(m[3])].sort().join());
      }
      older.push(...familyNotePairs(r.AADR_Kinship), ...groupNamePairs(r.Poseidon_ID, r.Group_Name));
    }
  }
  older.filter(pair => !distant.has(pair.map(idOf).sort().join())).forEach(add);
  PUBLISHED_PAIRS.forEach(add);
  for (const archive of ['community-archive', 'minotaur-archive']) {
    for (const file of findFiles(path.join(dir, archive), '.janno')) {
      for (const r of readTable(file)) {
        communityPairs(r.Poseidon_ID, r.Relation_To, r.Relation_Degree).forEach(add);
        groupNamePairs(r.Poseidon_ID, r.Group_Name).forEach(add);
      }
    }
  }
  const header = '# First and second degree relatives in the Poseidon archives and in the text of papers. Generated by scripts/m89-archive-kinship.mjs.';
  writeFileSync(KINSHIP_PATH, `${[header, ...[...pairs].sort()].join('\n')}\n`);
  console.log(`[archive-kinship] ${pairs.size} pairs`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--archives');
  if (i < 0 || !process.argv[i + 1]) throw new Error('Usage: node scripts/m89-archive-kinship.mjs --archives <dir>');
  main(path.resolve(process.argv[i + 1]));
}
