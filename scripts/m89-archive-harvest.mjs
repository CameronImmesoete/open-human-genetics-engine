/**
 * Turn archive individuals that no corpus row represents into Track B metadata pins. Track B rows
 * carry `coords: null`: the archives publish genotypes and context, never calibrated 25D vectors.
 * Every rejected person is counted under a named reason so nothing disappears silently.
 */

import { AADR_DESCRIPTOR_DOI, foldPlace, pinsAgainstRecord } from './m89-archive-reconcile.mjs';
import { normSiteBase } from './m89-dedup-helpers.mjs';
import { groupStem } from './m89-pool-overlap.mjs';

/** Crossref-verified records for studies that enter the M89 citation table with this harvest. */
export const ARCHIVE_CITATIONS = Object.freeze([
  ['10.1016/j.jasrep.2025.105559', 'Silva et al.', 2026, 'Genetic and historical perspectives on the early medieval inhumations from the Menga dolmen, Antequera (Spain)', 'Journal of Archaeological Science: Reports'],
  ['10.1038/jhg.2016.110', 'Kanzawa-Kiriyama et al.', 2016, 'A partial nuclear genome of the Jomons who lived 3000 years ago in Fukushima, Japan', 'Journal of Human Genetics'],
  ['10.1038/s41586-023-06965-x', 'Majander et al.', 2024, 'Redefining the treponemal history through pre-Columbian genomes from Brazil', 'Nature'],
  ['10.1038/s41586-026-11198-9', 'McColl et al.', 2026, 'Tracing the spread of Celtic languages using ancient genomics', 'Nature'],
  ['10.3389/fgene.2026.1864752', 'Stamov et al.', 2026, 'Paleogenomic evidence for genetic heterogeneity and prior admixture in Gothic-associated communities of late antique Bulgaria', 'Frontiers in Genetics'],
  ['10.1038/s41598-019-56029-2', 'Nikitin et al.', 2019, 'Interactions between earliest Linearbandkeramik farmers and central European hunter gatherers at the dawn of European Neolithization', 'Scientific Reports'],
]);

const COUNTRY_NAMES = Object.freeze({
  USA: 'United States',
  'Great Britain': 'United Kingdom',
  'United Kingdom of Great Britain and Northern Ireland': 'United Kingdom',
  'Russian Federation': 'Russia',
  Crimea: 'Ukraine',
  'Czech Republic': 'Czechia',
  'Republic of Korea': 'South Korea',
  'Canary Islands': 'Spain',
  'St.Lucia': 'Saint Lucia',
  'Bosnia-Herzegovina': 'Bosnia and Herzegovina',
});
const MAX_DATE_SPAN_YEARS = 1500;
const MAX_NEIGHBOR_DEG = 12;
const EPOCHS = [
  ['prehistoric', -100000, -3001], ['copper_bronze', -3000, -801], ['iron_age', -800, 249],
  ['migration', 250, 849], ['medieval', 850, 1499], ['early_modern', 1500, 1850],
];

/** Period names that cannot predate the given year. "PreImperialRoman" means the pre-Roman Iron Age. */
const LABEL_NOT_BEFORE = [
  [/viking|medieval|germanic|migration|avar|merovingian|islamic/i, 200],
  [/(?<!preimperial)(?<!pre)roman(?!ia)/i, -550],
  [/late_?antiquity/i, 0],
  [/ottoman|earlymodern|postmedieval/i, 1200],
  [/yamnaya/i, -3500],
];

/** Period names that cannot postdate the given year. */
const LABEL_NOT_AFTER = [
  [/(?:^|_)PPN[A-C]?(?=_|$)/, -6600],
  [/(?:^|_)(?:EN|MN|LN|N)(?=_|$)|mesolithic|paleolithic|epigravettian/i, -500],
];

const clean = v => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const slug = v => clean(v).replace(/[\s/;,]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

function sampleSlug(name) {
  return slug(name).toLowerCase()
    .replace(/\.(?:ag|sg|dg|tw|ho|aa|ec|sdg|wga)\b.*$/, '')
    .replace(/[._-][a-f]0\d{3}(?:\.tf.*)?$/, '')
    .replace(/(?:_mnt|_ss|_published)+$/, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function nearest(rows, person, accept) {
  let best = null;
  let bestDeg = Infinity;
  for (const r of rows) {
    if (!accept(r)) continue;
    const deg = Math.hypot(r.lat - person.lat, r.lon - person.lon);
    if (deg < bestDeg) {
      best = r;
      bestDeg = deg;
    }
  }
  return { row: best, deg: bestDeg };
}

/** True when a label states a period or a BP age that the calendar date contradicts. */
export function labelConflictsWithDate(label, date) {
  if (LABEL_NOT_BEFORE.some(([re, year]) => re.test(label) && date < year)) return true;
  if (LABEL_NOT_AFTER.some(([re, year]) => re.test(label) && date > year)) return true;
  const bp = /(?<![A-Za-z0-9])(\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(label);
  return Boolean(bp && Number(bp[1]) <= 6000 && Math.abs(date - (1950 - Number(bp[1]))) > 500);
}

const standardDisplay = r => (r.site === r.country ? `${r.country} ${r.groupId}` : `${r.country} ${r.site} ${r.groupId}`);

/** Reuse the corpus's own name for a site it already has, else the plain place name. */
function siteLabel(rawSite, person, neighbors, fallback) {
  const site = clean(rawSite);
  const base = normSiteBase(site);
  const known = neighbors.find(
    r => Math.abs(r.lat - person.lat) <= 0.05 && Math.abs(r.lon - person.lon) <= 0.05 && normSiteBase(r.site) === base,
  );
  return known?.site ?? (clean(site.split('(')[0]).replace(/_+$/, '').slice(0, 80) || fallback);
}

/**
 * Pins that cite only the AADR data descriptor borrow a generic citation and often a regional
 * midpoint, and some cite a study that did not publish them. When such a pin names an archive person,
 * give it that person's study, site, and date.
 * Any other named pin takes the published site or date when its own contradicts the record.
 */
export function adoptArchiveContext(personByPin, people, corpusRows, citedDois) {
  const byId = new Map(people.map(p => [p.ids[0], p]));
  const against = new Map(pinsAgainstRecord(personByPin).map(x => [x.pin, x]));
  const byCountry = Map.groupBy(corpusRows.filter(r => r.epoch !== 'modern'), r => r.country);
  const counts = { citation: 0, location: 0, date: 0 };
  for (const [pin, person] of personByPin) {
    const issue = against.get(pin);
    const source = byId.get(person.ids[0]);
    // Short sample names recur between studies, so a citation changes only when place and date agree.
    const agrees = source && Math.hypot(source.lat - pin.lat, source.lon - pin.lon) <= 1 && Math.abs(source.date - pin.dateMeanCe) <= 300;
    const isMiscited = pin.primaryDoi === AADR_DESCRIPTOR_DOI || (agrees && !source.dois.includes(pin.primaryDoi));
    const doi = isMiscited && source?.dois.find(d => d !== AADR_DESCRIPTOR_DOI && citedDois.has(d));
    if (!source || (!doi && !issue)) continue;
    const showsPlace = pin.display === standardDisplay(pin);
    if (doi) {
      pin.primaryDoi = doi;
      pin.dois = [doi];
      counts.citation++;
    }
    const country = COUNTRY_NAMES[source.country] ?? source.country;
    const placed = Number.isFinite(source.lat) && Number.isFinite(source.lon) && !(source.lat === 0 && source.lon === 0);
    if (placed && (doi || issue.place) && Math.hypot(source.lat - pin.lat, source.lon - pin.lon) > 0.1) {
      const neighbor = nearest(byCountry.get(country) ?? [], source, r => r !== pin);
      if (neighbor.deg <= MAX_NEIGHBOR_DEG) {
        Object.assign(pin, {
          lat: Number(source.lat.toFixed(4)), lon: Number(source.lon.toFixed(4)), country,
          site: siteLabel(source.site, source, byCountry.get(country), country), worldScope: neighbor.row.worldScope,
        });
        if (showsPlace) pin.display = standardDisplay(pin);
        counts.location++;
      }
    }
    const date = Math.round(source.date);
    const epoch = EPOCHS.find(([, lo, hi]) => date >= lo && date <= hi)?.[0];
    const redate = issue?.date || (doi && Math.abs(date - pin.dateMeanCe) > 100 && !labelConflictsWithDate(pin.groupId, date));
    if (epoch && redate && !labelConflictsWithDate(source.group, date)) {
      const groupId = pin.groupId.replace(/_p\d{1,5}B?CE(?=_|$)/i, '');
      Object.assign(pin, {
        epoch, dateMeanCe: date, display: pin.display.replace(pin.groupId, () => groupId), groupId,
        cal14cMinCe: Number.isFinite(source.lo) ? Math.round(Math.min(source.lo, date)) : date,
        cal14cMaxCe: Number.isFinite(source.hi) ? Math.round(Math.max(source.hi, date)) : date,
      });
      counts.date++;
    }
  }
  return counts;
}

/** Published studies that only the group label identifies, or that an earlier build confused with another one. */
const LABEL_STUDIES = Object.freeze([
  { doi: '10.1016/j.cell.2026.09.052', label: /^Spain_(?:Cordoba_Lucena|Girona_Pla_de_l'Horta)_/ },
  // The archives list the nine people of this average under the 2019 study.
  { doi: '10.1126/science.aav4040', label: /^Spain_Girona_Pla_de_lHorta_LateAntiquity_/, insteadOf: '10.1016/j.cell.2026.09.052' },
  { doi: '10.3389/fgene.2026.1864752', label: /^Bulgaria_(?:AquaeCalidae|AulKhanOmurtag)_/ },
  { doi: '10.1038/s42003-025-09194-2', label: /^Italy_Calabria_GrottaDellaMonaca_/ },
  { doi: '10.1186/s13059-025-03707-2', label: /^Portugal_Centro_(?:LateMedieval|EarlyModern)_/ },
  // "VLBA" is Valencina near Seville. The build read it as a Rhine-Meuse sample.
  { doi: '10.1126/sciadv.abi7038', label: /^Olalde2026_Rhine_(?=VLBA)/, insteadOf: '10.1038/s41586-026-10111-8', name: 'Spain_SW_Iberia_C_', site: 'PP4-Montelirio (Valencina de la Concepción)' },
]);

/** Give rows the study that their group label identifies, when they cite only the AADR data descriptor or a wrong study. */
export function adoptLabelCitation(rows) {
  let count = 0;
  for (const row of rows) {
    const study = LABEL_STUDIES.find(s => s.label.test(row.groupId) && [AADR_DESCRIPTOR_DOI, s.insteadOf].includes(row.primaryDoi));
    if (!study) continue;
    const showsPlace = row.display === standardDisplay(row);
    Object.assign(row, { primaryDoi: study.doi, dois: [study.doi], site: study.site ?? row.site, groupId: study.name ? row.groupId.replace(study.label, study.name) : row.groupId });
    if (showsPlace) row.display = standardDisplay(row);
    count++;
  }
  return count;
}

const outside = (lat, lon) => r => Math.hypot(r.lat - lat, r.lon - lon) > 0.8;

/**
 * Rows that an earlier build placed by matching part of a word, or by a culture named after a village.
 * Positions come from the archives, except the islands and Lower Austria. Those are area midpoints, so a
 * row that already has a place in the area keeps it.
 */
const PLACE_ERRATA = Object.freeze([
  [/^Spain_Cordoba_Lucena/, { country: 'Spain', site: 'Lucena (Andalusia, Córdoba)', lat: 37.41, lon: -4.48, worldScope: 'europe' }],
  [/^Austria_Lower_Unetice/, { country: 'Austria', site: 'Lower Austria', lat: 48.55, lon: 16.65, worldScope: 'europe' }, outside(48.55, 16.65)],
  [/^Poland_GreaterPoland_LekiMale/, { country: 'Poland', site: 'Łęki Małe', lat: 52.143, lon: 16.538, worldScope: 'europe' }],
  [/^Czechia_EBA_Unetice_Classic/, { country: 'Czechia', site: 'Unetice', lat: 50.153, lon: 14.353, worldScope: 'europe' }],
  [/^Denmark_Baltic_Bornholm/, { country: 'Denmark', site: 'Bornholm', lat: 55.1, lon: 14.9, worldScope: 'europe' }, outside(55.1, 14.9)],
  [/^Sweden_Baltic_Oland/, { country: 'Sweden', site: 'Öland', lat: 56.7, lon: 16.6, worldScope: 'europe' }, outside(56.7, 16.6)],
  [/^Finland_IA_Kaldamaki/, { country: 'Finland', site: 'Kaldamäki', lat: 63.151, lon: 22.178, worldScope: 'europe' }],
  [/^Belgium_.*Pommeroeul$/, { country: 'Belgium', site: 'Pommeroeul', lat: 50.461, lon: 3.712, worldScope: 'europe' }],
  [/^Ireland_Megalithic_prs/, { country: 'Ireland', site: 'Primrose Grange', lat: 54.2469, lon: -8.5561, worldScope: 'europe' }],
  [/^Mongolia_LN_Erdenemandal/, { country: 'Mongolia', site: 'Erdenemandal', lat: 48.5147, lon: 101.3077, worldScope: 'east_asia' }],
  [/^China_Fujian_LN_Tanshishan/, { country: 'China', site: 'Tanshishan', lat: 26.2, lon: 119.1, worldScope: 'east_asia' }],
  [/^Bulgaria_AquaeCalidae/, { site: 'Aquae Calidae' }],
  [/^Denmark_Baltic_Zealand/, { country: 'Denmark', site: 'Zealand', lat: 55.5, lon: 11.8, worldScope: 'europe' }, outside(55.5, 11.8)],
  [/^Finland_.*Levanluhta/, { country: 'Finland', site: 'Levänluhta', lat: 62.95, lon: 22.41, worldScope: 'europe' }],
  [/^Sweden_.*Gotland_\(Baltic/, { country: 'Sweden', site: 'Gotland', lat: 57.5, lon: 18.5, worldScope: 'europe' }, outside(57.5, 18.5)],
  [/^China_Fujian_N_Qihe/, { country: 'China', site: 'Qihe', lat: 25.4, lon: 117.6, worldScope: 'east_asia' }],
  [/^MD_/, { country: 'Greenland' }, r => r.country === 'United Kingdom' && r.lon < -40],
  [/^LaVentanaCave_/, { country: 'United States' }],
  [/^Spain_Girona_Pla_de_l'?Horta/, { country: 'Spain', site: "Pla de l'Horta", lat: 42.0166, lon: 2.8149, worldScope: 'europe' }],
  [/^Netherlands_.*_Valkenburg(?:_|$)/, { country: 'Netherlands', site: 'Valkenburg Marktveld', lat: 52.1744, lon: 4.437, worldScope: 'europe' }, outside(52.1744, 4.437)],
  [/^Italy_Calabria_GrottaDellaMonaca/, { country: 'Italy', site: 'Grotta della Monaca', lat: 39.62, lon: 16.01, worldScope: 'europe' }],
  [/^Portugal_Centro_LateMedieval/, { country: 'Portugal', site: 'Santarém - Rua dos Barcos', lat: 39.23, lon: -8.69, worldScope: 'europe' }],
  [/^Portugal_Centro_EarlyModern/, { country: 'Portugal', site: 'Castelo de Montemor o Velho', lat: 40.176, lon: -8.683, worldScope: 'europe' }],
  // Dated by the study from animal bones, because the human dates carry old carbon from fish.
  [/^Russia_Samara_Ekaterinovka_Meso/, { dateMeanCe: -4750, cal14cMinCe: -5050, cal14cMaxCe: -4450 }],
  [/^Jordan_LBA/, { site: "Baq'ah", lat: 32.08, lon: 35.83 }, r => Math.abs(r.lat - 32.133) < 0.01 && Math.abs(r.lon - 35.561) < 0.01],
]);

export function correctPlaces(rows) {
  let count = 0;
  for (const row of rows) {
    const fix = PLACE_ERRATA.find(([re, , applies]) => re.test(row.groupId) && (!applies || applies(row)))?.[1];
    if (!fix || row.epoch === 'modern') continue;
    const showsPlace = row.display === standardDisplay(row);
    Object.assign(row, fix);
    if (showsPlace) row.display = standardDisplay(row);
    count++;
  }
  return count;
}

/** A dropped site average often cites the study that its own pins lack, so pins of that group take it. */
export function adoptPoolCitation(changes) {
  let count = 0;
  for (const { row: pool, reason, pins } of changes) {
    if (reason !== 'named-overlap' || pool.primaryDoi === AADR_DESCRIPTOR_DOI) continue;
    const stem = groupStem(pool.groupId);
    for (const pin of pins) {
      if (pin.primaryDoi !== AADR_DESCRIPTOR_DOI || !pin.groupId.startsWith(stem)) continue;
      Object.assign(pin, { primaryDoi: pool.primaryDoi, dois: [pool.primaryDoi] });
      count++;
    }
  }
  return count;
}

export function harvestArchivePins(people, corpusRows, claimedIds) {
  const ancient = corpusRows.filter(r => r.epoch !== 'modern');
  const byCountry = Map.groupBy(ancient, r => r.country);
  const pinsWithoutPerson = ancient.filter(r => r.n === 1 && !claimedIds.pins.has(r));
  const pins = [];
  const rejected = {};
  const reject = reason => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  for (const p of people) {
    if (!claimedIds.unrepresented.has(p.ids[0])) continue;
    const doi = p.dois.find(d => d !== AADR_DESCRIPTOR_DOI && d !== '10.7910/dvn/ffidcw');
    const country = COUNTRY_NAMES[p.country] ?? p.country;
    const date = Math.round(p.date);
    const epoch = EPOCHS.find(([, lo, hi]) => date >= lo && date <= hi)?.[0];
    const lo = Number.isFinite(p.lo) ? Math.round(Math.min(p.lo, date)) : date;
    const hi = Number.isFinite(p.hi) ? Math.round(Math.max(p.hi, date)) : date;
    if (!p.approved) { reject('quality'); continue; }
    if (!doi) { reject('no-peer-reviewed-study-doi'); continue; }
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || (p.lat === 0 && p.lon === 0)) { reject('no-coordinates'); continue; }
    if (!epoch) { reject('no-ancient-date'); continue; }
    if (hi - lo > MAX_DATE_SPAN_YEARS) { reject('date-span'); continue; }
    if (labelConflictsWithDate(p.group, date)) { reject('label-date-conflict'); continue; }
    if (p.possibleTwin) { reject('possible-archive-twin'); continue; }
    const sameCountry = nearest(byCountry.get(country) ?? [], p, () => true);
    if (sameCountry.deg > MAX_NEIGHBOR_DEG) { reject('coordinates-far-from-country'); continue; }
    // A corpus pin with an unrecognised name at this place and date may already be this person.
    const maybePresent = pinsWithoutPerson.some(
      r =>
        Math.abs(r.lat - p.lat) <= 0.05 && Math.abs(r.lon - p.lon) <= 0.05 &&
        r.cal14cMinCe - 100 <= hi && r.cal14cMaxCe + 100 >= lo &&
        (p.dois.includes(r.primaryDoi) || r.primaryDoi === AADR_DESCRIPTOR_DOI),
    );
    if (maybePresent) { reject('possible-corpus-twin'); continue; }

    const site = siteLabel(p.site, p, byCountry.get(country), country);
    const group = slug(p.group);
    const labelled = p.archives.includes('aadr') || foldPlace(group).startsWith(foldPlace(country));
    const groupId = `${labelled ? '' : `${slug(country)}_`}${group}_${sampleSlug(p.name)}`;
    const y = /^[A-T](?:[A-Z0-9]{0,3}-[A-Za-z0-9]+|\d[A-Za-z0-9]*~?)$/.test(p.y) && p.sex === 'M' ? p.y : '';
    const mt = /^[A-Z]/.test(p.mt) ? p.mt.replace(/\s+/g, '') : '';
    pins.push({
      id: `archive_${foldPlace(p.ids[0])}_${pins.length}`, track: 'track_b', display: standardDisplay({ country, site, groupId }), epoch,
      worldScope: sameCountry.row.worldScope, country, site, groupId,
      lat: Number(p.lat.toFixed(4)), lon: Number(p.lon.toFixed(4)), n: 1, effectiveN: 1,
      dateMeanCe: date, cal14cMinCe: lo, cal14cMaxCe: hi,
      isOutlier: false, excludeFromKde: true, isMinorityDiasporaEnclave: /african/i.test(group) && epoch === 'early_modern',
      primaryDoi: doi, dois: [doi], spdx: 'CC-BY-4.0', coords: null, m26Horizon: null, m68Subgroup: null,
      ...(y ? { ySubcladeShares: { [y]: 1 } } : {}), ...(mt ? { mtSubcladeShares: { [mt]: 1 } } : {}),
    });
  }
  return { pins, rejected };
}
