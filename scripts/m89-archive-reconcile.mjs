/**
 * Archive reconciliation for the M89 ancient corpus.
 *
 * The ledger lists the ancient individuals of the Poseidon AADR, Community, and Minotaur archives. Each person can back at most one corpus individual: pins that name a person
 * claim that person first, and unnamed rows (pools and unlabelled singletons) keep only as many
 * individuals as remain unclaimed at their site and date. Studies outside the archives are checked
 * against the corpus's own pins, by label and by coordinates, and never count more people than they published. The compiler applies the result, and
 * `scripts/check-archaeogenetics.mjs` fails when running it again would still change a row.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { epochOf, isAssumedDate, labelConflictsWithDate } from './m89-dates.mjs';
import { countryNamed, kmBetween, kmOutside, readBorders, readLocalities, siteOfAverage } from './m89-place-check.mjs';
import { GLOBAL_ACCESSION_RE, hasSampleSuffix } from './m89-dedup-helpers.mjs';
import { poolOverlapFinder } from './m89-pool-overlap.mjs';

export const LEDGER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'm89-archive-ledger.tsv');
/** Data descriptor for the whole AADR, so it never identifies which study a row came from. */
export const AADR_DESCRIPTOR_DOI = '10.1038/s41597-024-03031-7';
/**
 * Studies whose averages also hold people of other papers: one averages people published before it, and the Danish
 * averages of the other mix it with later and earlier genomes.
 */
const AVERAGES_OTHER_STUDIES = new Set(['10.1038/s41586-025-09064-1', '10.1038/s41586-023-06862-3']);

/**
 * Studies no journal has published yet. Their burials cite only the AADR data descriptor, which hides
 * the preprint, so they are recognised by label and held back.
 */
export const PREPRINT_ONLY_STUDIES = Object.freeze([
  { doi: '10.64898/2026.08.03.742615', label: /_Arras_IA(?=_|$)|_Wetwang_Slack_/ },
]);

const SAME_SITE_DEG = 0.03;
const SITE_RADIUS_DEG = 0.15;
const DATE_SLACK_YEARS = 200;
const COUNTRY_KM = 300;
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
 * Columns: ids, lat, lon, date, date min, date max, DOIs, localities joined by "|", and "date?" when the archive's own
 * group name contradicts its date, so that date is not used as evidence.
 */
export function parseLedger(text) {
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [ids, lat, lon, date, lo, hi, dois, place, doubt] = line.split('\t');
    return {
      ids: ids.split(','), lat: Number(lat), lon: Number(lon), date: Number(date),
      lo: Number(lo), hi: Number(hi), dois: dois ? dois.split(',') : [], place: (place ?? '').split('|')[0], places: (place ?? '').split('|'), dateDoubt: doubt === 'date?',
    };
  });
}

/** Lines of a small table next to this script, without its comments. */
const readTable = name => readFileSync(new URL(name, import.meta.url), 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => l.split('\t'));

/**
 * People that each study outside the archives published, in total or at one site that the label names, and rows
 * that repeat others of their study or whose study is unknown.
 */
let studyLimits;
export function readStudyLimits() {
  studyLimits ??= {
    sizes: Map.groupBy(readTable('./m89-study-sizes.tsv').map(([doi, people, , names]) => ({ doi, people: Number(people), names: names ? names.split('|') : [''] })), s => s.doi),
    withheld: new Map(readTable('./m89-withheld-rows.tsv').map(([label, reason]) => [label, reason])),
  };
  return studyLimits;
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

/** Names that one study decorates. The 2026 Polish study writes PCA0133 from Niemcza as "pca0133maniemc". */
const SITE_TAGGED_RE = /(?:^|_)(pca\d{4})[a-z]{4,}$/i;
const LABEL_ALIASES = [
  [SITE_TAGGED_RE, m => m[1].toLowerCase()],
  [/(?:^|_)k(sha\d{3})(?=_|$)/i, m => m[1].toLowerCase()],
  [/(?:^|_)jinlianshanm32$/i, () => 'jinlianshanm3221'],
  // The 2023 Polish study calls POZ551 "chyl23_551trzc", or just "551".
  [/(?:^|_)chyl23_(\d{3})[a-z]{4}$/i, m => `poz${m[1]}`],
  [/^Poland_BA_(?:p\d+BCE_)?(\d{3})$/, m => `poz${m[1]}`],
  // Library numbers that no archive lists. Site, study, and date single out the person.
  [/(?:^|_)cgg_2_023268$/, () => 'neo946'], [/(?:^|_)cgg_2_018138$/, () => 'neo306'], [/(?:^|_)cgg_2_022139$/, () => 'neo917'],
  // Museum numbers of the 2023 Ice Age study: AADR writes "8622 (Karavaikha)".
  [/^(Karavaikha|Yazykovo)(?:_p\d+BCE)?[ _](\d{4})$/, m => `${m[2]}${m[1].toLowerCase()}`],
  // The two samples of this skeleton were later merged.
  [/(?:^|_)mlz00[35](?=_|$)/i, () => 'mlz005003'],
  // AADR adds the sex to two names from Bergsgraven.
  [/(?:^|_)ber([12])[mf]_sg$/i, m => `ber${m[1]}`],
  // Three rows of the 2023 Brazilian study carry the skeleton's grave number, and a date in years BP.
  [/_palmeira_121$/, () => 'plm001'], [/_jab_29$/, () => 'jbt019'], [/_galhe4_03$/, () => 'ga4002'],
  // Labelled as London plague burials. AADR lists the same skeleton numbers from Cambridge.
  [/^England_Blackdeath_(?:Post)?Medieval_(?:j_)?(\d{2,4})(?=_|$)/i, m => `cambridgeshire${m[1]}`],
];

function labelIds(groupId) {
  const parts = stripLabelTags(groupId).split(/[_\s]+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i < parts.length; i++) {
    for (let j = i; j < Math.min(parts.length, i + 5); j++) {
      const id = canonicalId(parts.slice(i, j + 1).join(''));
      if (isUsableId(id)) out.add(id);
    }
  }
  // Names without a digit, such as "Mota". A short one counts only as the last part of the label.
  for (let i = 0; i < parts.length; i++) {
    for (let j = i; j < Math.min(parts.length, i + 3); j++) {
      const id = canonicalId(parts.slice(i, j + 1).join(''));
      if (!/\d/.test(id) ? id.length >= 4 || (id.length >= 2 && j === parts.length - 1) : id.length === 2 && j === parts.length - 1) out.add(`=${id}`);
    }
  }
  // A few labs end a sample name with letters for the extract, as in "irn24w". The bare name is only a hint.
  const extract = /(?:^|_)([a-z]{2,6}\d{2,4})[a-z]{1,2}(?=_|$)/i.exec(groupId);
  if (extract && isUsableId(canonicalId(extract[1]))) out.add(`~${canonicalId(extract[1])}`);
  // One source writes ASH034 where another writes "ash34".
  for (const m of stripLabelTags(groupId).matchAll(/(?:^|_)([a-z]{2,6})(\d{1,3})(?=_|$)/gi)) {
    const number = m[2].replace(/^0+/, '');
    for (const id of new Set([number, number.padStart(3, '0')])) if (number && id !== m[2]) out.add(`~${m[1].toLowerCase()}${id}`);
  }
  for (const [re, id] of LABEL_ALIASES) {
    const hit = re.exec(groupId);
    if (hit) out.add(id(hit));
  }
  // The corpus writes R4 of the Rome study as RMPR4.
  const rome = /(?:^|_)rmpr(\d{1,4})[a-z]?(?=_|$)/i.exec(groupId);
  if (rome) out.add(isUsableId(`r${rome[1]}`) ? `r${rome[1]}` : `=r${rome[1]}`);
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
  const tagged = SITE_TAGGED_RE.exec(row.groupId);
  if (tagged) return out.add(tagged[1].toLowerCase());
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

const ACCESSION_RE = /^i\d{4,6}$/;

/** One archive person. Labs reuse short names, so the first name alone can mean two people. */
export const personKey = p => `${p.ids.join(',')}|${Number(p.date).toFixed(0)}`;

/**
 * A short code can recur across labs, so it needs a closer site match than a long name. AADR numbers are
 * unique worldwide, so a wrong place or date in the corpus never makes the row a different person. A
 * long name that only one person has may miss either the place or the date, but not both.
 */
function namesPerson(row, person, id, isOnlyOwner) {
  const deg = separation(row, person);
  if (ACCESSION_RE.test(id)) return true;
  const isUndated = isAssumedDate(row) && !labelConflictsWithDate(row.groupId, person.date);
  const years = person.dateDoubt || isUndated ? 0 : Math.abs(row.dateMeanCe - person.date);
  // A published position can be rounded, so a matching date lets a name such as Mota lie a little further off.
  const isInRange = person.date >= row.cal14cMinCe && person.date <= row.cal14cMaxCe;
  if (id.startsWith('~')) return deg <= 0.5 && (years <= 300 || isInRange);
  if (id.startsWith('=')) return (deg <= 0.3 && years <= 1500) || (deg <= 2 && years <= 300 && id.length >= 5);
  if (deg <= 1) return years <= (id.length >= 4 ? 3000 : 500) || (isOnlyOwner && id.length >= 5 && deg <= 0.3);
  return id.length >= 5 && years <= 1500 && deg <= 12;
}

/**
 * Named pins whose place or date contradicts the published record of the person they name. A date
 * counts when it falls well outside the published range, or when the two ranges do not meet. A record
 * without a date contradicts nothing.
 */
export function pinsAgainstRecord(personByPin) {
  const out = [];
  for (const [pin, person] of personByPin) {
    const lo = Math.min(person.lo, person.hi, person.date);
    const hi = Math.max(person.lo, person.hi, person.date);
    const place = separation(pin, person) > 1;
    const isFar = Math.abs(pin.dateMeanCe - person.date) > 500 && (pin.dateMeanCe < lo - 200 || pin.dateMeanCe > hi + 200);
    const date = !person.dateDoubt && Number.isFinite(person.date) && (isFar || !datesOverlap(pin, lo, hi, 50));
    if (place || date) out.push({ pin, person, place, date });
  }
  return out;
}

const AFRICAN_COAST = new Set(['Kenya', 'Tanzania', 'Comoros', 'Mozambique', 'Madagascar']);
/** Papers that analyze genomes others published, and which of their rows are such people. */
const REPUBLISHED = new Map([
  ['10.1038/s41467-024-46161-7', () => true],
  ['10.1038/s41586-024-08275-2', () => true],
  ['10.1186/s13059-020-02111-2', () => true],
  ['10.1038/s41586-024-08409-6', r => /^(?:MS|NE|CA|BA|IA|MD)(?:_|$)/.test(r.groupId)],
  ['10.1038/s41586-020-2378-6', r => r.country !== 'Ireland' && !/Ballynahatty/.test(r.groupId)],
  ['10.1038/s41586-025-09195-5', r => r.country !== 'Egypt'],
  ['10.1038/s41586-023-05754-w', r => !AFRICAN_COAST.has(r.country)],
]);
/** True for a row whose cited paper only reused the genome. The person is published, and usually listed, elsewhere. */
export const isRepublished = row => row.epoch !== 'modern' && Boolean(REPUBLISHED.get(row.primaryDoi)?.(row));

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

/** A row that knows only its period says as little about its place, so its twin may stand anywhere in the country. */
const isLoose = r => isAssumedDate(r) || r.cal14cMaxCe - r.cal14cMinCe >= 400;
const TWIN_DEG = 0.3;
const REGION_DEG = 3;
/** Of 188,761 pairs of different named people at one site and time, 0.01% lie this close in 25D. */
const TWIN_DISTANCE = 0.012;
/** None of 12,043 named people has a neighbor this close, so it holds for two burials that nobody names. */
const UNNAMED_TWIN_DISTANCE = 0.008;

/** The named pin that an unnamed burial repeats: the same place and practically the same coordinates. */
function calibratedTwin(row, pins, limit = TWIN_DISTANCE) {
  if (!row.coords?.length) return null;
  let best = null;
  let least = limit;
  for (const pin of pins) {
    if (!pin.coords?.length || pin === row) continue;
    const gap = Math.sqrt(row.coords.reduce((t, x, d) => t + (x - pin.coords[d]) ** 2, 0));
    if (gap < least) [best, least] = [pin, gap];
  }
  return best;
}

/** Run one reconciliation pass. A reconciled corpus yields zero changes. */
/** Names of a person's site from every archive. "Ivanovka 1" and "Ivanovka" are one name. */
const placesOf = p => (p.places ?? [p.place]).map(place => place.replace(/(?<=\D{5})\d+$/, '')).filter(place => place.length >= 5);

/** Two G25 versions of one genome differ by up to about this much. */
const SAME_SITE_TWIN_DISTANCE = 0.02;
const coordinateDistance = (a, b) => (a.coords?.length && b.coords?.length ? Math.sqrt(a.coords.reduce((t, x, d) => t + (x - b.coords[d]) ** 2, 0)) : Infinity);

const countryLists = new WeakMap();

/** Everyone the archives list inside a country, or nobody for a name the borders do not know. */
function peopleOfCountry(ledger, name, borders) {
  if (!countryLists.has(ledger)) countryLists.set(ledger, new Map());
  const lists = countryLists.get(ledger);
  if (!lists.has(name)) {
    const rings = borders.get(name) ?? [];
    const lats = rings.flatMap(ring => ring.map(p => p[1]));
    const [south, north] = [lats.reduce((a, b) => Math.min(a, b), 90) - 1, lats.reduce((a, b) => Math.max(a, b), -90) + 1];
    lists.set(name, ledger.filter(p => p.lat >= south && p.lat <= north && kmOutside(p, rings) <= 80));
  }
  return lists.get(name);
}

const siteLists = new WeakMap();

/** Everyone the archives list at the site an average is named after, whatever study published them. */
function peopleOfNamedSite(row, ledger) {
  if (!siteLists.has(ledger)) siteLists.set(ledger, { localities: readLocalities(ledger.flatMap(p => placesOf(p).map(place => ({ place, lat: p.lat, lon: p.lon })))), known: new Map() });
  const { localities, known } = siteLists.get(ledger);
  const key = `${row.groupId}|${row.lat}|${row.lon}`;
  if (!known.has(key)) {
    const site = siteOfAverage(row, localities);
    known.set(key, site ? ledger.filter(p => kmBetween(p, site) <= 25 && placesOf(p).some(place => place.startsWith(site.word) || place.startsWith(site.name))) : []);
  }
  return known.get(key);
}

export function reconcileWithLedger(rows, ledger, { sizes, withheld } = readStudyLimits()) {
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
  for (const row of rows) if (withheld.has(row.groupId)) drop(row, withheld.get(row.groupId));
  const ancient = rows.filter(r => r.epoch !== 'modern' && result.get(r));
  const preference = r => [
    r.coords ? 1 : 0, r.primaryDoi === AADR_DESCRIPTOR_DOI ? 0 : 1, r.cal14cMaxCe > r.cal14cMinCe ? 1 : 0,
  ];
  const pins = rows.filter(r => r.n === 1 && result.get(r)).sort((a, b) => {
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
      // A name with a number is more specific than any name without one.
      const weight = /^[=~]/.test(id) ? id.length / 100 : id.length;
      if (weight <= matchLength) continue;
      const owners = byId.get(id.replace('~', '')) ?? [];
      const people = owners.filter(p => namesPerson(pin, p, id, owners.length === 1));
      if (people.length > 0) {
        match = people.reduce((a, b) => (separation(b, pin) < separation(a, pin) ? b : a));
        matchLength = weight;
      }
    }
    if (pin.epoch !== 'modern' && isPreprintOnly(pin, match)) {
      drop(pin, 'preprint-only');
      continue;
    }
    if (!match && !pin.coords && isRepublished(pin)) {
      drop(pin, 'republished');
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
    } else if (carriesPersonCode(pin) && !isRepublished(pin)) {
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
  const borders = readBorders();
  // Some rows state "NE Hungary" or "Southern Norway". A region such as "Levant" counts what lies nearby.
  const countries = new Map();
  const countryOf = row => {
    const start = row.groupId.split(/[_.]/)[0];
    const key = `${row.country}|${start}`;
    if (!countries.has(key)) countries.set(key, countryNamed(row.country, borders) ?? countryNamed(start, borders) ?? row.country);
    return countries.get(key);
  };
  const namedIn = Map.groupBy([...named].filter(p => p.coords?.length), countryOf);
  const sameCountry = row => namedIn.get(countryOf(row)) ?? nearNamed(row, REGION_DEG);
  const twinsOf = row => {
    if (isLoose(row)) return sameCountry(row);
    const sameDate = sameCountry(row).filter(p => Math.abs(p.dateMeanCe - row.dateMeanCe) <= 100);
    return [...new Set([...nearNamed(row, TWIN_DEG), ...sameDate])];
  };
  // A label can end in a lowercase word that is no sample name, as in "Popova_zemlja" or "mendel".
  for (const pin of named) {
    if (personByPin.has(pin)) continue;
    // A name with a number that no study claims, as in "olv143", repeats a pin only when the dates agree too or it has none.
    const isNumbered = /\d/.test(stripLabelTags(pin.groupId));
    if (isNumbered && pin.primaryDoi !== AADR_DESCRIPTOR_DOI) continue;
    const twin = calibratedTwin(pin, twinsOf(pin).filter(
      p => result.get(p) && (!isNumbered || (personByPin.has(p) && (isLoose(pin) || Math.abs(p.dateMeanCe - pin.dateMeanCe) <= 100))),
    ));
    if (twin) drop(pin, 'same-person', twin);
  }
  const specificity = r => (unmatchedNames.has(r) ? -1 : LEGACY_POOL_RE.test(r.groupId) ? 2 : DISJOINT_STRATUM_RE.test(r.groupId) ? 0 : 1);
  const unnamed = ancient
    .filter(r => !named.has(r) && result.get(r))
    .sort((a, b) =>
      specificity(a) - specificity(b) || Number(Boolean(b.coords)) - Number(Boolean(a.coords)) ||
      compareText(sortLabel(a), sortLabel(b)) || a.dateMeanCe - b.dateMeanCe || a.lat - b.lat || a.lon - b.lon);
  const inCountry = (person, row) => {
    const name = countryNamed(row.country, borders);
    return !name || kmOutside(person, borders.get(name)) <= 80;
  };
  const findOverlap = poolOverlapFinder(ancient.filter(r => r.n === 1));
  const isLive = r => Boolean(result.get(r));
  // Named pins can be checked one by one, so they win unless they cover less than half of a pool its study can back.
  const absorbing = new Set();
  const limitsOf = row => (byDoi.has(row.primaryDoi) ? [] : (sizes.get(row.primaryDoi) ?? []).filter(s => s.names.some(name => row.groupId.includes(name))));
  const studyLimit = row => Math.min(Infinity, ...limitsOf(row).map(s => s.people));
  const settleOverlap = (pool, inside) => {
    if (inside.length * 2 >= pool.n || pool.n > studyLimit(pool)) drop(pool, 'named-overlap', inside[0], inside);
    else {
      for (const pin of inside) drop(pin, 'inside-larger-pool', pool);
      absorbing.add(pool);
    }
  };
  const keptSingles = new Map();
  const mayRepeat = (a, b) => isLoose(a) || isLoose(b) || separation(a, b) <= TWIN_DEG || Math.abs(a.dateMeanCe - b.dateMeanCe) <= 100;
  const shrink = (row, allowed, reason) => {
    const effectiveN = Math.round(Math.min(row.effectiveN, (row.effectiveN * allowed) / row.n) * 100) / 100;
    const retag = label => label.replace(/\(n=\d+\)/g, `(n=${allowed})`);
    result.set(row, {
      ...row, groupId: retag(row.groupId), display: retag(row.display), n: allowed, effectiveN, excludeFromKde: row.excludeFromKde || allowed < 3 || effectiveN < 3,
    });
    changes.push({ row, from: row.n, to: allowed, reason, keptBy: null });
  };
  const deferred = [];
  const settle = (row, isLast) => {
    if (!isLive(row)) return;
    // People whose genomes a paper only reused are counted under the studies that published them.
    if (row.n >= 2 && isRepublished(row)) {
      drop(row, 'republished');
      return;
    }
    if (row.n >= 2 && isPreprintOnly(row)) {
      drop(row, 'preprint-only');
      return;
    }
    if (row.n === 1) {
      const twin = calibratedTwin(row, twinsOf(row).filter(isLive));
      if (twin) {
        drop(row, 'same-person', twin);
        return;
      }
      const others = keptSingles.get(countryOf(row)) ?? [];
      const other = calibratedTwin(row, others.filter(p => isLive(p) && mayRepeat(p, row)), UNNAMED_TWIN_DISTANCE);
      // The better dated of two unnamed records stays.
      if (other && isLoose(row) >= isLoose(other)) {
        drop(row, 'same-person', other);
        return;
      }
      if (other) drop(other, 'same-person', row);
      keptSingles.set(countryOf(row), [...others, row]);
    }
    const overlap = row.n >= 2 ? findOverlap(row, isLive) : { members: [], sharedLabel: [] };
    if (overlap.members.length > 0) {
      settleOverlap(row, overlap.members);
      return;
    }
    const anyStudy = row.primaryDoi === AADR_DESCRIPTOR_DOI || AVERAGES_OTHER_STUDIES.has(row.primaryDoi) || isRepublished(row);
    // Some people list the descriptor too, but it never says which study a row came from.
    const study = anyStudy ? null : byDoi.get(row.primaryDoi);
    const isUndated = isAssumedDate(row);
    const inDate = p => (isUndated ? !labelConflictsWithDate(row.groupId, p.date) : datesOverlap(row, p.lo, p.hi, DATE_SLACK_YEARS));
    // Reanalysis papers re-release earlier genomes, so any study's people at this site can back a row.
    // People from the cited study come first.
    const ownStudy = p => (p.dois.includes(row.primaryDoi) ? 0 : 1);
    let people = study || anyStudy
      ? nearPeople(row, SITE_RADIUS_DEG).filter(inDate)
      : [];
    // When the archives list this exact site, its neighbors' burials must not lend it people.
    const atSite = people.filter(p => separation(p, row) <= SAME_SITE_DEG);
    if (atSite.length > 0) people = atSite;
    // The row's study is in the archives, so its people are too, even when its date is somewhat off.
    else if (study || anyStudy) {
      const everyone = nearPeople(row, SAME_SITE_DEG).filter(p => p.dateDoubt || Math.abs(p.date - row.dateMeanCe) <= 1000);
      if (everyone.length > 0) people = everyone;
    }
    // An average named after a site cannot hold its neighbors, and is a repeat once that site is used up.
    // Its own date can be wrong, so the site counts even when only people of another date are listed there.
    const named = row.n > 1 && (study || anyStudy) ? peopleOfNamedSite(row, ledger) : [];
    if (named.length >= row.n) people = named.filter(inDate).length >= row.n ? named.filter(inDate) : [...named];
    people.sort((a, b) => ownStudy(a) - ownStudy(b));
    if (people.length === 0) {
      // Pools placed at a regional midpoint still name their site in the label.
      const label = foldPlace(`${row.groupId} ${row.site}`);
      const pool = study ?? (anyStudy ? nearPeople(row, 8) : []);
      people = pool.filter(p => inDate(p) && placesOf(p).some(place => label.includes(place)));
      // One burial repeats a person of that site only when the coordinates agree too. A label such as "Sicily" is wide.
      if (row.n === 1 && people.every(p => claimedBy.has(p))) {
        people = people.filter(p => coordinateDistance(claimedBy.get(p), row) <= SAME_SITE_TWIN_DISTANCE);
      }
    }
    if (people.length === 0 && study) people = study.filter(p => inDate(p) && separation(p, row) <= 8 && inCountry(p, row));
    if (people.length === 0 && row.n > 1 && (study || anyStudy)) {
      if (!isLast) {
        deferred.push(row);
        return;
      }
      // People from the far end of a large country say nothing about this average.
      people = peopleOfCountry(ledger, countryOf(row), borders).filter(p => kmBetween(p, row) <= COUNTRY_KM && inDate(p) && (!isUndated || epochOf(Math.round(p.date)) === row.epoch));
      if (people.length === 0) {
        drop(row, 'archive-count');
        return;
      }
    }

    let allowed;
    if (people.length > 0) {
      // A study that published enough people here made the average from them, so only they can back it.
      const own = row.n > 1 && study ? people.filter(p => p.dois.includes(row.primaryDoi)) : [];
      const free = (own.length >= row.n ? own : people).filter(p => !claimedBy.has(p));
      allowed = Math.min(row.n, free.length);
      // An average mostly made of people already counted is no record of the few who are left.
      if (allowed * 2 < row.n) allowed = 0;
      for (const p of free.slice(0, allowed)) claimedBy.set(p, row);
    } else {
      // The archives do not cover this study, so compare it with the corpus's own named pins at this
      // place or under this group name. Both describe the same burials.
      // A published head count for the site decides better than the place alone.
      const pinsHere = DISJOINT_STRATUM_RE.test(row.groupId) || limitsOf(row).some(s => s.names[0] !== '')
        ? []
        : nearNamed(row, 0.05).filter(
            p =>
              isLive(p) &&
              datesOverlap(row, p.cal14cMinCe, p.cal14cMaxCe, 100) &&
              (p.primaryDoi === row.primaryDoi || anyStudy || p.primaryDoi === AADR_DESCRIPTOR_DOI),
          ).concat(overlap.sharedLabel.filter(p => anyStudy || (personByPin.get(p)?.dois.includes(row.primaryDoi) ?? true)));
      if (pinsHere.length > 0) settleOverlap(row, [...new Set(pinsHere)]);
      else if (isRepublished(row)) drop(row, 'republished');
      return;
    }
    if (allowed === row.n) return;
    if (allowed === 0) {
      drop(row, 'archive-count');
      return;
    }
    shrink(row, allowed, 'archive-count');
  };
  // Averages placed at the middle of a country come last, so they can only use people no other row needs.
  for (const row of unnamed) settle(row, false);
  for (const row of deferred) settle(row, true);

  // Pass 3: a study the archives do not hold cannot count more people than it published. Records without
  // coordinates often name the same people under another code, so they give way first, nearest site first.
  const outside = Map.groupBy(ancient.filter(r => isLive(r) && sizes.has(r.primaryDoi) && !byDoi.has(r.primaryDoi)), r => r.primaryDoi);
  for (const list of outside.values()) {
    const placed = list.filter(r => r.coords?.length);
    const rank = r => (absorbing.has(r) ? -1 : (r.coords?.length ? 0 : 3) + (r.n === 1 ? 0 : DISJOINT_STRATUM_RE.test(r.groupId) ? 1 : 2));
    const apart = new Map(list.map(r => [r, r.coords?.length ? 0 : Math.min(...placed.map(p => separation(p, r)))]));
    const left = new Map(sizes.get(list[0].primaryDoi).map(s => [s, s.people]));
    for (const row of list.sort((a, b) => rank(a) - rank(b) || (apart.get(b) === apart.get(a) ? 0 : apart.get(b) - apart.get(a)) || compareText(a.groupId, b.groupId))) {
      const mine = limitsOf(row);
      const { n } = result.get(row);
      const allowed = Math.min(n, ...mine.map(s => left.get(s)));
      // An average mostly made of people already counted says nothing new.
      if (allowed * 2 < n || allowed === 0) {
        drop(row, 'study-count');
        continue;
      }
      if (allowed < n) shrink(row, allowed, 'study-count');
      for (const s of mine) left.set(s, left.get(s) - allowed);
    }
  }
  return {
    rows: rows.map(r => result.get(r)).filter(Boolean),
    changes,
    unrepresented: ledger.filter(p => !claimedBy.has(p)),
    claimants: new Set(claimedBy.values()),
    personByPin,
    peopleByRow: Map.groupBy([...claimedBy.keys()], p => claimedBy.get(p)),
  };
}

/** Studies with ancient averages that neither the archives nor the table of study sizes can limit. */
export function unlimitedStudies(rows, ledger, { sizes } = readStudyLimits()) {
  const held = new Set(ledger.flatMap(p => p.dois));
  const isLimited = doi => doi === AADR_DESCRIPTOR_DOI || AVERAGES_OTHER_STUDIES.has(doi) || held.has(doi) || sizes.has(doi);
  return [...new Set(rows.filter(r => r.epoch !== 'modern' && r.n > 1 && !isLimited(r.primaryDoi)).map(r => r.primaryDoi))];
}

/** Ancient averages that claim an archive study, or only the AADR paper, without that many people nobody else uses. */
export function unbackedAverages(rows, { peopleByRow }, ledger) {
  const held = new Set(ledger.flatMap(p => p.dois));
  const claims = r => r.primaryDoi === AADR_DESCRIPTOR_DOI || AVERAGES_OTHER_STUDIES.has(r.primaryDoi) || held.has(r.primaryDoi);
  return rows.filter(r => r.epoch !== 'modern' && r.n > 1 && claims(r) && (peopleByRow.get(r)?.length ?? 0) < r.n);
}
