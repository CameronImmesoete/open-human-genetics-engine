/**
 * Archive reconciliation for the M89 ancient corpus.
 *
 * The ledger lists every unique ancient individual published in the Poseidon AADR, Community, and
 * Minotaur archives. Each person can back at most one corpus individual: pins that name a person
 * claim that person first, and unnamed rows (pools and unlabelled singletons) keep only as many
 * individuals as remain unclaimed at their site and date. Studies outside the archives are checked
 * against the corpus's own pins, by label and by coordinates. The compiler applies the result, and
 * `scripts/check-archaeogenetics.mjs` fails when running it again would still change a row.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOBAL_ACCESSION_RE, hasSampleSuffix } from './m89-dedup-helpers.mjs';
import { poolOverlapFinder } from './m89-pool-overlap.mjs';

export const LEDGER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'm89-archive-ledger.tsv');
/** Data descriptor for the whole AADR, so it never identifies which study a row came from. */
export const AADR_DESCRIPTOR_DOI = '10.1038/s41597-024-03031-7';
/** A study whose genomes the archives file under later papers, so its own DOI finds none of its people. */
const FILED_UNDER_OTHER_STUDIES = new Set(['10.1038/s41586-025-09064-1']);

/**
 * Studies no journal has published yet. Their burials cite only the AADR data descriptor, which hides
 * the preprint, so they are recognised by label and held back.
 */
export const PREPRINT_ONLY_STUDIES = Object.freeze([
  { doi: '10.64898/2026.08.03.742615', label: /_Arras_IA(?=_|$)/ },
]);

const SAME_SITE_DEG = 0.03;
const SITE_RADIUS_DEG = 0.15;
const DATE_SLACK_YEARS = 200;
const LEGACY_POOL_RE = /_sitemean(?:_[a-z0-9]+)?(?=_|$)|\(n=\d+\)|_w5(?=_|$)/i;
const DISJOINT_STRATUM_RE = /_s[1-9]\d?$/i;

export function canonicalId(value) {
  return String(value ?? '')
    .replace(/\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA)\b.*$/i, '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .replace(/^cgg2(\d{6})$/, 'cgg$1');
}

export function isUsableId(id) {
  return id.length >= 3 && /\d/.test(id) && /[a-z]/.test(id);
}

export function foldPlace(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Columns: ids, lat, lon, date, date min, date max, DOIs, locality, and "date?" when the archive's own
 * group name contradicts its date, so that date is not used as evidence.
 */
export function parseLedger(text) {
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [ids, lat, lon, date, lo, hi, dois, place, doubt] = line.split('\t');
    return {
      ids: ids.split(','), lat: Number(lat), lon: Number(lon), date: Number(date),
      lo: Number(lo), hi: Number(hi), dois: dois ? dois.split(',') : [], place: place ?? '', dateDoubt: doubt === 'date?',
    };
  });
}

export function readLedger(ledgerPath = LEDGER_PATH) {
  return parseLedger(readFileSync(ledgerPath, 'utf8'));
}

/** Remove date bins, strata, pool sizes, ancestry profiles, and outlier tags from a group label. */
function stripLabelTags(groupId) {
  return String(groupId)
    .replace(/\.(?:AG|SG|DG|TW|HO|SDG)(?=_|$)/gi, '')
    .replace(/_?\([^()]*\)/g, '')
    .replace(/_p\d{1,5}B?CE(?=_|$)/gi, '')
    // AADR extracts end in "_ad_232": the number before "_ad" belongs to the sample, as in "afm_1255_ad_23".
    .replace(/_(?:AD|BC)(?:_\d*)?(?:_[a-z]{1,4})?$/i, '')
    .replace(/_(?:\d{2,5}_?(?:BP|BCE|CE)|\d{2,5}(?:BC|AD))(?=_|$)/gi, '')
    .replace(/_(?:s|o)\d{1,2}(?=_|$)/gi, '');
}

const PERIOD_CODE_RE = /^(?:[a-z]{1,4}[1-9]?|ppn[abc]?\d?|t2|w5|1240k|2m)$/i;

/** Lowercase label endings that describe processing, not a person. */
const PROCESSING_TAIL_RE = /(?:_(?:published|all(?:_data)?|merged?|cov?|new|final|shotgun|sg|dg|ag|tw|mnt|trim|minus|plus|w?non?udg?|sorted_bam|fixedh[a-z]*|[a-f]))+$/i;
/** The same kind of tag in front of a sample name, as in "BattleAxe_minus.SG_hem005_minus". */
const PROCESSING_HEAD_RE = /^(?:(?:t2|w5|minus|plus|all|s19)_)+/;

/**
 * True when a singleton label names a person. Corpus labels keep group names capitalised and append
 * the sample name in lowercase, so a lowercase ending such as "_cor_9" or "_haras" is a sample.
 */
function carriesPersonCode(row) {
  if (hasSampleSuffix(row)) return true;
  const place = foldPlace(row.site);
  const label = stripLabelTags(row.groupId);
  if (/_[a-z][a-z0-9]*[a-z0-9]{2}$|_[a-z][a-z0-9]*(?:_[a-z0-9]+)*_\d{1,4}$/.test(label.replace(PROCESSING_TAIL_RE, ''))) return true;
  return label.split('_').some(
    part => /\d{2,}/.test(part) && !PERIOD_CODE_RE.test(part) && !place.includes(foldPlace(part)),
  );
}

function labelIds(groupId) {
  const parts = stripLabelTags(groupId).split(/[_\s]+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i < parts.length; i++) {
    for (let j = i; j < Math.min(parts.length, i + 5); j++) {
      const id = canonicalId(parts.slice(i, j + 1).join(''));
      if (isUsableId(id)) out.add(id);
    }
  }
  // AADR library S30890.Y1.E1.L1 was prepared from individual I30890.
  const library = /(?:^|_)s(\d{4,6})_(?:y\d+_)?e\d/i.exec(groupId);
  if (library) out.add(`i${library[1]}`);
  return out;
}

/**
 * Complete sample names in a singleton label, for comparing two pins directly. The corpus often holds
 * one skeleton twice under its library and individual names, and the archives may list neither.
 */
export function sampleKeys(row) {
  const out = new Set();
  for (const m of row.groupId.matchAll(/(?:^|_)[si](\d{4,6})(?=_|$)/gi)) out.add(`i${m[1]}`);
  if (out.size > 0) return out;
  const label = stripLabelTags(row.groupId).replace(PROCESSING_TAIL_RE, '');
  const sample = /(?:^|_)([a-z][a-z0-9]*(?:[_-][a-z0-9]+)*)$/.exec(label)?.[1] ?? /_([A-Za-z]{2,6}-?\d{2,6})$/.exec(label)?.[1];
  const key = canonicalId(sample?.replace(PROCESSING_HEAD_RE, ''));
  if (isUsableId(key) && key.length >= 4) out.add(key);
  return out;
}

/** True when two pins with one sample name also agree on place and date. */
function sameSkeleton(a, b, key) {
  const deg = separation(a, b);
  const years = Math.abs(a.dateMeanCe - b.dateMeanCe);
  if (deg <= 0.05) return years <= 3000;
  // AADR numbers are unique worldwide, so the same number in one country and period is one person.
  return deg <= 2 ? years <= 500 : a.country === b.country && deg <= 5 && years <= (/^i\d{4,6}$/.test(key) ? 500 : 5);
}

// Pool sizes stay out of the claim order: reconciliation changes them, and a second pass must agree.
const sortLabel = row => row.groupId.replace(/\(n=\d+\)/g, '');
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const separation = (a, b) => Math.hypot(a.lat - b.lat, Math.abs(((a.lon - b.lon + 540) % 360) - 180));

function datesOverlap(row, lo, hi, slack) {
  const rowLo = Math.min(row.cal14cMinCe, row.dateMeanCe);
  const rowHi = Math.max(row.cal14cMaxCe, row.dateMeanCe);
  return rowLo - slack <= hi && rowHi + slack >= lo;
}

/** Grave codes that the archives attach to someone else at the same site. */
const NOT_THIS_PERSON = new Set(['pn125', 'pn141']);

/** A short code can recur across labs, so it needs a closer site match than a long accession. */
function namesPerson(row, person, id) {
  const deg = separation(row, person);
  const years = person.dateDoubt ? 0 : Math.abs(row.dateMeanCe - person.date);
  if (deg <= 1) return years <= (id.length >= 4 ? 3000 : 500);
  return id.length >= 5 && deg <= 12 && years <= 1500;
}

/**
 * Named pins whose place or date contradicts the published record of the person they name. A date
 * counts only when it falls well outside the published range.
 */
export function pinsAgainstRecord(personByPin) {
  const out = [];
  for (const [pin, person] of personByPin) {
    const lo = Math.min(person.lo, person.hi, person.date);
    const hi = Math.max(person.lo, person.hi, person.date);
    const place = separation(pin, person) > 1;
    const date = !person.dateDoubt && Math.abs(pin.dateMeanCe - person.date) > 500 &&
      (pin.dateMeanCe < lo - 200 || pin.dateMeanCe > hi + 200);
    if (place || date) out.push({ pin, person, place, date });
  }
  return out;
}

/** True when a row's only source is a preprint. A person the archives cite to a journal is published. */
function isPreprintOnly(row, person) {
  return row.primaryDoi === AADR_DESCRIPTOR_DOI && PREPRINT_ONLY_STUDIES.some(s => s.label.test(row.groupId)) &&
    !person?.dois.some(d => d !== AADR_DESCRIPTOR_DOI);
}

function gridIndex(items, size) {
  const map = new Map();
  for (const it of items) {
    const k = `${Math.floor(it.lat / size)},${Math.floor(it.lon / size)}`;
    const list = map.get(k);
    if (list) list.push(it);
    else map.set(k, [it]);
  }
  return (p, radius) => {
    const out = [];
    const r = Math.ceil(radius / size);
    const a = Math.floor(p.lat / size);
    const b = Math.floor(p.lon / size);
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        for (const it of map.get(`${a + i},${b + j}`) ?? []) if (separation(it, p) <= radius) out.push(it);
      }
    }
    return out;
  };
}

/**
 * Reconcile ancient rows with the ledger until nothing changes. Returns the kept rows, every change
 * with its reason, and the archive individuals that no corpus row represents.
 */
export function reconcileUntilStable(rows, ledger, maxPasses = 12) {
  let current = rows;
  const changes = [];
  for (let pass = 0; pass < maxPasses; pass++) {
    const step = reconcileWithLedger(current, ledger);
    if (step.changes.length === 0) return { ...step, changes };
    changes.push(...step.changes);
    current = step.rows;
  }
  throw new Error(`Archive reconciliation did not settle within ${maxPasses} passes`);
}

/** Run one reconciliation pass. A reconciled corpus yields zero changes. */
export function reconcileWithLedger(rows, ledger) {
  const byId = new Map();
  const byDoi = new Map();
  for (const person of ledger) {
    for (const id of person.ids) {
      const list = byId.get(id);
      if (list) list.push(person);
      else byId.set(id, [person]);
    }
    for (const doi of person.dois) {
      const list = byDoi.get(doi);
      if (list) list.push(person);
      else byDoi.set(doi, [person]);
    }
  }
  const nearPeople = gridIndex(ledger.filter(p => Number.isFinite(p.lat)), 0.25);
  const claimedBy = new Map();
  const personByPin = new Map();
  const changes = [];
  const result = new Map(rows.map(r => [r, r]));
  const drop = (row, reason, keptBy = null, pins = []) => {
    result.set(row, null);
    changes.push({ row, from: row.n, to: 0, reason, keptBy, pins });
  };

  // Pass 1: named pins. The preferred pin per person keeps the claim.
  const ancient = rows.filter(r => r.epoch !== 'modern');
  const preference = r => [
    r.coords ? 1 : 0, r.primaryDoi === AADR_DESCRIPTOR_DOI ? 0 : 1, r.cal14cMaxCe > r.cal14cMinCe ? 1 : 0,
  ];
  const pins = rows.filter(r => r.n === 1).sort((a, b) => {
    const pa = preference(a);
    const pb = preference(b);
    for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return compareText(a.groupId, b.groupId) || a.dateMeanCe - b.dateMeanCe;
  });
  const named = new Set();
  const unmatchedNames = new Set();
  const bySample = new Map();
  const twinOf = (pin, keys, match) => {
    for (const key of keys) {
      const twin = (bySample.get(key) ?? []).find(
        p => sameSkeleton(p, pin, key) && !(match && personByPin.has(p) && personByPin.get(p) !== match),
      );
      if (twin) return twin;
    }
    return null;
  };
  for (const pin of pins) {
    let match = null;
    let matchLength = 0;
    for (const id of pin.epoch === 'modern' ? [] : labelIds(pin.groupId)) {
      if (id.length <= matchLength || NOT_THIS_PERSON.has(id)) continue;
      const people = (byId.get(id) ?? []).filter(p => namesPerson(pin, p, id));
      if (people.length > 0) {
        match = people.reduce((a, b) => (separation(b, pin) < separation(a, pin) ? b : a));
        matchLength = id.length;
      }
    }
    if (pin.epoch !== 'modern' && isPreprintOnly(pin, match)) {
      drop(pin, 'preprint-only');
      continue;
    }
    const keys = sampleKeys(pin);
    const owner = (match && claimedBy.get(match)) ?? twinOf(pin, keys, match);
    if (owner) {
      drop(pin, 'same-person', owner);
      continue;
    }
    for (const key of keys) {
      const list = bySample.get(key);
      if (list) list.push(pin);
      else bySample.set(key, [pin]);
    }
    // The archives cover ancient people only, so modern pins are just compared with each other.
    if (pin.epoch === 'modern') continue;
    if (match) {
      claimedBy.set(match, pin);
      personByPin.set(pin, match);
      named.add(pin);
    } else if (carriesPersonCode(pin)) {
      // A grave number the archives do not list is still one of the people they published for that
      // study and site, so it has to use up one of them in the next pass. A global accession they do
      // not list is a different person.
      const accession = [...labelIds(pin.groupId)].some(id => GLOBAL_ACCESSION_RE.test(id));
      const covered = !accession && pin.primaryDoi !== AADR_DESCRIPTOR_DOI && nearPeople(pin, SITE_RADIUS_DEG).some(
        p => p.dois.includes(pin.primaryDoi) && datesOverlap(pin, p.lo, p.hi, DATE_SLACK_YEARS),
      );
      (covered ? unmatchedNames : named).add(pin);
    }
  }

  // Pass 2: unnamed rows, most specific first, may only use people nobody has claimed.
  const nearNamed = gridIndex([...named], 0.25);
  const specificity = r => (unmatchedNames.has(r) ? -1 : LEGACY_POOL_RE.test(r.groupId) ? 2 : DISJOINT_STRATUM_RE.test(r.groupId) ? 0 : 1);
  const unnamed = ancient
    .filter(r => !named.has(r) && result.get(r))
    .sort((a, b) =>
      specificity(a) - specificity(b) || Number(Boolean(b.coords)) - Number(Boolean(a.coords)) ||
      compareText(sortLabel(a), sortLabel(b)) || a.dateMeanCe - b.dateMeanCe || a.lat - b.lat || a.lon - b.lon);
  const findOverlap = poolOverlapFinder(ancient.filter(r => r.n === 1));
  const isLive = r => Boolean(result.get(r));
  // Named pins can be checked one by one, so they win unless they cover less than half of the pool.
  const settleOverlap = (pool, inside) => {
    if (inside.length * 2 >= pool.n) drop(pool, 'named-overlap', inside[0], inside);
    else for (const pin of inside) drop(pin, 'inside-larger-pool', pool);
  };
  for (const row of unnamed) {
    if (!isLive(row)) continue;
    if (row.n >= 2 && isPreprintOnly(row)) {
      drop(row, 'preprint-only');
      continue;
    }
    const overlap = row.n >= 2 ? findOverlap(row, isLive) : { members: [], sharedLabel: [] };
    if (overlap.members.length > 0) {
      settleOverlap(row, overlap.members);
      continue;
    }
    const study = byDoi.get(row.primaryDoi);
    const anyStudy = row.primaryDoi === AADR_DESCRIPTOR_DOI || FILED_UNDER_OTHER_STUDIES.has(row.primaryDoi);
    const inDate = p => datesOverlap(row, p.lo, p.hi, DATE_SLACK_YEARS);
    // Reanalysis papers re-release earlier genomes, so any study's people at this site can back a row.
    // People from the cited study come first.
    const ownStudy = p => (p.dois.includes(row.primaryDoi) ? 0 : 1);
    let people = study || anyStudy
      ? nearPeople(row, SITE_RADIUS_DEG).filter(inDate)
      : [];
    // When the archives list this exact site, its neighbors' burials must not lend it people.
    const atSite = people.filter(p => separation(p, row) <= SAME_SITE_DEG);
    if (atSite.length > 0) people = atSite;
    people.sort((a, b) => ownStudy(a) - ownStudy(b));
    if (people.length === 0) {
      // Pools placed at a regional midpoint still name their site in the label.
      const label = foldPlace(`${row.groupId} ${row.site}`);
      const pool = study ?? (anyStudy ? nearPeople(row, 8) : []);
      people = pool.filter(p => p.place.length >= 5 && label.includes(p.place) && inDate(p));
    }
    if (people.length === 0 && study) people = study.filter(p => inDate(p) && separation(p, row) <= 8);

    let allowed;
    if (people.length > 0) {
      const free = people.filter(p => !claimedBy.has(p));
      allowed = Math.min(row.n, free.length);
      for (const p of free.slice(0, allowed)) claimedBy.set(p, row);
    } else {
      // The archives do not cover this study, so compare it with the corpus's own named pins at this
      // place or under this group name. Both describe the same burials.
      const pinsHere = DISJOINT_STRATUM_RE.test(row.groupId)
        ? []
        : nearNamed(row, 0.05).filter(
            p =>
              isLive(p) &&
              datesOverlap(row, p.cal14cMinCe, p.cal14cMaxCe, 100) &&
              (p.primaryDoi === row.primaryDoi || anyStudy || p.primaryDoi === AADR_DESCRIPTOR_DOI),
          ).concat(overlap.sharedLabel);
      if (pinsHere.length > 0) settleOverlap(row, [...new Set(pinsHere)]);
      continue;
    }
    if (allowed === row.n) continue;
    if (allowed === 0) {
      drop(row, 'archive-count');
      continue;
    }
    const effectiveN = Math.round(Math.min(row.effectiveN, (row.effectiveN * allowed) / row.n) * 100) / 100;
    const retag = label => label.replace(/\(n=\d+\)/g, `(n=${allowed})`);
    result.set(row, {
      ...row, groupId: retag(row.groupId), display: retag(row.display), n: allowed, effectiveN, excludeFromKde: row.excludeFromKde || allowed < 3 || effectiveN < 3,
    });
    changes.push({ row, from: row.n, to: allowed, reason: 'archive-count', keptBy: null });
  }
  return {
    rows: rows.map(r => result.get(r)).filter(Boolean),
    changes,
    unrepresented: ledger.filter(p => !claimedBy.has(p)),
    claimants: new Set(claimedBy.values()),
    personByPin,
  };
}
