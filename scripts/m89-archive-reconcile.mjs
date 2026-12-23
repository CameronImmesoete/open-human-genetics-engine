/**
 * Archive reconciliation for the M89 ancient corpus.
 *
 * The ledger lists every unique ancient individual published in the Poseidon AADR, Community, and
 * Minotaur archives. Each person can back at most one corpus individual: pins that name a person
 * claim that person first, and unnamed rows (pools and unlabelled singletons) keep only as many
 * individuals as remain unclaimed at their site and date. The compiler applies the result, and
 * `scripts/check-archaeogenetics.mjs` fails when running it again would still change a row.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOBAL_ACCESSION_RE, hasSampleSuffix } from './m89-dedup-helpers.mjs';

export const LEDGER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'm89-archive-ledger.tsv');
/** Data descriptor for the whole AADR, so it never identifies which study a row came from. */
export const AADR_DESCRIPTOR_DOI = '10.1038/s41597-024-03031-7';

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

/** Columns: ids, lat, lon, date, date min, date max, DOIs, locality. */
export function parseLedger(text) {
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [ids, lat, lon, date, lo, hi, dois, place] = line.split('\t');
    return {
      ids: ids.split(','), lat: Number(lat), lon: Number(lon), date: Number(date),
      lo: Number(lo), hi: Number(hi), dois: dois ? dois.split(',') : [], place: place ?? '',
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
    .replace(/_\d{2,5}_?(?:BP|BCE|CE|BC|AD)(?=_|$)/gi, '')
    .replace(/_(?:AD|BC)(?:_\d*)?(?:_[a-z]{1,3})?$/i, '')
    .replace(/_(?:s|o)\d{1,2}(?=_|$)/gi, '');
}

const PERIOD_CODE_RE = /^(?:[a-z]{1,4}[1-9]?|ppn[abc]?\d?|t2|w5|1240k|2m)$/i;

/** Lowercase label endings that describe processing, not a person. */
const PROCESSING_TAIL_RE = /(?:_(?:published|all|merged|merge|cov?|new|final|shotgun|sg|dg|ag|mnt|trim|[a-f]))+$/;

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

// Pool sizes stay out of the claim order: reconciliation changes them, and a second pass must agree.
const sortLabel = row => row.groupId.replace(/\(n=\d+\)/g, '');
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const separation = (a, b) => Math.hypot(a.lat - b.lat, Math.abs(((a.lon - b.lon + 540) % 360) - 180));

function datesOverlap(row, lo, hi, slack) {
  const rowLo = Math.min(row.cal14cMinCe, row.dateMeanCe);
  const rowHi = Math.max(row.cal14cMaxCe, row.dateMeanCe);
  return rowLo - slack <= hi && rowHi + slack >= lo;
}

/** A short code can recur across labs, so it needs a closer site match than a long accession. */
function namesPerson(row, person, id) {
  const deg = separation(row, person);
  const years = Math.abs(row.dateMeanCe - person.date);
  if (deg <= 1) return years <= (id.length >= 4 ? 3000 : 500);
  return id.length >= 5 && deg <= 12 && years <= 1500;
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
  const drop = (row, reason, keptBy = null) => {
    result.set(row, null);
    changes.push({ row, from: row.n, to: 0, reason, keptBy });
  };

  // Pass 1: named pins. The preferred pin per person keeps the claim.
  const ancient = rows.filter(r => r.epoch !== 'modern');
  const preference = r => [
    r.coords ? 1 : 0, r.primaryDoi === AADR_DESCRIPTOR_DOI ? 0 : 1, r.cal14cMaxCe > r.cal14cMinCe ? 1 : 0,
  ];
  const pins = ancient.filter(r => r.n === 1).sort((a, b) => {
    const pa = preference(a);
    const pb = preference(b);
    for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return compareText(a.groupId, b.groupId) || a.dateMeanCe - b.dateMeanCe;
  });
  const named = new Set();
  const unmatchedNames = new Set();
  for (const pin of pins) {
    let match = null;
    let matchLength = 0;
    for (const id of labelIds(pin.groupId)) {
      if (id.length <= matchLength) continue;
      const person = (byId.get(id) ?? []).find(p => namesPerson(pin, p, id));
      if (person) {
        match = person;
        matchLength = id.length;
      }
    }
    if (match) {
      const owner = claimedBy.get(match);
      if (owner && separation(owner, pin) <= 2) {
        drop(pin, 'same-person', owner);
        continue;
      }
      if (!owner) {
        claimedBy.set(match, pin);
        personByPin.set(pin, match);
      }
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
  for (const row of unnamed) {
    const study = byDoi.get(row.primaryDoi);
    const anyStudy = row.primaryDoi === AADR_DESCRIPTOR_DOI;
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
      // The archives do not cover this study, so compare it with the corpus's own named pins. Both
      // describe the same burials: keep whichever represents more people.
      const pinsHere = DISJOINT_STRATUM_RE.test(row.groupId)
        ? []
        : nearNamed(row, 0.05).filter(
            p =>
              result.get(p) &&
              datesOverlap(row, p.cal14cMinCe, p.cal14cMaxCe, 100) &&
              (p.primaryDoi === row.primaryDoi || anyStudy || p.primaryDoi === AADR_DESCRIPTOR_DOI),
          );
      if (pinsHere.length >= row.n) drop(row, 'named-overlap', pinsHere[0]);
      else for (const pin of pinsHere) drop(pin, 'inside-larger-pool', row);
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
