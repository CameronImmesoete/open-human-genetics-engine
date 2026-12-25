#!/usr/bin/env node
/**
 * Build `scripts/m89-archive-ledger.tsv`: one line per ancient individual in the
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
import { AADR_DESCRIPTOR_DOI, LEDGER_PATH, canonicalId, foldPlace, isUsableId, plainCode } from './m89-archive-reconcile.mjs';
import { labelConflictsWithDate } from './m89-dates.mjs';
import { stripLibAndProcSuffixes } from './m89-dedup-helpers.mjs';

const AADR_PACKAGES = ['AADR_v66_p1_2M', 'AADR_v66_p1_HO'];
const PREPRINT_RE = /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.(?:64898|21203|48550|31219|2139|20944)\/)/i;
/** The journal paper that published the genomes an archive files under a preprint, confirmed in Crossref. */
const PUBLISHED_VERSION = Object.freeze({
  '10.1101/2020.03.25.004606': '10.1038/s41586-021-03336-2',
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
  // AADR files 712 genomes under this preprint. Its journal version (10.1038/s41586-026-11198-9) credits
  // them to an accompanying study, which generated them.
  '10.1101/2025.02.28.640770': '10.1038/s41586-025-09064-1',
  '10.1101/2025.11.03.686206': '10.1038/s41598-026-62891-8',
});
const AADR_PASS = new Set(['Pass', 'PROVISIONAL_PASS', 'MERGE_PASS']);
/** I20505 lived between 1653 and 1950 CE by its radiocarbon date, and one archive table puts it at 300 BCE. An old date of Bockstein was replaced. */
const WITHDRAWN_RE = /^(?:I20505(?:_|$)|Bockstein_published)/;
const ARCHAIC_RE = /neand|denisova(?:_|\.|$|\d+$)|vindija/i;
const REJECT_LABEL_RE = /neand|denis|archaic_?hum|homo_|dup(?:licate)?(?![a-z])|contam|_cont(?![A-Za-z0-9])|ignore|low_?cov|_lc(?![A-Za-z0-9])/i;
const MIN_COMMUNITY_SNPS = 20_000;
/** The AADR dataset and its data descriptor collect many studies, and each study names its samples freely. */
const DATASET_DOIS = new Set([AADR_DESCRIPTOR_DOI, '10.7910/dvn/ffidcw']);

export function readTable(file) {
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

export function findFiles(dir, ext) {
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

/**
 * Sites that an archive places wrongly: the wrong coordinates it gives, then the correct ones. AADR
 * files the Çayönü samples (cay...) under "Boncuklu", and some of its Boncuklu samples at Çayönü.
 */
const SITE_ERRATA = [
  [/pradis/i, 48.368, 2.893, 46.2469, 12.8884],
  [/^cay.*boncuklu/i, 38.215, 39.753, 38.2153, 39.7526, { site: 'Çayönü' }],
  [/boncuklu/i, 38.215, 39.753, 37.75, 32.86],
  [/bacho/i, 42.948, 24.43, 42.9467, 25.4303],
  [/puzhalova/i, 42.6799, 56.2069, 56.2069, 42.6799],
  [/kelif el boroud|kehf el baroud/i, 33.345, 5.15, 33.96, -6.899],
  [/baq'ah/i, 32.133, 35.561, 32.08, 35.83],
  [/perachora/i, 37.808, 23.786, 38.03, 22.87],
  [/pacific ?grove/i, 36.617, -36.617, 36.617, -121.917],
  [/la ?lechuza/i, 16.5, -89.417, -29.9, -59.93],
  [/monte da cabida/i, 39.669, -8.13, 38.44, -7.84],
  [/torre velha 3/i, 37.199, -8.588, 38.3, -7.9],
  // Lost minus signs, one swapped pair, and Abusir el-Meleq filed under Abusir near Saqqara.
  [/mayahak/i, 16.49, 88.91, 16.49, -88.91],
  [/sierra de cubitas/i, 21.562, 77.844, 21.562, -77.844],
  [/de la ?virgen/i, 21.148, 101.189, 21.148, -101.189],
  [/koksijde/i, 2.6466, 51.1105, 51.1105, 2.6466],
  [/abusir-el meleq/i, 29.9, 31.2, 29.25, 31.08],
  [/weyhe.?dreye/i, 55.319, 8.866, 52.99, 8.87],
  [/chauss.{1,4}saint.pierre/i, 47.47, 0.54, 47.47, -0.54],
  [/ch[eé]m[eé]r[eé]/i, 47.684, 1.105, 47.118, -1.915],
  // The community archive files this Primrose Grange burial under a Scottish cairn from the same study.
  [/^prs009.*midhowe/i, 59.157, -3.099, 54.2469, -8.5561, { site: 'Primrose Grange', country: 'Ireland' }],
  // AADR v66 moved these away from the site it names. Older releases and the studies agree on the place.
  [/nikolaevka.?2/i, 49.9667, 44.6667, 53.0188, 61.9737],
  [/shah tepe/i, 28.33, 56.87, 37.1492, 54.651],
  // One study of the North Caucasus was filed under places in central Russia, up to 1,200 km away.
  [/bratskiye 1-ye/i, 47.764, 41.45, 43.65, 44.88],
  [/zayukovo.?3/i, 53.316, 36.133, 43.61, 43.33],
  [/klin.?yar/i, 51.485, 39.219, 43.93, 42.7],
  [/krasnoselsk/i, 51.9813, 69.2065, 48.2409, 58.9436],
  [/butakty/i, 43.0686, 68.2489, 43.2025, 76.9817],
  [/tolsty.?mys/i, 54.9699, 90.7629, 58.966, 101.4889],
  [/tatarka/i, 56.0242, 92.7889, 55.197, 89.3029],
  [/maddalena di muccia/i, 45.1353, 11.7572, 43.075, 13.059],
  [/domah[aá]za/i, 48.1786, 20.1032, 47.5592, 20.7212],
  [/apc.?berekalya/i, 47.167, 19.833, 47.7962, 19.681],
  [/zvejnieki/i, 56.2833, 25.1333, 57.775, 25.229],
  // La Ventana Cave in the Sierra Tarahumara, not its namesake in Arizona.
  [/la ventana cave/i, 32.3534, -112.233, 27, -107.25, { country: 'Mexico' }],
  [/la ventana cave/i, 32.7942, -112.2446, 27, -107.25, { country: 'Mexico' }],
  // The archives moved the graves of the Grossgartach culture at Trebur to the village of that name.
  [/^tr\d+.*trebur/i, 49.144, 9.117, 49.928, 8.405, { site: 'Trebur' }],
  [/^trebur|^\S*tr\S* trebur/i, 49.144, 9.117, 49.928, 8.405, { site: 'Trebur' }],
  [/kretuonas/i, 55.808, 26.098, 55.26, 26.098],
  [/stora f[oö]rvar/i, 58.391, 15.046, 57.285, 17.971],
  [/stora bjers/i, 58.391, 15.046, 57.792, 18.538],
  [/la clape/i, 43.594, 3.9193, 43.1492, 3.0606],
  [/peschany.?4/i, 47.2196, 40.1986, 46.5355, 43.7177],
  [/malakula/i, -16.0739, 169.33, -16.0739, 167.4478],
  [/k[aá]polnadomb/i, 47.3537, 20.2631, 47.3537, 16.7947],
  [/^aszk/i, 46.691, 24.6709, 47.6324, 17.4833, { site: 'Árpás-Szérűskert', country: 'Hungary', group: 'Hungary_Hun-oEastAsia' }],
  [/^ps-\d/i, 34.0036, -119.7264, 34.9014, -120.6481, { site: 'Point Sal (California)' }],
  [/^ct-\d/i, 34.0036, -119.7264, 33.3833, -118.4167, { site: 'Santa Catalina Island (California)' }],
  // Sikora 2019 describes Ust'-Belaya on the Angara near Lake Baikal, not its namesake in Chukotka.
  [/^neo\d+ ust/i, 65.4852, 173.2858, 52.9169, 103.6572, r => ({ site: "Ust'-Belaya (Angara)", group: r.group.replace('Chukotka', 'UstBelaya') })],
  // RISE507 and RISE508 are one Altai skeleton, which v66 files under a German site.
  [/^rise507/i, 49.1425, 8.2193, 51.498, 85.97, r => ({ site: 'River Kuyum', country: 'Russia', group: 'Russia_Altai_EBA_Afanasievo', ids: [...r.ids, 'rise507508', 'rise507508merge'] })],
];

const siteErratum = (names, r) => SITE_ERRATA.find(([re, lat, lon]) => names.some(n => re.test(n)) && Math.abs(r.lat - lat) < 0.05 && Math.abs(r.lon - lon) < 0.05);

/** The right place for a corpus row that carries an archive's wrong position, or null. */
export function archivePlaceOf(row) {
  const tail = row.groupId.split('_');
  const fix = siteErratum([1, 2].map(n => `${tail.slice(-n).join('-')} ${row.site}`), row);
  if (!fix || typeof fix[5] === 'function') return null;
  return { lat: fix[3], lon: fix[4], site: fix[5]?.site ?? row.site, country: fix[5]?.country ?? row.country };
}

/** Dates with an extra digit, such as the start of the range of C4776 from Zongri. */
const DATE_TYPOS = new Map([[-24562, -2456]]);

/** Correct known site errors and date typos, and replace a median that falls outside its own published range. */
function correctRecord(raw) {
  const r = { ...raw, lo: DATE_TYPOS.get(raw.lo) ?? raw.lo, hi: DATE_TYPOS.get(raw.hi) ?? raw.hi };
  const fix = siteErratum([`${r.name} ${r.site}`], r);
  const lo = Math.min(r.lo, r.hi);
  const hi = Math.max(r.lo, r.hi);
  const outside = Number.isFinite(lo) && Number.isFinite(hi) && (r.date < lo - 1 || r.date > hi + 1);
  // The newest release gives six graves of this Wielbark cemetery, in use from about 1 to 220 CE, years BCE.
  if (r.date < 0 && /kowalewko/i.test(r.site) && r.dois.includes('10.1186/s13059-023-03013-9')) return { ...r, date: -r.date, lo: -hi, hi: -lo };
  // The Bronze Age of this Portuguese study, 1800 to 500 BCE, stands there without its minus sign, also for a Copper Age grave.
  if (r.lo === 500 && r.hi === 1800 && r.dois.includes('10.1186/s13059-025-03707-2')) return /_BA/.test(r.group) ? { ...r, date: -1150, lo: -1800, hi: -500 } : { ...r, dateDoubt: true };
  return { ...r, ...(fix ? { lat: fix[3], lon: fix[4], ...(typeof fix[5] === 'function' ? fix[5](r) : fix[5]) } : {}), ...(outside ? { date: (lo + hi) / 2, lo, hi } : {}) };
}

const num = v => (v === '' || v === undefined ? NaN : Number(v));

export function personIds(names) {
  return [...new Set(names.flatMap(idForms))].filter(isUsableId);
}

/**
 * Add AADR skeleton codes as identifiers only when a code belongs to exactly one person. Fragments
 * such as "Grave 12", "Shamanka-2", or an excavation year name a feature, a site, or a season. In some
 * studies the column is shifted and holds the sample name of somebody else, which proves nothing.
 */
function addUniqueSkeletonIds(records) {
  const owners = new Map();
  const named = new Map();
  for (const r of records) for (const name of r.names) named.set(name, named.has(name) && named.get(name) !== r.key ? '' : r.key);
  const shifted = new Set(records.filter(r => r.codes.some(c => named.has(c) && named.get(c) !== r.key)).flatMap(r => r.dois));
  for (const r of records) {
    if (r.dois.some(doi => shifted.has(doi))) r.codes = r.codes.filter(c => named.get(c) === r.key);
  }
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
        isUsableId(code) && owners.get(code).size === 1 && !code.startsWith('noinformation') &&
        !/^(?:grave|grab|burial|tomb|kurgan|mound|skeleton|individual|ind|sk|obj|object|pit)\d/.test(code) &&
        !(place.length >= 4 && code.replace(/\d+$/, '') === place),
    );
    r.ids = [...new Set([...r.ids, ...unique])];
  }
}

/**
 * Archives sometimes shorten "DA24_1" to "DA24". Accept the short form only when one sample in the
 * study has that stem: LP111_2 and LP111_8 are different people. An archive that lists both the short
 * and the long form means two people.
 */
function addUniqueStems(records) {
  const owners = new Map();
  const listed = new Set(records.flatMap(r => r.names.map(n => `${r.pkg}|${n}`)));
  for (const r of records) r.stems = r.stems.filter(stem => !listed.has(`${r.pkg}|${stem}`));
  for (const r of records) {
    for (const doi of r.dois) {
      for (const stem of r.stems) {
        const k = `${doi}|${stem}`;
        const set = owners.get(k) ?? new Set();
        set.add(r.names[0]);
        owners.set(k, set);
      }
    }
  }
  for (const r of records) {
    const unique = r.stems.filter(
      stem => isUsableId(stem) && r.dois.length > 0 && r.dois.every(doi => owners.get(`${doi}|${stem}`).size === 1),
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
    stems: stemForms([r.AADR_Individual_ID, r.AADR_Genetic_ID]),
    lat: num(r.Latitude), lon: num(r.Longitude), pkg: 'aadr', sex: r.Genetic_Sex, skeletons: [r.AADR_Skeletal_Code],
    codes: [
      r.AADR_Skeletal_Code, ...r.AADR_Skeletal_Code.split(/[;,|]/),
      // "CGG_2_015782 (TSU_3324, ...)" holds the library number that other studies use as the name.
      ...(r.AADR_Skeletal_Code.match(/CGG_\d_\d{6}/g) ?? []),
    ].map(canonicalId).filter(c => c.length >= 2),
    date: num(r.Date_BC_AD_Median), lo: num(r.Date_BC_AD_Start), hi: num(r.Date_BC_AD_Stop),
    dois: [cleanDoi(r.AADR_Publication_DOI)].filter(Boolean),
    country: r.AADR_Political_Entity, site: r.AADR_Locality, group: r.Group_Name,
    y: r.AADR_Y_Haplogroup_Terminal_Mutation || r.AADR_Y_Haplogroup_ISOGG, mt: r.AADR_mtDNA_Haplogroup,
    // "X69 (same individual as X129)"
    sameCode: canonicalId(/same individual as (\w+)/i.exec(r.AADR_Skeletal_Code)?.[1]),
    approved, rejected: !approved, same: statedDuplicates(r),
    // "C4778_2nd_kin" names the relative of somebody else.
    libraries: (r.AADR_Libraries ?? '').split(/[;,\s]+/).filter(l => l && !/kin/i.test(l)), isTwin: /\btwins?\b/i.test(r.AADR_Assessment_Warnings ?? ''),
    isDoubtful: /possible[ .]wrong[ .]bam/i.test(r.AADR_Assessment_Warnings ?? ''),
    // AADR has no context for this study and gives its hospital burials of 1195 to 1511 the years 1550 to 1900.
    isDirect: r.Date_Type === 'C14',
    dateDoubt: /^no information/i.test(r.AADR_Skeletal_Code) && /sciadv\.adi5903/.test(r.AADR_Publication_DOI),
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

/**
 * At Rákóczifalva an Avar cemetery lies over older graves. The authors name only the period of those, and AADR gives
 * them the Avar date of their neighbors. The years are the usual limits of these periods on the Hungarian plain.
 */
const OLDER_GRAVES = [[/LateSarmatian_or_Hun|LSarHun/, 'LateSarmatian_or_Hun', 350, 470], [/Sarmatian/, 'Sarmatian', 1, 450], [/Gepid/, 'Gepid', 450, 568]];
function periodOf(r, pkg) {
  const [, period, lo, hi] = (/2024_GnecchiRuscone/.test(pkg) && !r.Date_BC_AD_Start && OLDER_GRAVES.find(([re]) => re.test(`${r.Date_Note} ${r.Group_Name}`))) || [];
  return period ? { period, date: Math.round((lo + hi) / 2), lo, hi } : {};
}

function communityRecord(r, pkg, bib, oldCodes = new Map()) {
  const start = num(r.Date_BC_AD_Start);
  const stop = num(r.Date_BC_AD_Stop);
  const dois = (r.Publication ?? '').split(';').map(k => bib.get(k.trim())).filter(Boolean);
  const median = r.Date_BC_AD_Median ? num(r.Date_BC_AD_Median) : (start + stop) / 2;
  const group = r.Group_Name.split(';')[0];
  const human = !r.Species || /homo sapiens$/i.test(r.Species);
  const flagged = REJECT_LABEL_RE.test(`${r.Group_Name} ${r.Poseidon_ID} ${pkg}`) || !human;
  return {
    archive: 'community', key: `${pkg}:${r.Poseidon_ID}`, name: r.Poseidon_ID,
    ids: personIds([
      r.Poseidon_ID, r.Individual_ID, ...(r.Alternative_IDs ?? '').split(';'),
      // The 2018 Bell Beaker package gives AADR's number for a skeleton here, as with I5015 and I4131.
      /^I\d{4,6}$/.exec(r.Collection_ID ?? '')?.[0], /known there as (I\d{4,6})/.exec(r.Note ?? '')?.[1],
    ].filter(Boolean)),
    names: [r.Poseidon_ID, r.Individual_ID].flatMap(idForms),
    stems: stemForms([r.Poseidon_ID, r.Individual_ID]),
    lat: num(r.Latitude), lon: num(r.Longitude), codes: [canonicalId(r.Collection_ID)].filter(c => c.length >= 2), pkg, skeletons: [r.Collection_ID, ...(oldCodes.get(canonicalId(r.Poseidon_ID)) ?? [])].filter(Boolean),
    sex: r.Genetic_Sex,
    ...repairDates({ date: median, lo: start, hi: stop }, dois), ...periodOf(r, pkg), dois,
    country: r.Country, site: r.Site || r.Location, group, y: r.Y_Haplogroup, mt: r.MT_Haplogroup,
    approved: !flagged && Number(r.Nr_SNPs) >= MIN_COMMUNITY_SNPS, rejected: flagged, same: statedDuplicates(r),
    isCarbonCorrected: /corrected for fresh-?water reservoir/i.test(r.Date_Note ?? ''), isDirect: r.Date_Type === 'C14',
    isTwin: /twin/i.test(`${r.Relation_Type ?? ''} ${r.Relation_Note ?? ''} ${pkg}`),
  };
}

function plainName(value) {
  return String(value ?? '').trim()
    .replace(/\.[A-F]0\d{3}(?:\.TF\d+(?:\.\d+)*)?(?=[._]|$)/i, '')
    .replace(/[._]sorted[._]bam(?:[._].*)?$|[._]fixedh[a-z]*$/i, '')
    // "s19_" and "vik_" mark the study, not the skeleton: vik_stg020 is STG020.
    .replace(/^(?:s19|vik)_/i, '')
    // The 2025 steppe study processed older samples again, as in "I20190_IL25".
    .replace(/_IL25(?=[._]|$)/i, '')
    .replace(/[._](?:bam(?:[._][a-z]+)*|fixedheader|final(?:[._]provisional)?|lib|saag(?:[._]?alt)?|all[._]published)(?=\.|$)/i, '')
    .replace(/[._\s-](?:antiquity|suzdal|ss|st_a|tol_[ab]|all(?:[._]data)?|d|minus|plus|bespoke\w*)(?=\.|$)/i, '');
}

/** Sample IDs with and without the library and processing suffixes that archives append. */
function idForms(value) {
  return [String(value ?? '').trim(), stripLibAndProcSuffixes(plainName(value))].map(canonicalId);
}

/** Sample IDs without a final "_1", which may be a replicate number or part of the name. */
function stemForms(values) {
  return [...new Set(values.map(plainName).filter(v => /_\d(?=\.|$)/.test(v))
    .map(v => canonicalId(stripLibAndProcSuffixes(v.replace(/_\d(?=\.|$)/, '')))))];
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

const FEATURE_RE = /^(?:grave|grab|burial|tomb|kurgan|mound|skeleton|individual|ind|sk|obj|object|pit|site|specimen|skull|gr|k|no|n)\d/;
/** The parts of a skeleton code that identify a bone, not a grave number that every cemetery has. */
function boneCodes(r) {
  return new Set((r.skeletons ?? []).flatMap(text => {
    const whole = canonicalId(text);
    const parts = text.split(/[;,|()]/).map(canonicalId).filter(c => c.length >= 5 && /\d{2}/.test(c) && !FEATURE_RE.test(c));
    return isUsableId(whole) ? [`whole ${whole}`, ...parts] : parts;
  }));
}

/**
 * Join a skeleton that the archives renumbered. AADR once listed I6226 and later CHN004 for "Grave 35,
 * Burial 2, AT_105". Two numbers are one person when they share a code at one site, no release lists
 * both, and sex and maternal line agree. A code that fits a third person proves nothing.
 */
function linkRenumbered(records, find, parent) {
  const byCode = new Map();
  records.forEach((r, i) => {
    for (const code of boneCodes(r)) byCode.set(code, [...(byCode.get(code) ?? []), i]);
  });
  const releases = i => new Set(records.flatMap((r, j) => (find(j) === find(i) ? [r.pkg] : [])));
  for (const list of byCode.values()) {
    const near = list.filter(i => Math.hypot(records[i].lat - records[list[0]].lat, records[i].lon - records[list[0]].lon) <= 0.25);
    const roots = [...new Set(near.map(find))];
    if (roots.length !== 2) continue;
    const [a, b] = roots.map(root => near.filter(i => find(i) === root));
    const clash = a.some(i => b.some(j => {
      const [r, o] = [records[i], records[j]];
      return (/^[MF]$/.test(r.sex) && /^[MF]$/.test(o.sex) && r.sex !== o.sex) || maternalClash(r, o) || Math.abs(r.date - o.date) > 1000;
    }));
    if (clash) continue;
    const first = releases(a[0]);
    if ([...releases(b[0])].some(x => first.has(x))) continue;
    parent[find(b[0])] = find(a[0]);
  }
}

/**
 * Studies that list one skeleton under two spellings. The first sequenced earlier samples again: TU904_SX17
 * is SX17, and Aes22 is Aesch22. The second adds "-I" or "_LS25" to some names, as in UKR055-I.
 */
const RESPELLED = new Map([
  ['10.2144/btn-2020-0100', id => [id.replace(/^tu\d{3}(?=[a-z]+\d)/, '')].flatMap(x => [x, x.replace(/^aes(?=\d)/, 'aesch')])],
  ['10.1126/sciadv.adr0695', id => [id.replace(/^(ukr\d{3}[ab]*)(?:i|ls25)$/, '$1')]],
]);

/** The person a library was prepared from: S32545.Y1.E1.L1 belongs to I32545, GRG008.A0101 to GRG008, and NEO202 to itself. */
export function libraryOwner(library) {
  const own = /^S(\d{4,6})(?:\.|$)/.exec(library)?.[1];
  // "e1l1p1" and "Shigatse0.9k" name a batch or a group.
  const sample = /^([A-Za-z]{1,8}[-_]?\d{1,6}(?:\.?[A-Z])?)(?:\.[A-Z]\d{4}(?:\..*)?)?$/.exec(library.replace(/_merged$/i, ''))?.[1];
  return own ? `i${own}` : canonicalId(sample ?? '');
}
const libraryOwners = r => [...new Set((r.libraries ?? []).map(libraryOwner))].filter(Boolean);

/** Sex, maternal line, place, and date all allow two records to be one skeleton. */
const mayBeOne = (r, o) => !(/^[MF]$/.test(r.sex) && /^[MF]$/.test(o.sex) && r.sex !== o.sex) && !maternalClash(r, o) &&
  Math.hypot(r.lat - o.lat, r.lon - o.lon) <= 1.5 && !(Math.abs(r.date - o.date) > 1500);

/**
 * True when `p` holds a library that bears the name of `o`. At Raschoille Cave the column is shifted by one
 * line, so it proves nothing when `o` has libraries of its own, or when `p` lacks one with its own number and
 * the maternal lines cannot be compared.
 */
function holdsLibraryOf(p, o) {
  if (p.isTwin || o.isTwin || !mayBeOne(p, o)) return false;
  // AADR doubts that some files belong to their label, so another site then means another person.
  if (p.isDoubtful && Math.hypot(p.lat - o.lat, p.lon - o.lon) > 0.15) return false;
  const [mine, theirs] = [p.libraries ?? [], o.libraries ?? []];
  if (theirs.length > 0) return mine.some(l => theirs.includes(l));
  const numbers = p.ids.filter(id => /^i\d{4,6}$/.test(id));
  return numbers.length === 0 || mine.some(l => numbers.includes(libraryOwner(l))) || Boolean(p.mt && o.mt);
}

/** Join people who share a DNA library, or one whose library bears the other's name. */
function linkLibraries(records, byId, find, parent) {
  const everyone = () => {
    const groups = new Map();
    records.forEach((r, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), r]));
    const join = field => list => [...new Set(list.flatMap(r => r[field] ?? []))];
    return new Map([...groups].map(([root, list]) => [root, {
      ...list[0], ids: join('ids')(list), libraries: join('libraries')(list), isTwin: list.some(r => r.isTwin), isDoubtful: list.some(r => r.isDoubtful),
      sex: list.map(r => r.sex).find(x => /^[MF]$/.test(x)) ?? '', mt: list.map(r => r.mt).find(x => /^[A-Z]/.test(x ?? '')) ?? '',
      date: list.map(r => r.date).find(Number.isFinite) ?? NaN,
    }]));
  };
  const people = everyone();
  const byLibrary = new Map();
  for (const [root, p] of people) {
    const owners = libraryOwners(p).flatMap(id => byId.get(id) ?? []).map(find);
    const sharing = p.libraries.filter(l => l.length >= 5 && /\d{2}/.test(l)).flatMap(l => {
      if (!byLibrary.has(l)) byLibrary.set(l, root);
      return [byLibrary.get(l)];
    });
    for (const other of new Set([...owners, ...sharing])) {
      if (other !== root && people.has(other) && holdsLibraryOf(p, people.get(other))) parent[find(root)] = find(other);
    }
  }
}

/** Pairs of people of whom one holds a library that bears the other's name, at one place and date. */
export function sharedLibraries(people) {
  const byId = new Map();
  for (const p of people) for (const id of p.ids) byId.set(id, [...(byId.get(id) ?? []), p]);
  return people.flatMap(p => libraryOwners(p).flatMap(id => (byId.get(id) ?? []).filter(o => o !== p && holdsLibraryOf(p, o)).map(o => [p, o])));
}

/** Samples that an archive calls the same skeleton. "Identical" can also mean twins, who are two people. */
export function statedDuplicates(r) {
  const text = String(r.AADR_Assessment_Warnings ?? '').replace(/not[ .]detected[ .]as[ .]a[ .]duplicate[^;]*/gi, '');
  const named = [...text.matchAll(/(?:duplicate[ .]of|same[ .](?:individual|skeleton)[ .]as|identical[ .]to)[ .]([A-Z][A-Za-z]*[-_]?\d\w*)/gi)].map(m => m[1]);
  const degrees = String(r.Relation_Degree ?? '').split(';');
  const types = String(r.Relation_Type ?? '').split(';');
  const related = String(r.Relation_To ?? '').split(';').filter((_, i) => /^\s*identical\s*$/i.test(degrees[i] ?? '') && !/twin/i.test(types[i] ?? types[0] ?? ''));
  return personIds([...named, ...related]);
}

/**
 * Skeletons sampled twice under two names, which no archive field says. AADR `v66.p1` dropped the I67xx
 * numbers of the British series in favor of I30xx, with the same site, date, and coordinates. The Sint-Truiden
 * pairs share a grave number and coordinates. NEO65 and I20312 share a catalogue number and mtDNA.
 * The others share a bone or grave code, or are one skeleton under two spellings. Two studies of one cemetery
 * often number graves alike, so each pair was read by hand, and a shared grave alone is not enough.
 */
const SAMPLED_TWICE = [
  ['i6747', 'i3013'], ['i6751', 'i3074'], ['i6750', 'i3024'], ['i6762', 'i3064'], ['i6761', 'i3038'], ['i6746', 'i3010'],
  ['i6759', 'i3060'], ['i6755', 'i3059'], ['i6753', 'i3057'], ['i6767', 'i3016'], ['i6754', 'sb460a3'], ['neo65', 'i20312'],
  ['ukr090', 'ukr090i'], ['cao009', 'cao009013'], ['sij001', 'sa6002'], ['i20747', 'i11681'],
  ['nuf005', 'vik84005'], ['nuf001', 'vik84001'], ['grt036', 'vikgrt036'], ['e8cdv', 'e8cdvb'], ['e19cdv', 'e19cdvb'], ['uzz5054', 'uzz05054'], ['uzz4446', 'uzz04446'],
  ['kol6', 'kol006'], ['iam4iam5', 'iam4plus5'],
  ['neo68', 'i6847'], ['neo292', 'i1522'], ['bul001', 'i14037'], ['neo232', 'i1526'], ['suc004', 'r28'], ['ros3', 'ros003'], ['mur007', 'i8450'], ['mur017', 'i8455'], ['neo234', 'i1525'], ['neo539', 'mnn006'], ['nea2', 'i10433'],
  ['popovo2', 'i0963'], ['sua003', 'jk2720'], ['sua002', 'jk2716'], ['grg056', 'gln313'], ['neo961', 'avl001'], ['neo259', 'fra042'],
  ['ra44', 'snpra44'], ['ra45', 'snpra45'], ['ra62', 'snpra62'], ['ra63', 'snpra63'], ['goyetq37619', 'q37619'], ['rigney1', 'rigney1published'],
  // One archive merged two samples of a skeleton that another lists apart.
  ['prs006alldata', 'prs006011'], ['prs013alldata', 'prs013014'], ['vk347', 'vk348'], ['xan003007', 'xan003'], ['xan003007', 'xan007'],
  // Later releases redated these by more than 1,500 years.
  ['chaudardes1', 'chaudardes1publishedd'], ['goyetq531', 'goyetq531publishedd'], ['mom6', 'mom6'],
  // Shared radiocarbon numbers. The author's table and AADR differ by one line in sex and maternal line for these.
  ['ra42', 'snpra42'], ['ra57', 'snpra57'], ['ra58', 'snpra58'], ['ra61', 'snpra61'], ['ra64', 'snpra64'],
  // Kotias Klde 1, and a Blatterhohle skeleton whose bones carry several numbers.
  ['kk1', 'neo281'], ['bla45', 'i1565'],
  // AADR reads another maternal line from its merged file than the authors do from both samples.
  ['hid002', 'hid002a'],
  ['yak021', 'i15933'], ['keb1keb8', 'keb1plus8'], ['ra59furtwangler', 'snpra59'],
  // One burial at Peschanitsa. The dates of its two samples differ by more than 1,500 years.
  ['pes001', 'neo202'],
  ['frs002', 'i0996'], ['jbt019', 'i9056'], ['hohlefels1079', 'hohlefels79'], ['bir007', 'da17'], ['bir003', 'mj54'], ['per1150503', 'per503'],
  ['s10', 's10s13'], ['bur1', 'bur1bur4'], ['bur7', 'bur7bur9'], ['r37', 'r11115'],
  ['olv054', 'st2889'], ['olv071', 'st2043'], ['olv021', 'st0162'], ['olv050', 'st2954'], ['olv055', 'st3000'],
  ['olv038', 'st1054'], ['olv065', 'st2076'], ['olv072', 'st2354'], ['olv058', 'st2363'], ['olv067', 'st2364'], ['olv056', 'st3017'],
  // Graves 5, 7, 24, 28, and 33 of Rostovka. Both studies report the same sex and lineages.
  ['i32545', 'rot002'], ['i33398', 'rot003'], ['i25555', 'rot011'], ['i25558', 'rot013'], ['i32816', 'rot015'],
  // Grave 42 of Nalchik, and burials 91 and 94 of Murzikha.
  ['nck001', 'nalchik2023'], ['i11030', 'mur001'], ['i11842', 'mur002'],
  // Inventory numbers P7A 16312, 16365, and 16364 of Radovesice.
  ['i14985', 'cgg021737'], ['i17143', 'cgg021738'], ['i14984', 'cgg021736'],
  // One radiocarbon number at Gökhem, one skeleton number at Liangdao, and one find or grave number for the Danish and French pairs.
  ['gokhem7', 'fra105'], ['gokhem4', 'gok4'], ['tai001', 'ld1'], ['tai002', 'ld2'],
  ['vk582', 'cgg019201'], ['vk315', 'cgg106827'], ['vk296', 'cgg107518'], ['vk292', 'cgg106774'], ['vk362', 'cgg106782'], ['bft228', 'cgg022443'],
  // Monte da Cabida. The Portuguese study names the AADR numbers of these two itself.
  ['i7689', 'lp1133'], ['i7691', 'lp1135'],
  // Kurgan 13 of Ergeninskiy, grave 260 of Masłomęcz, tooth 3 of S'Orcu 'e Tueri, and the only burial at Mienakker.
  ['i3787', 'erg012'], ['pca0113', 'pl085'], ['orc005', 'i10554'], ['i12902', 's33742'], ['i12902', 'i33742'],
];

/** "U" and "U5" can be one person at two depths of sequencing, while "U4" and "U5" cannot. */
function maternalClash(a, b) {
  const [x, y] = [a, b].map(r => /^[A-Z]+\d*/.exec(r.mt ?? '')?.[0] ?? '');
  return !x.startsWith(y) && !y.startsWith(x);
}

/** Join samples that an archive states to be one skeleton, if place, date, sex, and maternal line allow it. */
function linkStatedDuplicates(records, byId, find, parent) {
  const clashes = (r, o) => (/^[MF]$/.test(r.sex) && /^[MF]$/.test(o.sex) && r.sex !== o.sex) || maternalClash(r, o);
  records.forEach((r, i) => {
    if (r.sameCode) {
      const j = records.findIndex(o => o !== r && o.dois[0] === r.dois[0] && canonicalId(o.skeletons[0].split(/[ (]/)[0]) === r.sameCode && Math.hypot(r.lat - o.lat, r.lon - o.lon) <= 0.25);
      if (j >= 0 && !clashes(r, records[j])) parent[find(i)] = find(j);
    }
    for (const j of (r.same ?? []).flatMap(id => byId.get(id) ?? [])) {
      const o = records[j];
      const clash = clashes(r, o);
      if (!clash && Math.hypot(r.lat - o.lat, r.lon - o.lon) <= 0.25 && !(Math.abs(r.date - o.date) > 1000)) parent[find(i)] = find(j);
    }
  });
  for (const [a, b] of SAMPLED_TWICE) {
    const [first, ...rest] = [a, b].flatMap(id => byId.get(id) ?? []);
    for (const j of rest) {
      const [r, o] = [records[j], records[first]];
      const deg = Math.hypot(r.lat - o.lat, r.lon - o.lon);
      // Two studies used "mur001". Without a place, only the date tells the two people apart.
      if (deg <= 1.5 || (Number.isNaN(deg) && !(Math.abs(r.date - o.date) > 1500))) parent[find(j)] = find(first);
    }
  }
}

/** A sample name without a digit, such as "Mota". The "=" marks that it only counts at its own site. */
function plainId(name) {
  const id = canonicalId(name.replace(/[._](?:realigned|published|new|final|provisional|snpad|mnt|d|sg|dg|ag)(?=[._]|$)/gi, ''));
  return id.length >= 2 ? [`=${id}`] : [];
}

/**
 * Give people whose names hold no digit an identifier. Two archives can list one person as "Bichon" and
 * under a number. That is assumed only for the single such name at a spot with a single other person of
 * that date, and never when one archive lists both.
 */
function nameTheUnnumbered(people) {
  const numbered = people.filter(p => p.ids.length > 0);
  const out = [...numbered];
  const unnumbered = people.filter(p => p.ids.length === 0);
  const isHere = (p, q) => Math.hypot(p.lat - q.lat, p.lon - q.lon) <= 0.1 && Math.abs(p.date - q.date) <= 1500;
  for (const p of unnumbered) {
    const ids = plainId(p.name);
    const here = numbered.filter(q => isHere(p, q));
    const isAlone = unnumbered.every(q => q === p || !isHere(p, q)) && here.length === 1 && !here[0].archives.some(a => p.archives.includes(a));
    const known = out.find(q => q.ids[0] === ids[0] && Math.hypot(p.lat - q.lat, p.lon - q.lon) <= 0.3);
    const same = known ?? (isAlone ? here[0] : null);
    if (same) {
      same.ids = [...new Set([...same.ids, ...ids])];
      same.dois = [...new Set([...same.dois, ...p.dois])];
    } else if (ids.length > 0) out.push({ ...p, ids });
  }
  return out;
}

const MAX_CARBON_SHIFT_YEARS = 800;
/**
 * The date of a person. A radiocarbon date beats one from context. Old carbon from fish makes bones look too old, and one study corrected its dates for that
 * after AADR took them over. A shift the other way, or a larger one, points to a mix-up of samples.
 */
function dateOf(best, list) {
  const older = list.find(r => r.period);
  if (older) return { period: older.period, date: older.date, lo: older.lo, hi: older.hi, isDirect: false, dateDoubt: false };
  const fixed = list.find(r => r.isCarbonCorrected && r.date > best.date && r.date - best.date <= MAX_CARBON_SHIFT_YEARS);
  const chosen = fixed ?? (best.isDirect ? null : list.find(r => r.isDirect && Number.isFinite(r.date) && Number.isFinite(r.lo)));
  return chosen ? { date: chosen.date, lo: chosen.lo, hi: chosen.hi, isDirect: true, dateDoubt: false } : {};
}

/** Grave, bone, and collection codes of a person, as far as they hold a number. A dated bone can have several. */
function codesOf(texts) {
  const parts = texts.flatMap(text => {
    const plain = String(text ?? '').replace(/no information/gi, '');
    return [...plain.split(/[;,|()]/), ...plain.split(/[\s;,|()]+/).filter(word => /\d{3}/.test(word))];
  });
  return [...new Set(parts.map(plainCode))].filter(code => /\d/.test(code) && code.length >= 2 && code.length <= 16);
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
    // One study never reuses a sample name, so an archive slip in the place or the date must not split a
    // person. Both at once mean two people, and a dataset is not a study.
    const studies = r.dois.filter(doi => !DATASET_DOIS.has(doi));
    const studyNames = studies.flatMap(doi => [...new Set(r.names)].filter(n => n.length >= 2).map(n => `${doi}|${n}`));
    for (const key of [r.key, ...studyNames]) {
      const o = records[byKey.get(key)];
      if (!o) byKey.set(key, i);
      else if (r.key === o.key || !(Math.hypot(r.lat - o.lat, r.lon - o.lon) > 1.5) || !(Math.abs(r.date - o.date) > 1500)) parent[find(i)] = find(byKey.get(key));
    }
    for (const id of r.ids) {
      const list = byId.get(id) ?? [];
      for (const j of list) {
        const o = records[j];
        // AADR individual numbers are unique worldwide, so a site error must not split one person.
        const apart = (!/^i\d{4,6}$/.test(id) && Math.hypot(r.lat - o.lat, r.lon - o.lon) > 1.5) || Math.abs(r.date - o.date) > 1500;
        if (!apart) parent[find(i)] = find(j);
      }
      list.push(i);
      byId.set(id, list);
    }
  });
  linkBySkeletonCode(records, find, parent);
  linkStatedDuplicates(records, byId, find, parent);
  linkLibraries(records, byId, find, parent);
  linkRenumbered(records, find, parent);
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
      ...dateOf(best, list),
      codes: codesOf(list.flatMap(r => r.skeletons ?? [])),
      archives: [...new Set(list.map(r => r.pkg))],
      aadr: [...new Set(list.filter(r => r.archive === 'aadr').map(r => r.name.toLowerCase()))],
      // "Villabruna" stays a name of its person when another archive adds a number.
      ids: [...new Set([...best.ids, ...list.flatMap(r => r.ids), ...(list.some(r => r.ids.length > 0) ? list.filter(r => !/\d/.test(r.name)).flatMap(r => plainId(r.name)) : [])])],
      libraries: [...new Set(list.flatMap(r => r.libraries ?? []))], isTwin: list.some(r => r.isTwin), isDoubtful: list.some(r => r.isDoubtful),
      dois: [...new Set([...best.dois, ...list.flatMap(r => r.dois)])],
      // Community packages come from the study authors, so their site name wins when both exist.
      site: list.find(r => r.archive === 'community' && r.site)?.site ?? pick('site'),
      // An archive may give a region where another names the site, so keep both for reading labels.
      places: [...new Set(list.map(r => firstPlaceName(r.site)).filter(Boolean))],
      country: pick('country'), y: pick('y'), mt: pick('mt'),
      sex: [best, ...list].map(r => r.sex).find(sex => /^[MF]$/.test(sex)) ?? best.sex,
      approved: list.some(r => r.approved) && !list.some(r => r.rejected && r.archive === 'aadr'),
    };
  });
  // A row can name a library that no archive lists as a person. "S30303" stays a library number, because
  // another skeleton can be I30303.
  const listed = new Set(people.flatMap(p => p.ids));
  for (const p of people) p.ids = [...new Set([...p.ids, ...libraryOwners(p).filter(id => !listed.has(id)).map(id => id.replace(/^i(?=\d)/, 's'))])];
  return flagPossibleTwins(nameTheUnnumbered(people));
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

/**
 * AADR numbers that hold samples of several people, as I12365 does for a brother and a sister. Their sex or maternal
 * line differs, and the archive's own merged data came out contaminated.
 */
const MIXED_NUMBERS = new Set(['YCH017', 'C390', 'I12365', 'LEO056', 'UGU002']);

/** The newest release swapped the names of twin sisters buried at Kaba-Dögös (KD-29) and Orosháza (OBH-52). */
const RENAMED = new Map([['KD-29', 'OBH-52'], ['KD-29_OBH-52_twins', 'KD-29']]);

/** Give every sample of a mixed number its own name, and leave out records that merge several of them. */
export function splitMixedNumbers(rows) {
  return rows.flatMap(r => {
    const name = RENAMED.get(r.AADR_Individual_ID);
    if (name) return [{ ...r, AADR_Individual_ID: name, AADR_Genetic_ID: name, AADR_Libraries: '' }];
    if (!MIXED_NUMBERS.has(r.AADR_Individual_ID)) return [r];
    const series = canonicalId(r.AADR_Individual_ID).replace(/\d.*$/, '');
    const libraries = [...new Set((r.AADR_Libraries ?? '').split(/[;,\s]+/).map(libraryOwner).filter(Boolean))];
    if (libraries.length > 1) return [];
    // Some libraries have a number of another kind, and then the skeleton code is the sample name.
    const own = [libraries[0] ?? '', canonicalId(r.AADR_Skeletal_Code)].find(id => new RegExp(`^${series}\\d+$`).test(id));
    return own ? [{ ...r, AADR_Individual_ID: own.toUpperCase(), AADR_Genetic_ID: own.toUpperCase() }] : [r];
  });
}

/** Other names that an older AADR release gives a sample: "Alternative_IDs", or "dup.X" in the group name. */
export function olderNames(r) {
  const stated = [...(r.Group_Name ?? '').matchAll(/(?<!or[._])dup\.([A-Za-z]+[-_]?\d[\w-]*?)(?=[._;]|$)/g)].map(m => m[1]);
  return personIds([...(r.Alternative_IDs ?? '').split(/[;,]/), ...stated]);
}

/** Take a missing place or date from an older AADR release, when the rest agrees. */
function fillFromOlder(r, old) {
  if (!old) return;
  const isPlaced = Number.isFinite(r.lat);
  const isDated = Number.isFinite(r.date);
  if (isPlaced && Math.hypot(r.lat - old.lat, r.lon - old.lon) > 1.5) return;
  if (isDated && Math.abs(r.date - old.date) > 500) return;
  if (!isPlaced) Object.assign(r, { lat: old.lat, lon: old.lon, site: r.site || old.site });
  if (!isDated) Object.assign(r, { date: old.date, lo: old.lo, hi: old.hi });
}

/** Give records the names that older releases connect with them. Names that belong to another record make a link. */
function addOlderNames(records, older) {
  const byId = new Map();
  records.forEach(r => r.ids.forEach(id => byId.set(id, [...(byId.get(id) ?? []), r])));
  const at = (id, o) => (byId.get(id) ?? []).filter(r => !(Math.hypot(r.lat - o.lat, r.lon - o.lon) > 0.25));
  for (const o of older) {
    const own = o.ids.flatMap(id => at(id, o));
    const named = o.names.flatMap(id => at(id, o));
    for (const r of own) r.same = [...new Set([...(r.same ?? []), ...o.names])];
    if (own.length === 0) for (const r of named) r.ids = [...new Set([...r.ids, ...o.ids])];
    const missing = o.names.filter(id => !byId.has(id));
    for (const r of own) r.ids = [...new Set([...r.ids, ...missing])];
  }
}

export function loadArchivePeople(archivesDir) {
  const records = [];
  // Older AADR releases are read only for the bone behind a number that the newest release dropped, and for other names.
  const oldCodes = new Map();
  const older = [];
  const oldFacts = new Map();
  for (const file of findFiles(path.join(archivesDir, 'aadr-archive'), '.janno')) {
    if (AADR_PACKAGES.includes(path.basename(file, '.janno'))) continue;
    for (const r of readTable(file)) {
      const code = r.AADR_Skeletal_Code || r.Collection_ID;
      const id = canonicalId(r.Poseidon_ID);
      if (code) oldCodes.set(id, [...new Set([...(oldCodes.get(id) ?? []), code])]);
      const known = { lat: num(r.Latitude), lon: num(r.Longitude), date: num(r.Date_BC_AD_Median), lo: num(r.Date_BC_AD_Start), hi: num(r.Date_BC_AD_Stop), site: r.Site || r.Location };
      if (!Number.isFinite(known.date)) known.date = (known.lo + known.hi) / 2;
      oldFacts.set(id, known);
      const names = olderNames(r);
      if (names.length > 0) older.push({ ids: personIds([r.Poseidon_ID]), names, lat: num(r.Latitude), lon: num(r.Longitude) });
    }
  }
  // NEO184 is library CGG_2_017427 in an older release only.
  const withLibraries = r => ({ ...r, codes: [...r.codes, ...(oldCodes.get(canonicalId(r.name)) ?? []).flatMap(c => c.match(/CGG_\d_\d{6}/g) ?? []).map(canonicalId)] });
  for (const pkg of AADR_PACKAGES) {
    const rows = readTable(path.join(archivesDir, 'aadr-archive', pkg, `${pkg}.janno`)).filter(r => r.Date_Type && r.Date_Type !== 'modern');
    for (const r of splitMixedNumbers(rows)) records.push(withLibraries(aadrRecord(r)));
  }
  for (const archive of ['community-archive', 'minotaur-archive']) {
    for (const file of findFiles(path.join(archivesDir, archive), '.janno')) {
      const dois = bibDois(path.dirname(file));
      const pkg = path.basename(file, '.janno');
      for (const r of readTable(file)) {
        // A burial without a date still has a name, a place, and a grave.
        if (r.Date_Type !== 'modern') records.push(communityRecord(r, pkg, dois, oldCodes));
      }
    }
  }
  // Neanderthals and Denisovans are not in the corpus. Their short names, such as "Altai" or "Goyet", are places.
  for (const r of records) fillFromOlder(r, r.names.map(name => oldFacts.get(name)).find(Boolean));
  addOlderNames(records, older);
  return mergePeople(prepareRecords(records.filter(r => !WITHDRAWN_RE.test(r.name) && !ARCHAIC_RE.test(`${r.group} ${r.name}`))));
}

/** Correct known errors and add the identifiers that are only safe when they are unique. */
export function prepareRecords(records) {
  const fixed = records.map(correctRecord);
  for (const r of fixed) {
    for (const spell of r.dois.map(doi => RESPELLED.get(doi)).filter(Boolean)) r.ids = [...new Set([...r.ids, ...r.ids.flatMap(spell)])];
  }
  addUniqueSkeletonIds(fixed.filter(r => r.archive === 'aadr'));
  addUniqueStems(fixed);
  return fixed;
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
      p.dois.join(','), [...new Set([firstPlaceName(p.site), ...(p.places ?? [])])].join('|'),
      // A bone dated by radiocarbon outweighs the period in a group name.
      p.dateDoubt || (!p.isDirect && labelConflictsWithDate(p.group, p.date)) ? 'date?' : '', p.codes.filter(code => !p.ids.includes(code)).join(','),
    ].join('\t').trimEnd())
    .sort();
  return [
    '# Ancient individuals in the Poseidon archives. Generated by scripts/build-m89-archive-ledger.mjs.',
    ...commits.map(([name, sha]) => `# ${name} ${sha}`),
    '# ids\tlat\tlon\tdate\tdate_min\tdate_max\tdois\tplaces\tdate? when the group name contradicts an indirect date or the archive has no record for it\tgrave and collection codes',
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
  const joined = people.filter(p => p.aadr.length > 2);
  if (joined.length > 0) throw new Error(`People joined from more than two AADR individuals: ${joined.map(p => p.aadr.join('+')).join(', ')}`);
  const twice = sharedLibraries(people);
  if (twice.length > 0) throw new Error(`People listed twice under one library: ${twice.map(pair => pair.map(p => p.ids[0]).join('+')).join(', ')}`);
  writeFileSync(LEDGER_PATH, formatLedger(people, commits), 'utf8');
  const approved = people.filter(p => p.approved && p.dois.length > 0).length;
  const possible = people.filter(p => p.possibleTwin).length;
  console.log(`[archive-ledger] ${people.length} ancient individuals, ${approved} pass quality and DOI checks, ${possible} may be second records of somebody listed`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
