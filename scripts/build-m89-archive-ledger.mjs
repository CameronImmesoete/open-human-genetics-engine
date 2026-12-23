#!/usr/bin/env node
/**
 * Build `scripts/m89-archive-ledger.tsv`: one line per unique ancient individual published in the
 * Poseidon AADR, Community, and Minotaur archives. The ledger is the ceiling that corpus counts
 * are reconciled against (see `scripts/m89-archive-reconcile.mjs`).
 *
 * Usage:
 *   node scripts/build-m89-archive-ledger.mjs --archives <dir>
 *
 * <dir> holds clones named aadr-archive, community-archive, and minotaur-archive from
 * https://github.com/poseidon-framework with their .janno and .bib files checked out.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LEDGER_PATH, canonicalId, foldPlace, isUsableId } from './m89-archive-reconcile.mjs';
import { stripLibAndProcSuffixes } from './m89-dedup-helpers.mjs';

const AADR_PACKAGES = ['AADR_v66_p1_2M', 'AADR_v66_p1_HO'];
const PREPRINT_RE = /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.(?:64898|21203|48550|31219|2139|20944)\/)/i;
/** Preprints whose journal version was confirmed by title and first author in Crossref. */
const PUBLISHED_VERSION = Object.freeze({
  '10.1101/2020.03.25.004606': '10.1038/s41586-021-03336-2',
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
  '10.1101/2025.02.28.640770': '10.1038/s41586-026-11198-9',
  '10.1101/2025.11.03.686206': '10.1038/s41598-026-62891-8',
});
const AADR_PASS = new Set(['Pass', 'PROVISIONAL_PASS', 'MERGE_PASS']);
const REJECT_LABEL_RE = /neand|denis|archaic_?hum|homo_|dup(?:licate)?(?![a-z])|contam|_cont(?![A-Za-z0-9])|ignore|low_?cov|_lc(?![A-Za-z0-9])/i;
const MIN_COMMUNITY_SNPS = 20_000;

function readTable(file) {
  const lines = readFileSync(file, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
  const head = lines[0].split('\t');
  return lines.slice(1).map(line => {
    const cells = line.split('\t');
    return Object.fromEntries(head.map((h, i) => {
      const v = (cells[i] ?? '').trim();
      return [h, v === 'n/a' || v === '..' ? '' : v];
    }));
  });
}

function findFiles(dir, ext) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.name !== '.git')
    .flatMap(e => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? findFiles(p, ext) : p.endsWith(ext) ? [p] : [];
    })
    .sort();
}

export function cleanDoi(raw) {
  const doi = String(raw ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
  const published = PUBLISHED_VERSION[doi] ?? doi;
  return /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(published) && !PREPRINT_RE.test(published) ? published : '';
}

function bibDois(dir) {
  const out = new Map();
  for (const file of findFiles(dir, '.bib')) {
    for (const entry of readFileSync(file, 'utf8').split(/\n(?=\s*@)/)) {
      const key = /@\w+\s*\{\s*([^,\s]+)/.exec(entry)?.[1];
      const doi = cleanDoi(/\bdoi\s*=\s*[{"]\s*([^}"\s]+)/i.exec(entry)?.[1]);
      if (key && doi) out.set(key, doi);
    }
  }
  return out;
}

const num = v => (v === '' || v === undefined ? NaN : Number(v));

function personIds(names) {
  return [...new Set(names.flatMap(idForms))].filter(isUsableId);
}

/**
 * Add AADR skeleton codes as identifiers only when a code belongs to exactly one person. Fragments
 * such as "Grave 12", "Shamanka-2", or an excavation year name a feature, a site, or a season.
 */
function addUniqueSkeletonIds(records) {
  const owners = new Map();
  for (const r of records) {
    for (const code of r.codes) {
      const set = owners.get(code) ?? new Set();
      set.add(r.key);
      owners.set(code, set);
    }
  }
  for (const r of records) {
    const place = firstPlaceName(r.site).replace(/\d+$/, '');
    const unique = r.codes.filter(
      code =>
        isUsableId(code) && owners.get(code).size === 1 &&
        !/^(?:grave|grab|burial|tomb|kurgan|mound|skeleton|individual|ind|sk|obj|object|pit)\d/.test(code) &&
        !(place.length >= 4 && code.replace(/\d+$/, '') === place),
    );
    r.ids = [...new Set([...r.ids, ...unique])];
  }
}

function aadrRecord(r) {
  const approved = AADR_PASS.has(r.AADR_Assessment) && !REJECT_LABEL_RE.test(`${r.Group_Name} ${r.AADR_Genetic_ID}`);
  return {
    archive: 'aadr', key: `aadr:${r.AADR_Individual_ID.toLowerCase()}`, name: r.AADR_Individual_ID,
    ids: personIds([r.AADR_Individual_ID, r.AADR_Genetic_ID]),
    names: [r.AADR_Individual_ID, r.AADR_Genetic_ID].flatMap(idForms),
    lat: num(r.Latitude), lon: num(r.Longitude), pkg: 'aadr', sex: r.Genetic_Sex,
    codes: [r.AADR_Skeletal_Code, ...r.AADR_Skeletal_Code.split(/[;,|]/)].map(canonicalId).filter(c => c.length >= 2),
    date: num(r.Date_BC_AD_Median), lo: num(r.Date_BC_AD_Start), hi: num(r.Date_BC_AD_Stop),
    dois: [cleanDoi(r.AADR_Publication_DOI)].filter(Boolean),
    country: r.AADR_Political_Entity, site: r.AADR_Locality, group: r.Group_Name,
    y: r.AADR_Y_Haplogroup_Terminal_Mutation || r.AADR_Y_Haplogroup_ISOGG, mt: r.AADR_mtDNA_Haplogroup,
    approved, rejected: !approved,
  };
}

/**
 * Two Minotaur packages carry known date defects: French Iron Age dates lost their minus sign, and
 * German Middle Neolithic dates store years BP as years BCE.
 */
function repairDates({ date, lo, hi }, dois) {
  if (dois.includes('10.1016/j.isci.2022.104094') && date > 0) return { date: -date, lo: -hi, hi: -lo };
  if (dois.includes('10.1186/s13059-025-03509-6') && date <= -6000) return { date: date + 1950, lo: lo + 1950, hi: hi + 1950 };
  return { date, lo, hi };
}

function communityRecord(r, pkg, bib) {
  const start = num(r.Date_BC_AD_Start);
  const stop = num(r.Date_BC_AD_Stop);
  const dois = (r.Publication ?? '').split(';').map(k => bib.get(k.trim())).filter(Boolean);
  const median = r.Date_BC_AD_Median ? num(r.Date_BC_AD_Median) : (start + stop) / 2;
  const group = r.Group_Name.split(';')[0];
  const human = !r.Species || /homo sapiens$/i.test(r.Species);
  const flagged = REJECT_LABEL_RE.test(`${r.Group_Name} ${r.Poseidon_ID} ${pkg}`) || !human;
  return {
    archive: 'community', key: `${pkg}:${r.Poseidon_ID}`, name: r.Poseidon_ID,
    ids: personIds([r.Poseidon_ID, r.Individual_ID, ...(r.Alternative_IDs ?? '').split(';')]),
    names: [r.Poseidon_ID, r.Individual_ID].flatMap(idForms),
    lat: num(r.Latitude), lon: num(r.Longitude), codes: [canonicalId(r.Collection_ID)].filter(c => c.length >= 2), pkg,
    sex: r.Genetic_Sex,
    ...repairDates({ date: median, lo: start, hi: stop }, dois), dois,
    country: r.Country, site: r.Site || r.Location, group, y: r.Y_Haplogroup, mt: r.MT_Haplogroup,
    approved: !flagged && Number(r.Nr_SNPs) >= MIN_COMMUNITY_SNPS, rejected: flagged,
  };
}

/** Sample IDs with and without the library and processing suffixes that archives append. */
function idForms(value) {
  const raw = String(value ?? '').trim();
  const plain = raw
    .replace(/\.[A-F]0\d{3}(?:\.TF\d+(?:\.\d+)*)?(?=[._]|$)/i, '')
    .replace(/^s19_/i, '')
    .replace(/_(?:antiquity|suzdal|ss|st_a|tol_[ab]|all|d)$/i, '');
  return [raw, stripLibAndProcSuffixes(plain), stripLibAndProcSuffixes(plain.replace(/_\d(?=\.|$)/, ''))].map(canonicalId);
}

/**
 * Join archives that use different sample names for one skeleton. A grave or collection code counts
 * only when it points to exactly one person per archive within the same study, site, and sex.
 */
function linkBySkeletonCode(records, find, parent) {
  const byCode = new Map();
  records.forEach((r, i) => {
    for (const doi of r.dois) {
      for (const code of new Set(r.codes)) {
        const k = `${doi}|${code}`;
        const list = byCode.get(k);
        if (list) list.push(i);
        else byCode.set(k, [i]);
      }
    }
  });
  for (const list of byCode.values()) {
    const perArchive = new Map();
    for (const i of list) {
      const roots = perArchive.get(records[i].pkg) ?? new Map();
      roots.set(find(i), i);
      perArchive.set(records[i].pkg, roots);
    }
    if (perArchive.size < 2 || [...perArchive.values()].some(roots => roots.size !== 1)) continue;
    const [first, ...rest] = [...perArchive.values()].map(roots => [...roots.values()][0]);
    const a = records[first];
    for (const j of rest) {
      const b = records[j];
      const sexClash = /^[MF]$/.test(a.sex) && /^[MF]$/.test(b.sex) && a.sex !== b.sex;
      if (!sexClash && Math.hypot(a.lat - b.lat, a.lon - b.lon) <= 0.25) parent[find(j)] = find(first);
    }
  }
}

/** Merge records that share an identifier at a compatible place and date into unique people. */
export function mergePeople(records) {
  const parent = records.map((_, i) => i);
  const find = x => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const byKey = new Map();
  const byId = new Map();
  records.forEach((r, i) => {
    // One study never reuses a sample name, so a shared name needs no location check there.
    const studyNames = r.dois.flatMap(doi => [...new Set(r.names)].filter(n => n.length >= 2).map(n => `${doi}|${n}`));
    for (const key of [r.key, ...studyNames]) {
      if (byKey.has(key)) parent[find(i)] = find(byKey.get(key));
      else byKey.set(key, i);
    }
    for (const id of r.ids) {
      const list = byId.get(id) ?? [];
      for (const j of list) {
        const o = records[j];
        const apart = Math.hypot(r.lat - o.lat, r.lon - o.lon) > 1.5 || Math.abs(r.date - o.date) > 1500;
        if (!apart) parent[find(i)] = find(j);
      }
      list.push(i);
      byId.set(id, list);
    }
  });
  linkBySkeletonCode(records, find, parent);
  const groups = new Map();
  records.forEach((r, i) => {
    const g = find(i);
    const list = groups.get(g);
    if (list) list.push(r);
    else groups.set(g, [r]);
  });
  const people = [...groups.values()].map(list => {
    const placed = list.filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon) && Number.isFinite(r.date));
    const best = placed.find(r => r.approved && r.dois.length > 0) ?? placed.find(r => r.approved) ?? placed[0] ?? list[0];
    const pick = field => best[field] || list.map(r => r[field]).find(Boolean) || '';
    return {
      ...best,
      archives: [...new Set(list.map(r => r.pkg))],
      ids: [...new Set([...best.ids, ...list.flatMap(r => r.ids)])],
      dois: [...new Set([...best.dois, ...list.flatMap(r => r.dois)])],
      // Community packages come from the study authors, so their site name wins when both exist.
      site: list.find(r => r.archive === 'community' && r.site)?.site ?? pick('site'),
      country: pick('country'), y: pick('y'), mt: pick('mt'),
      approved: list.some(r => r.approved) && !list.some(r => r.rejected && r.archive === 'aadr'),
    };
  });
  return flagPossibleTwins(people);
}

/**
 * Two archives can still name one skeleton differently. A person known only to a community package
 * is not provably new while the same study has an unmatched AADR person at the same place and time.
 */
function flagPossibleTwins(people) {
  const aadrOnly = new Map();
  for (const p of people) {
    if (p.archives.length !== 1 || p.archives[0] !== 'aadr') continue;
    for (const doi of p.dois) {
      const list = aadrOnly.get(doi);
      if (list) list.push(p);
      else aadrOnly.set(doi, [p]);
    }
  }
  return people.map(p => {
    if (p.archives.includes('aadr')) return p;
    const twin = p.dois.some(doi => (aadrOnly.get(doi) ?? []).some(
      q => Math.hypot(p.lat - q.lat, p.lon - q.lon) <= 0.25 && Math.abs(p.date - q.date) <= 500,
    ));
    return twin ? { ...p, possibleTwin: true } : p;
  });
}

export function loadArchivePeople(archivesDir) {
  const records = [];
  for (const pkg of AADR_PACKAGES) {
    for (const r of readTable(path.join(archivesDir, 'aadr-archive', pkg, `${pkg}.janno`))) {
      if (r.Date_Type && r.Date_Type !== 'modern') records.push(aadrRecord(r));
    }
  }
  addUniqueSkeletonIds(records);
  for (const archive of ['community-archive', 'minotaur-archive']) {
    for (const file of findFiles(path.join(archivesDir, archive), '.janno')) {
      const dois = bibDois(path.dirname(file));
      const pkg = path.basename(file, '.janno');
      for (const r of readTable(file)) {
        if (r.Date_Type && r.Date_Type !== 'modern') records.push(communityRecord(r, pkg, dois));
      }
    }
  }
  return mergePeople(records);
}

export function firstPlaceName(site) {
  return foldPlace(String(site).split(/[(,;/]/)[0]);
}

function formatLedger(people, commits) {
  const f = (v, d) => (Number.isFinite(v) ? String(Number(v.toFixed(d))) : 'NaN');
  const lines = people
    .filter(p => p.ids.length > 0)
    .map(p => [
      p.ids.join(','), f(p.lat, 3), f(p.lon, 3), f(p.date, 0),
      f(Number.isFinite(p.lo) ? p.lo : p.date, 0), f(Number.isFinite(p.hi) ? p.hi : p.date, 0),
      p.dois.join(','), firstPlaceName(p.site),
    ].join('\t'))
    .sort();
  return [
    '# Unique ancient individuals in the Poseidon archives. Generated by scripts/build-m89-archive-ledger.mjs.',
    ...commits.map(([name, sha]) => `# ${name} ${sha}`),
    '# ids\tlat\tlon\tdate\tdate_min\tdate_max\tdois\tplace',
    ...lines,
  ].join('\n') + '\n';
}

function main() {
  const i = process.argv.indexOf('--archives');
  if (i < 0 || !process.argv[i + 1]) throw new Error('Usage: node scripts/build-m89-archive-ledger.mjs --archives <dir>');
  const dir = path.resolve(process.argv[i + 1]);
  const commits = ['aadr-archive', 'community-archive', 'minotaur-archive'].map(name => [
    name, execFileSync('git', ['-C', path.join(dir, name), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  ]);
  const people = loadArchivePeople(dir);
  writeFileSync(LEDGER_PATH, formatLedger(people, commits), 'utf8');
  const approved = people.filter(p => p.approved && p.dois.length > 0).length;
  console.log(`[archive-ledger] ${people.length} unique ancient individuals, ${approved} pass quality and DOI checks`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
