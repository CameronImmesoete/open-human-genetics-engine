/**
 * Archive reconciliation for the M89 ancient corpus.
 *
 * Every ancient row is one named burial. The ledger lists the ancient individuals of the Poseidon AADR,
 * Community, and Minotaur archives, and each of them can back at most one row. Averages of unnamed people and
 * burials without a sample name are left out, because nobody can check whom they count. Burials the archives do
 * not list are compared with the corpus's own rows, by sample name and by coordinates, and a study never counts
 * more people than it published. The compiler applies the result, and `scripts/check-archaeogenetics.mjs`
 * fails when running it again would still change a row.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAssumedDate, isWholePeriod, labelConflictsWithDate } from './m89-dates.mjs';
import { countryNamed, readBorders } from './m89-place-check.mjs';
import { GLOBAL_ACCESSION_RE, hasSampleSuffix } from './m89-dedup-helpers.mjs';

export const LEDGER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'm89-archive-ledger.tsv');
/** Data descriptor for the whole AADR, so it never identifies which study a row came from. */
export const AADR_DESCRIPTOR_DOI = '10.1038/s41597-024-03031-7';
/**
 * Studies no journal has published yet. Their burials cite only the AADR data descriptor, which hides
 * the preprint, so they are recognised by label and held back.
 */
export const PREPRINT_ONLY_STUDIES = Object.freeze([
  { doi: '10.64898/2026.08.03.742615', label: /_Arras_IA(?=_|$)|_Wetwang_Slack_/ },
]);

const SAME_SITE_DEG = 0.03;
const SITE_RADIUS_DEG = 0.15;
const CODE_SITE_DEG = 0.3;
const DATE_SLACK_YEARS = 200;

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

const CODE_WORD_RE = /^(?:grave|grab|gr|burial|bur|br|tomb|skeleton|skelett|sk|individual|ind|inhumation|inh)(?=\d)/;
/** A grave or collection code without the word for a grave, so "Br 38" and "burial 38" are the same. */
export const plainCode = text => canonicalId(text).replace(CODE_WORD_RE, '');

export function foldPlace(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Columns: ids, lat, lon, date, date min, date max, DOIs, localities joined by "|", "date?" when the archive's own
 * group name contradicts its date, so that date is not used as evidence, and grave or collection codes.
 */
export function parseLedger(text) {
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [ids, lat, lon, date, lo, hi, dois, place, doubt, codes] = line.split('\t');
    return {
      ids: ids.split(','), lat: Number(lat), lon: Number(lon), date: Number(date),
      lo: Number(lo), hi: Number(hi), dois: dois ? dois.split(',') : [], place: (place ?? '').split('|')[0], places: (place ?? '').split('|'), dateDoubt: doubt === 'date?',
      codes: codes ? codes.split(',') : [],
    };
  });
}

/** Lines of a small table next to this script, without its comments. */
const readTable = name => readFileSync(new URL(name, import.meta.url), 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => l.split('\t'));

/** People that each study outside the archives published, in total or at one site that the label names. */
let studySizes;
export function readStudySizes() {
  studySizes ??= Map.groupBy(readTable('./m89-study-sizes.tsv').map(([doi, people, , names]) => ({ doi, people: Number(people), names: names ? names.split('|') : [''] })), s => s.doi);
  return studySizes;
}

export function readLedger(ledgerPath = LEDGER_PATH) {
  return parseLedger(readFileSync(ledgerPath, 'utf8'));
}

/** Remove date bins, ancestry profiles, and outlier tags from a label. */
function stripLabelTags(groupId) {
  return String(groupId)
    .replace(/\.(?:AG|SG|DG|TW|HO|SDG)(?=_|$)/gi, '')
    .replace(/_?\([^()]*\)/g, '')
    .replace(/_p\d{1,5}B?CE(?=_|$)/gi, '')
    // AADR extracts end in "_ad_232": the number before "_ad" belongs to the sample, as in "afm_1255_ad_23".
    .replace(/_(?:AD|BC)(?:_\d*)?(?:_[a-z]{1,4})?$/i, '')
    .replace(/_(?:\d{2,5}_?(?:BP|BCE|CE)|\d{2,5}(?:BC|AD))(?=_|$)/gi, '')
    .replace(/_o\d{1,2}(?=_|$)/gi, '');
}

const PERIOD_CODE_RE = /^(?:[a-z]{1,4}[1-9]?|ppn[abc]?\d?|t2|w5|1240k|2m)$/i;

/** Lowercase label endings that describe processing, not a person. */
const PROCESSING_TAIL_RE = /(?:_(?:nou|published|all(?:_data)?|merged?|cov?|new|final|shotgun|sg|dg|ag|tw|mnt|trim|minus|plus|w?non?udg?|sorted_bam|fixedh[a-z]*|[a-f]))+$/i;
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
  [/(?:^|_)jinlianshanm32$/i, () => 'jinlianshanm3221'], [/(?:^|_)jinlianshanm75$/i, () => 'jinlianshanm7541'],
  // The 2023 Polish study calls POZ551 "chyl23_551trzc", or just "551".
  [/(?:^|_)chyl23_(\d{3})[a-z]{4}$/i, m => `poz${m[1]}`],
  [/^Poland_BA_(?:p\d+BCE_)?(\d{3})$/, m => `poz${m[1]}`],
  // Library numbers that no archive lists. Site, study, and date single out the person.
  [/(?:^|_)cgg_2_023268$/, () => 'neo946'], [/(?:^|_)cgg_2_018138$/, () => 'neo306'], [/(?:^|_)cgg_2_022139$/, () => 'neo917'],
  // Museum numbers of the 2023 Ice Age study: AADR writes "8622 (Karavaikha)".
  [/^(Karavaikha|Yazykovo)(?:_p\d+BCE)?[ _](\d{4})$/, m => `${m[2]}${m[1].toLowerCase()}`],
  // AADR v54 dropped a digit of I11537, and one Cambridge skeleton has a number from each of two lists.
  [/^Sarmatian_IA_(?:p\d+BCE_)?i1153$/, () => 'i11537'], [/_jds005(?=_|$)/, () => 'psn31j05'],
  [/^Spain_EN(?:\.SG)?_mur(?:_|$)/, () => 'mz93sf'], [/^Germany_Bockstein_Mesolithic(?:_|$)/, () => 'variai1'],
  // Museum and grave numbers of people whom the archives list under a laboratory number.
  [/^PAK_Katelai_LBA_614_/, () => 'i5399'], [/_Mierzanowice_EBA_pos1039(?=_|$)/, () => 'poz1039'], [/_poz503dr(?=_|$)/, () => 'poz503'], [/_Avar_Elite_CS-465$/, () => 'a1801'],
  [/^Czechia_Prague_Unetice_EBA_2338_/, () => 'i16110'], [/_bla45_/, () => 'i1565'], [/_800BP_I42335$/, () => 'i30898'],
  [/_nl122(?=_|$)/, () => 'nck001'], [/_Kisapostag_s(6|13)(?=_|$)/, m => `kepbkiis${m[1]}`],
  // AADR names the two Trumpington skeletons by number only.
  [/(?:_trptn|^England_N(?:_p\d+BCE)?)_(61[13])(?=_|$)/, m => `=${m[1]}`],
  // AADR calls this one H6, which is too short to be an identifier.
  [/_Wadian_LN_h6$/, () => '2023wd6t0726h622'], [/_zbc_ipb001_/, () => 'zbcipb001bc0101luk2pinarbasi'], [/_KMA-15A-1$/, () => 'kma15a1'], [/^Russia_Ivanovogorsky .*_i7351_/, () => 'iva001'],
  // The two samples of this skeleton were later merged.
  [/(?:^|_)mlz00[35](?=_|$)/i, () => 'mlz005003'],
  // AADR adds the sex to two names from Bergsgraven.
  [/(?:^|_)ber([12])[mf]_sg$/i, m => `ber${m[1]}`],
  // Three rows of the 2023 Brazilian study carry the skeleton's grave number, and a date in years BP.
  [/_palmeira_121$/, () => 'plm001'], [/_jab_29$/, () => 'jbt019'], [/_galhe4_03$/, () => 'ga4002'],
  // Labelled as London plague burials. AADR lists the same skeleton numbers from Cambridge.
  [/^England_Blackdeath_(?:Post)?Medieval_(?:j_)?(\d{2,4})(?=_|$)/i, m => `cambridgeshire${m[1]}`],
];

/** Archive names by the second code that a study gives the same person, as "pt24180" for LP115_6. */
const SECOND_CODES = new Map(readTable('./m89-second-codes.tsv').map(([, own, archive]) => [canonicalId(own), canonicalId(archive)]));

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
  for (const id of [...out]) if (SECOND_CODES.has(id)) out.add(SECOND_CODES.get(id));
  for (const [re, id] of LABEL_ALIASES) {
    const hit = re.exec(groupId);
    if (hit) out.add(id(hit));
  }
  // The corpus writes R4 of the Rome study as RMPR4.
  const rome = /(?:^|_)rmpr(\d{1,4})[a-z]?(?=_|$)/i.exec(groupId);
  if (rome) out.add(isUsableId(`r${rome[1]}`) ? `r${rome[1]}` : `=r${rome[1]}`);
  // AADR library S30890.Y1.E1.L1 was prepared from individual I30890. A plain "s3010" can also be a grave number.
  const library = /(?:^|_)s(\d{4,6})(_(?:y\d+_)?e\d)?(?=_|$|\d)/i.exec(groupId);
  if (library) out.add(`${library[2] ? '' : '?'}i${library[1]}`);
  const individual = /(?:^|_)i(\d{4,6})(?=_|$)/i.exec(groupId);
  if (individual) out.add(`?s${individual[1]}`);
  return out;
}

/** Two skeletons from Donghulin that no archive lists, under the grave number and the number of the sequence run. */
const RUN_NAMES = new Map([['hrr2952247', 'dhlm1'], ['hrr2952248', 'dhlm2']]);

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
  // Two samples of one skeleton, as in "bur1_bur4", are known by either name.
  const merged = /_([a-z]+)(\d+)_\1(\d+)$/.exec(row.groupId);
  if (merged) for (const number of merged.slice(2)) out.add(`${merged[1]}${number}`);
  // "imd003_a0101_a" names a library of IMD003.
  const label = stripLabelTags(row.groupId).replace(PROCESSING_TAIL_RE, '').replace(/_[a-f]0\d{3}$/i, '');
  const sample = /(?:^|_)([a-z][a-z0-9]*(?:[_-][a-z0-9]+)*)$/.exec(label)?.[1] ?? /_([A-Za-z]{2,6}-?\d{2,6})$/.exec(label)?.[1];
  const key = canonicalId(sample?.replace(PROCESSING_HEAD_RE, ''));
  if (isUsableId(key) && key.length >= 4) out.add(RUN_NAMES.get(key) ?? key);
  return out;
}

/** The letters in front of a sample number, as "shimaohct" in "shimao_hct11". */
export const nameSeries = row => ([...sampleKeys(row)][0] ?? canonicalId(row.groupId.split('_').at(-1))).replace(/\d.*$/, '');

/** Lowercase words at the end of a label that name a group or a processing step, or that lost their number. */
const NO_NAME_RE = /^(?:published|minus|plus|all|cov?|c|x|ukraine|odesa|russia|saratov|moldova|eneoli|archai|lhelle|mhl|wuzhuangguolia|muzhuzhuliang)$/;

/** Two princes whom the label rules do not recognize. */
const NAMED_RE = /_Bela_of_Macso$|_Ladislaus_I_/;

/**
 * True when a label singles out one burial, by a sample code, a grave number, or a name such as "beethoven".
 * A row without one, as in "Armenia_LBA_Keti", may be anybody, so nobody can check that it counts a new person.
 */
export function namesBurial(row) {
  // The sample name is lost, and only the date and the coverage are left.
  if (/_p_(?:ad|bc)_\d+_cov/.test(row.groupId)) return false;
  if (sampleKeys(row).size > 0 || hasSampleSuffix(row)) return true;
  // Three letters without a number after "MP" or "SP" are what is left of a longer code.
  if (/^[MS]P(?:_|$)|profile\)/i.test(row.groupId)) return false;
  // "1000-1470_CE" is a span of years.
  const label = stripLabelTags(row.groupId.replace(/_-_[A-Z][a-z]+_\d{4}$|_\d{3,4}-\d{3,4}_?(?:B?CE|AD|BC)$/, '')).replace(PROCESSING_TAIL_RE, '');
  if (/_(?:s\d{2}|S\d{1,2}|s\d_(?:ad|bc)|[a-z]{1,4}\d{0,3}_\d{1,2}|[A-Z]{1,4}\d?-[A-Z]?\d{1,3})(?=_|\.|$)/.test(row.groupId.replace(/_(?:ad|bc)_\d.*$/, m => m.slice(0, 3))) || /(?<=[_ -])[A-Z]?\d{2,}[a-zA-Z\d-]*(?=_|$)/.test(label)) return true;
  const last = label.split('_').at(-1);
  if (/^(?![opOP]\d|w5$|[EML]?(?:N|BA|IA|MA)\d)[a-zA-Z]{1,2}\d{1,3}[ns]?$/.test(last) || NAMED_RE.test(row.groupId)) return true;
  return label.includes('_') && /^[a-z]{3,}$/.test(last) && !NO_NAME_RE.test(last);
}

/** True when two pins with one sample name also agree on place and date. */
function sameSkeleton(a, b, key) {
  const deg = separation(a, b);
  const years = Math.abs(a.dateMeanCe - b.dateMeanCe);
  if (deg <= 0.05) return years <= 3000;
  // AADR numbers are unique worldwide, so the same number in one country and period is one person.
  return deg <= 2 ? years <= 500 : a.country === b.country && deg <= 5 && years <= (/^i\d{4,6}$/.test(key) ? 500 : 5);
}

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
  const isOwnStudy = row.primaryDoi !== AADR_DESCRIPTOR_DOI && person.dois.includes(row.primaryDoi);
  const isUndated = (isAssumedDate(row) || isWholePeriod(row)) && !labelConflictsWithDate(row.groupId, person.date);
  const years = person.dateDoubt || isUndated || !Number.isFinite(person.date) ? 0 : Math.abs(row.dateMeanCe - person.date);
  // A published position can be rounded, so a matching date lets a name such as Mota lie a little further off.
  const isInRange = person.date >= row.cal14cMinCe && person.date <= row.cal14cMaxCe;
  // Without a published place, the study or the date has to agree.
  if (!Number.isFinite(deg)) return !/^[=~?]/.test(id) && isOnlyOwner && (isOwnStudy || (id.length >= 5 && years <= 300));
  if (id.startsWith('~')) return deg <= 0.5 && (years <= 300 || isInRange);
  if (id.startsWith('?')) return deg <= 0.5 || (deg <= 5 && (years <= 100 || isInRange));
  if (id.startsWith('=')) return (deg <= 0.3 && years <= 1500) || (deg <= 2 && years <= 300 && id.length >= 5);
  // A row without a study of its own often stands at a neighboring site.
  if (row.primaryDoi === AADR_DESCRIPTOR_DOI && isOnlyOwner && id.length >= 4 && years <= 200 && deg <= 3) return true;
  if (deg <= 1) return years <= (id.length >= 4 ? 3000 : 500) || (isOnlyOwner && id.length >= 5 && deg <= 0.3);
  return (id.length >= 5 && years <= 1500 && deg <= 12) || (isOwnStudy && isOnlyOwner && years <= 500 && deg <= 5);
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
/** A person of the last centuries whom an older table dates to the Iron Age, and Gregor Mendel, dated by his birth. He died in 1884. */
const RECENT_RE = /_i20505$|_mendel(?=_|$)/;

/** True for a row whose cited paper only reused the genome. The person is published, and usually listed, elsewhere. */
export const isRepublished = row => row.epoch !== 'modern' && Boolean(REPUBLISHED.get(row.primaryDoi)?.(row));

/** True when a row's only source is a preprint. A person the archives cite to a journal is published. */
function isPreprintOnly(row, person) {
  return row.primaryDoi === AADR_DESCRIPTOR_DOI && PREPRINT_ONLY_STUDIES.some(s => s.label.test(row.groupId)) &&
    !person?.dois.some(d => d !== AADR_DESCRIPTOR_DOI);
}

function gridIndex(items, size) {
  const cols = Math.round(360 / size);
  const wrapCol = c => ((c % cols) + cols) % cols;
  const map = new Map();
  for (const it of items) {
    const k = `${Math.floor(it.lat / size)},${wrapCol(Math.floor(it.lon / size))}`;
    const list = map.get(k);
    if (list) list.push(it);
    else map.set(k, [it]);
  }
  return (p, radius) => {
    const out = [];
    const r = Math.ceil(radius / size);
    const a = Math.floor(p.lat / size);
    const b = Math.floor(p.lon / size);
    const seenCols = new Set();
    for (let j = -r; j <= r; j++) seenCols.add(wrapCol(b + j));
    for (let i = -r; i <= r; i++) {
      for (const col of seenCols) {
        for (const it of map.get(`${a + i},${col}`) ?? []) if (separation(it, p) <= radius) out.push(it);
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
/** Among about 240,000 pairs of different archive people at one site within a century, none lies this close in 25D. */
const TWIN_DISTANCE = 0.012;
/** Two G25 versions of one genome differ by up to about this much. Fewer than 1 in 1,000 of those pairs do. */
const SAME_SITE_TWIN_DISTANCE = 0.02;

/** The burial with practically the same coordinates, or null. */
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

const groupBy = (map, key, value) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

/** People by every identifier the archives give them. A grave code counts only within one study: "#38|<doi>". */
export function indexPeople(ledger) {
  const byId = new Map();
  for (const person of ledger) {
    for (const id of person.ids) groupBy(byId, id, person);
    for (const code of person.codes ?? []) for (const doi of person.dois) groupBy(byId, `#${code}|${doi}`, person);
  }
  return byId;
}

/** Codes at the end of a label, longest first: "5773_107_grave" gives 5773107 and 107. */
function labelCodes(groupId) {
  const parts = stripLabelTags(groupId).replace(/_grave\d*$/i, '').replace(PROCESSING_TAIL_RE, '').split(/[_\s]+/).filter(Boolean);
  const codes = [4, 3, 2, 1].map(n => plainCode(parts.slice(-n).join('')));
  return [...new Set(codes)].filter(code => /\d/.test(code) && code.length >= 2);
}

/** The one person of the row's own study and site whose grave or collection code ends the label, or null. */
function personByCode(row, byId) {
  for (const code of labelCodes(row.groupId)) {
    // Older builds often misplaced a row whose label names the right site.
    const here = (byId.get(`#${code}|${row.primaryDoi}`) ?? []).filter(
      p => separation(row, p) <= CODE_SITE_DEG || (separation(row, p) <= 1 && p.place.length >= 5 && foldPlace(row.groupId).includes(p.place)),
    );
    if (here.length === 1) return Math.abs(here[0].date - row.dateMeanCe) > 500 && !here[0].dateDoubt ? null : here[0];
    if (here.length > 1) return null;
  }
  return null;
}

/** The archive person that a row names, or null. A name with a number is more specific than any name without one. */
export function personNamedBy(row, byId) {
  let match = null;
  let matchLength = 0;
  for (const id of labelIds(row.groupId)) {
    // An AADR number outweighs a group name such as "Latvia_MN-2", which is also a name of somebody else.
    const weight = ACCESSION_RE.test(id) ? 100 : /^[=~?]/.test(id) ? id.length / 100 : id.length;
    if (weight <= matchLength) continue;
    const owners = byId.get(id.replace(/^[~?]/, '')) ?? [];
    const people = owners.filter(p => namesPerson(row, p, id, owners.length === 1));
    if (people.length > 0) {
      match = people.reduce((a, b) => (separation(b, row) < separation(a, row) || !Number.isFinite(a.lat) ? b : a));
      matchLength = weight;
    }
  }
  return match ?? (row.primaryDoi === AADR_DESCRIPTOR_DOI ? null : personByCode(row, byId));
}

/** Run one reconciliation pass. A reconciled corpus yields zero changes. */
export function reconcileWithLedger(rows, ledger, sizes = readStudySizes()) {
  const byId = indexPeople(ledger);
  const heldStudies = new Set(ledger.flatMap(p => p.dois));
  const claimedBy = new Map();
  const personByPin = new Map();
  const changes = [];
  const dropped = new Set();
  const drop = (row, reason, keptBy = null) => {
    dropped.add(row);
    changes.push({ row, reason, keptBy });
  };

  for (const row of rows) if (row.epoch !== 'modern' && row.n !== 1) drop(row, 'unnamed-average');

  // Pass 1: the preferred pin per person keeps the claim.
  const preference = r => [
    r.coords ? 1 : 0,
    // Two published versions of a skeleton can disagree, as at Sedgeford, where one of them looks West African.
    r.isOutlier ? 0 : 1, r.primaryDoi === AADR_DESCRIPTOR_DOI ? 0 : 1, r.cal14cMaxCe > r.cal14cMinCe ? 1 : 0,
  ];
  const pins = rows.filter(r => r.n === 1 && !dropped.has(r)).sort((a, b) => {
    const pa = preference(a);
    const pb = preference(b);
    for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return compareText(a.groupId, b.groupId) || a.dateMeanCe - b.dateMeanCe;
  });
  const unlisted = [];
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
    const isAncient = pin.epoch !== 'modern';
    if (isAncient && RECENT_RE.test(pin.groupId)) {
      drop(pin, 'recent');
      continue;
    }
    const match = isAncient ? personNamedBy(pin, byId) : null;
    if (isAncient && isPreprintOnly(pin, match)) {
      drop(pin, 'preprint-only');
      continue;
    }
    if (isAncient && !match && (isRepublished(pin) || !namesBurial(pin))) {
      drop(pin, isRepublished(pin) ? 'republished' : 'unnamed');
      continue;
    }
    const keys = sampleKeys(pin);
    const owner = (match && claimedBy.get(match)) ?? twinOf(pin, keys, match);
    if (owner) {
      drop(pin, 'same-person', owner);
      continue;
    }
    for (const key of keys) groupBy(bySample, key, pin);
    // The archives cover ancient people only, so modern pins are just compared with each other.
    if (match) {
      claimedBy.set(match, pin);
      personByPin.set(pin, match);
    } else if (isAncient) unlisted.push(pin);
  }

  // Pass 2: a burial the archives do not list by name can still be one of theirs, or repeat another row.
  const borders = readBorders();
  // Some rows state "NE Hungary" or "Southern Norway". A region such as "Levant" counts what lies nearby.
  const countries = new Map();
  const countryOf = row => {
    const start = row.groupId.split(/[_.]/)[0];
    const key = `${row.country}|${start}`;
    if (!countries.has(key)) countries.set(key, countryNamed(row.country, borders) ?? countryNamed(start, borders));
    return countries.get(key);
  };
  const placed = [...personByPin.keys(), ...unlisted].filter(p => p.coords?.length);
  const inCountry = Map.groupBy(placed, countryOf);
  const nearPlaced = gridIndex(placed, 0.25);
  const twinsOf = row => {
    const country = countryOf(row);
    const region = country ? inCountry.get(country) ?? [] : nearPlaced(row, REGION_DEG);
    const isClose = p => isLoose(row) || Math.abs(p.dateMeanCe - row.dateMeanCe) <= 100;
    return [...new Set([...nearPlaced(row, TWIN_DEG), ...region.filter(isClose)])].filter(p => p !== row && !dropped.has(p));
  };
  const nearPeople = gridIndex(ledger.filter(p => Number.isFinite(p.lat)), 0.25);
  for (const pin of unlisted) {
    const isNumbered = /\d/.test(stripLabelTags(pin.groupId));
    const isAccession = [...labelIds(pin.groupId)].some(id => GLOBAL_ACCESSION_RE.test(id));
    const isOwnStudy = pin.primaryDoi !== AADR_DESCRIPTOR_DOI;
    // A grave number the archives do not list is one of the people they published for that study and site, so
    // it uses up one of them. A global accession they do not list is a different person, and so is DA234 where
    // they list DA237. A shortened or a longer form of a listed name, as "vas79" for VAS79-2, is no other number.
    const atSite = isOwnStudy && !isAccession ? nearPeople(pin, SITE_RADIUS_DEG).filter(
      p => p.dois.includes(pin.primaryDoi) && datesOverlap(pin, p.lo, p.hi, DATE_SLACK_YEARS),
    ) : [];
    const series = nameSeries(pin);
    const names = [...sampleKeys(pin)];
    const isInSeries = series.length >= 2 && atSite.some(p => p.ids.some(id => id.replace(/\d.*$/, '') === series)) &&
      !atSite.some(p => p.ids.some(id => names.some(name => id.startsWith(name) || name.startsWith(id))));
    const listed = isInSeries ? [] : atSite;
    // A number that the row's own study gave is a person of its own, whatever the coordinates of others.
    if (!isNumbered || !isOwnStudy || listed.length > 0) {
      const twins = twinsOf(pin);
      const here = twins.filter(p => separation(p, pin) <= TWIN_DEG && (isLoose(pin) || Math.abs(p.dateMeanCe - pin.dateMeanCe) <= 500));
      const isKnown = p => personByPin.has(p) && (isLoose(pin) || Math.abs(p.dateMeanCe - pin.dateMeanCe) <= 100);
      const twin = (isNumbered ? null : calibratedTwin(pin, here, SAME_SITE_TWIN_DISTANCE)) ??
        calibratedTwin(pin, isNumbered && listed.length === 0 ? twins.filter(isKnown) : twins);
      if (twin) {
        drop(pin, 'same-person', twin);
        continue;
      }
    }
    if (listed.length === 0) continue;
    const nearest = listed.filter(p => separation(p, pin) <= SAME_SITE_DEG);
    const person = (nearest.length > 0 ? nearest : listed).find(p => !claimedBy.has(p));
    if (person) claimedBy.set(person, pin);
    else drop(pin, 'archive-count');
  }

  // One build took such a study from its table of coordinates, another from its list of samples, under other names.
  // Nobody can tell which of them are the same people, so for every row with coordinates one such name at its site gives way.
  const isOutside = r => r.epoch !== 'modern' && !dropped.has(r) && !heldStudies.has(r.primaryDoi) && r.primaryDoi !== AADR_DESCRIPTOR_DOI;
  for (const list of Map.groupBy(rows.filter(isOutside), r => r.primaryDoi).values()) {
    const series = new Set(list.filter(r => r.coords?.length).map(nameSeries));
    if (series.size === 0) continue;
    const free = list.filter(r => r.coords?.length);
    for (const row of list.filter(r => !r.coords?.length && !series.has(nameSeries(r))).sort((a, b) => compareText(a.groupId, b.groupId))) {
      const i = free.findIndex(p => separation(p, row) <= CODE_SITE_DEG && datesOverlap(p, row.cal14cMinCe, row.cal14cMaxCe, DATE_SLACK_YEARS));
      if (i >= 0) drop(row, 'second-name-series', free.splice(i, 1)[0]);
    }
  }

  // Pass 3: a study the archives do not hold cannot count more people than it published. Records without
  // coordinates often name the same people under another code, so they give way first, nearest site first.
  for (const list of Map.groupBy(rows.filter(r => isOutside(r) && sizes.has(r.primaryDoi)), r => r.primaryDoi).values()) {
    const located = list.filter(r => r.coords?.length);
    const apart = new Map(list.map(r => [r, r.coords?.length ? Infinity : Math.min(1e6, ...located.map(p => separation(p, r)))]));
    const left = new Map(sizes.get(list[0].primaryDoi).map(s => [s, s.people]));
    for (const row of list.sort((a, b) => (apart.get(b) === apart.get(a) ? 0 : apart.get(b) - apart.get(a)) || compareText(a.groupId, b.groupId))) {
      const limits = [...left.keys()].filter(s => s.names.some(name => row.groupId.includes(name)));
      if (limits.some(s => left.get(s) < 1)) drop(row, 'study-count');
      else for (const s of limits) left.set(s, left.get(s) - 1);
    }
  }
  return {
    rows: rows.filter(r => !dropped.has(r)),
    changes,
    unrepresented: ledger.filter(p => !claimedBy.has(p)),
    claimants: new Set(claimedBy.values()),
    personByPin,
  };
}

/**
 * Archive people whom two rows name, by sample name or library number. It does not use the claims above, so it
 * checks them.
 */
export function peopleNamedTwice(rows, ledger) {
  const byId = indexPeople(ledger);
  const rowsOf = new Map();
  for (const row of rows.filter(r => r.epoch !== 'modern')) {
    const people = [...sampleKeys(row)].flatMap(key => [...(byId.get(key) ?? []), ...(byId.get(key.replace(/^i(?=\d{4})/, 's')) ?? [])])
      .filter(p => separation(p, row) <= 1.5 && Math.abs(p.date - row.dateMeanCe) <= 1500);
    for (const person of new Set(people)) groupBy(rowsOf, person, row);
  }
  return [...rowsOf].filter(([, list]) => list.length > 1).map(([person, list]) => ({ person, rows: list }));
}
