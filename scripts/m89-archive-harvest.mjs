/**
 * Turn archive individuals that no corpus row represents into Track B metadata pins. Track B rows
 * carry `coords: null`: the archives publish genotypes and context, never calibrated 25D vectors.
 * Every rejected person is counted under a named reason so nothing disappears silently.
 */

import { readFileSync } from 'node:fs';
import { archivePlaceOf } from './build-m89-archive-ledger.mjs';
import { AADR_DESCRIPTOR_DOI, foldPlace, isRepublished, personKey, pinsAgainstRecord } from './m89-archive-reconcile.mjs';
import { epochOf, labelConflictsWithDate } from './m89-dates.mjs';
import { normSiteBase } from './m89-dedup-helpers.mjs';
import { kmBetween, placeFromLabel, readBorders, readLabelPlaces, readLocalities, siteNameFromLabel } from './m89-place-check.mjs';
import { groupStem } from './m89-pool-overlap.mjs';

/** Crossref-verified records for studies that enter the M89 citation table with this harvest. */
export const ARCHIVE_CITATIONS = Object.freeze([
  ['10.1016/j.jasrep.2025.105559', 'Silva et al.', 2026, 'Genetic and historical perspectives on the early medieval inhumations from the Menga dolmen, Antequera (Spain)', 'Journal of Archaeological Science: Reports'],
  ['10.1038/jhg.2016.110', 'Kanzawa-Kiriyama et al.', 2016, 'A partial nuclear genome of the Jomons who lived 3000 years ago in Fukushima, Japan', 'Journal of Human Genetics'],
  ['10.1038/s41586-023-06965-x', 'Majander et al.', 2024, 'Redefining the treponemal history through pre-Columbian genomes from Brazil', 'Nature'],
  ['10.3389/fgene.2026.1864752', 'Stamov et al.', 2026, 'Paleogenomic evidence for genetic heterogeneity and prior admixture in Gothic-associated communities of late antique Bulgaria', 'Frontiers in Genetics'],
  ['10.1038/s41598-022-10899-1', 'Scorrano et al.', 2022, 'Bioarchaeological and palaeogenomic portrait of two Pompeians that died during the eruption of Vesuvius in 79 AD', 'Scientific Reports'],
  ['10.1038/s41598-019-56029-2', 'Nikitin et al.', 2019, 'Interactions between earliest Linearbandkeramik farmers and central European hunter gatherers at the dawn of European Neolithization', 'Scientific Reports'],
  ['10.1016/j.cub.2024.07.063', 'Du et al.', 2024, 'Genomic dynamics of the Lower Yellow River Valley since the Early Neolithic', 'Current Biology'],
  ['10.1038/s41562-026-02631-0', 'Scheib et al.', 2026, 'Broad continental migration reshaped ancestry and probably impacted appearance and disease risk in early medieval England', 'Nature Human Behaviour'],
  ['10.1016/j.isci.2025.112968', 'Wang et al.', 2025, 'Genomic profiling of a six-generation patrilineal family of the Ming-Qing dynasties in China', 'iScience'],
  ['10.1093/nsr/nwag398', 'Bai et al.', 2026, 'Paleogenomics retraces the ancient population history of Southwestern East Asia for the past 12 000 years', 'National Science Review'],
  ['10.1016/j.jas.2025.106459', 'Dong et al.', 2026, 'Genomic insights into the ancestry and mortality of a historical era population from Southwest China', 'Journal of Archaeological Science'],
  ['10.1093/nsr/nwae387', 'Zhu et al.', 2024, 'The demic diffusion of Han culture into the Yunnan-Guizhou plateau inferred from ancient genomes', 'National Science Review'],
  ['10.1093/molbev/msaf139', 'Wang et al.', 2025, 'Genetic Formation of Neolithic Hongshan People and Demic Expansion of Hongshan Culture Inferred From Ancient Human Genomes', 'Molecular Biology and Evolution'],
  ['10.1093/nsr/nwag395', 'Wang et al.', 2026, 'A 6000-year genomic transect in the middle Yellow River', 'National Science Review'],
  ['10.1093/molbev/msaf335', 'Zhou et al.', 2026, 'Ancient genomes from the Qing Dynasty reveal unbroken genetic continuity in China\'s Central Plains', 'Molecular Biology and Evolution'],
  ['10.1016/j.xgen.2025.100976', 'Xiong et al.', 2025, 'The genomic history of East Asian Middle Neolithic millet- and rice-agricultural populations', 'Cell Genomics'],
  ['10.3389/fmicb.2024.1471740', 'Wu et al.', 2024, 'Genomic insights into the complex demographic history and inbreeding phenomena during Zhou Dynasty on the Central Plains of China', 'Frontiers in Microbiology'],
  ['10.1016/j.isci.2026.117983', 'Wang et al.', 2026, 'Ancient human genomes reveal farmer-pastoralist interactions in the formation of Iron Age Qin people', 'iScience'],
  ['10.1016/j.cub.2025.09.047', 'Barbieri et al.', 2025, 'Paratyphoid fever and relapsing fever in 1812 Napoleon\'s devastated army', 'Current Biology'],
  ['10.1016/j.isci.2023.107911', 'Gînguță et al.', 2023, 'Genetic identification of members of the prominent Báthory aristocratic family', 'iScience'],
  ['10.1093/molbev/msag034', 'Tao et al.', 2026, 'Genetic formation and regional disparities of Kra-Dai and Hmong-Mien speakers inferred from ancient genomes of cave burial populations in southwest China', 'Molecular Biology and Evolution'],
  ['10.1007/s12520-024-02033-1', 'Guo et al.', 2024, 'Genetic affinity of cave burial and Hmong-Mien populations in Guangxi inferred from ancient genomes', 'Archaeological and Anthropological Sciences'],
  ['10.1016/j.xinn.2025.101186', 'Liu et al.', 2026, 'The genetic history around the southeastern Mongolian Plateau traces Neolithic cultural diffusions in northern East Asia', 'The Innovation'],
  ['10.1186/s12915-025-02343-3', 'He et al.', 2025, 'Genetic stability in the lower Yangtze River basin from Song to Qing Dynasty', 'BMC Biology'],
  ['10.1126/sciadv.aea7469', 'Watanabe et al.', 2026, 'Jomon genomics reveal cold adaptation in Upper Paleolithic hunter-gatherers of eastern Eurasia', 'Science Advances'],
  ['10.1016/j.jasrep.2024.104510', 'Wright et al.', 2024, 'Ancient DNA and paleoproteomic analysis on Roman Imperial-era individuals from Histria, Romania', 'Journal of Archaeological Science: Reports'],
  ['10.1016/j.isci.2025.113676', 'Ran et al.', 2025, 'Ancient genomes reveal basal Asian ancestries and dynamic population interactions over time on the southern Tibetan Plateau', 'iScience'],
  ['10.1016/j.scib.2023.12.031', 'Xiong et al.', 2024, 'Inferring the demographic history of Hexi Corridor over the past two millennia from ancient genomes', 'Science Bulletin'],
  ['10.1038/s42003-025-07665-0', 'Wang et al.', 2025, 'East and West admixture in eastern China of Tang Dynasty inferred from ancient human genomes', 'Communications Biology'],
  ['10.1038/s41559-024-02539-w', 'Yang et al.', 2024, 'Lake-centred sedentary lifestyle of early Tibetan Plateau Indigenous populations at high elevation 4,400 years ago', 'Nature Ecology & Evolution'],
  ['10.1371/journal.pone.0350298', 'Monnereau et al.', 2026, 'Genetic histories of individuals from multi-faith medieval Sicily', 'PLOS One'],
  ['10.1002/ajpa.24236', 'Coutinho et al.', 2021, 'Later Stone Age human hair from Vaalkrans Shelter, Cape Floristic Region of South Africa, reveals genetic affinity to Khoe groups', 'American Journal of Physical Anthropology'],
  ['10.1038/s41598-020-75163-w', 'Parker et al.', 2020, 'A systematic investigation of human DNA preservation in medieval skeletons', 'Scientific Reports'],
]);

/** Replace the titles, authors, and years that an earlier build paraphrased or left as a placeholder. */
export function correctCitations(citations) {
  const file = new URL('./m89-citation-corrections.tsv', import.meta.url);
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#'))) {
    const [doi, authors, year, title, journal] = line.split('\t');
    if (citations.has(doi)) citations.set(doi, [doi, authors, Number(year), title, journal]);
  }
}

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
/** Citations of a whole collection rather than of a study. */
const DATASETS = new Set([AADR_DESCRIPTOR_DOI, '10.7910/dvn/ffidcw']);
const MAX_DATE_SPAN_YEARS = 1500;
const MAX_NEIGHBOR_DEG = 12;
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

const maternalRoot = mt => /^(?:L\d|HV|JT|[A-Z])/i.exec(String(mt).trim())?.[0].toUpperCase();
/** Remove a Y lineage from a woman, and a maternal line that the record of the person contradicts. An older build read "N/A" as N. */
function dropWrongHaplogroups(pin, source) {
  let count = 0;
  if (source.sex === 'F' && pin.ySubcladeShares && Object.keys(pin.ySubcladeShares).length > 0) {
    delete pin.ySubcladeShares;
    count++;
  }
  const own = Object.keys(pin.mtSubcladeShares ?? {});
  const published = /n\/a/i.test(source.mt ?? '') ? undefined : maternalRoot(source.mt ?? '');
  if (published && own.length === 1 && maternalRoot(own[0]) !== published) {
    delete pin.mtSubcladeShares;
    count++;
  }
  return count;
}

const BORROWED_KM = 25;
/** Some archive positions are off by tens of km, so a name without other evidence must lie farther away. */
const STRAY_KM = 100;
/** A period in place of a site, as in "BA_Trzciniec". */
const PERIOD_SITE_RE = /^(?:(?:[EML]*BA|IA)_)+/;

/** Tells whether a named pin carries another place's name: the archives know that name, but only far from this person. */
function siteBorrowing(people) {
  const byName = Map.groupBy(people.filter(p => p.site && Number.isFinite(p.lat)), p => normSiteBase(clean(p.site)));
  const countries = new Set([...readBorders().keys()].map(foldPlace));
  return (pin, source, limitKm = BORROWED_KM) => {
    const [own, published] = [pin.site, source.site].map(s => foldPlace(clean(s).split(/[(,;/]/)[0]));
    if (published.length < 3 || !Number.isFinite(source.lat) || own.startsWith('unknown')) return false;
    if (PERIOD_SITE_RE.test(pin.site)) return true;
    // A whole country is no site, whether or not it is the right one.
    if (own === foldPlace(pin.country) || countries.has(own)) return published !== own && published !== 'none';
    if (foldPlace(source.site).includes(own) || foldPlace(pin.site).includes(published)) return false;
    const elsewhere = byName.get(normSiteBase(pin.site)) ?? [];
    return elsewhere.length > 0 && elsewhere.every(p => kmBetween(p, source) > limitKm);
  };
}

/**
 * Pins that cite only the AADR data descriptor borrow a generic citation and often a regional
 * midpoint, and some cite a study that did not publish them. When such a pin names an archive person,
 * give it that person's study, site, and date.
 * Any other named pin takes the published site or date when its own contradicts the record.
 */
export function adoptArchiveContext(personByPin, people, corpusRows, citedDois, peopleOf = () => []) {
  const byKey = new Map(people.map(p => [personKey(p), p]));
  const against = new Map(pinsAgainstRecord(personByPin).map(x => [x.pin, x]));
  const byCountry = Map.groupBy(corpusRows.filter(r => r.epoch !== 'modern'), r => r.country);
  const borrowsSite = siteBorrowing(people);
  const counts = { citation: 0, location: 0, site: 0, date: 0, haplogroup: 0 };
  for (const [pin, person] of personByPin) {
    const issue = against.get(pin);
    const source = byKey.get(personKey(person));
    // Short sample names recur between studies, so a citation changes only when place and date agree.
    const agrees = source && Math.hypot(source.lat - pin.lat, source.lon - pin.lon) <= 1 && Math.abs(source.date - pin.dateMeanCe) <= 500;
    const isMiscited = pin.primaryDoi === AADR_DESCRIPTOR_DOI || (agrees && !source.dois.includes(pin.primaryDoi));
    const doi = isMiscited && source?.dois.find(d => d !== AADR_DESCRIPTOR_DOI && citedDois.has(d));
    if (source) counts.haplogroup += dropWrongHaplogroups(pin, source);
    const isBorrowed = Boolean(source) && borrowsSite(pin, source);
    if (!source || (!doi && !issue && !isBorrowed)) continue;
    const showsPlace = pin.display === standardDisplay(pin);
    if (doi) {
      pin.primaryDoi = doi;
      pin.dois = [doi];
      counts.citation++;
    }
    const country = COUNTRY_NAMES[source.country] ?? source.country;
    const placed = Number.isFinite(source.lat) && Number.isFinite(source.lon) && !(source.lat === 0 && source.lon === 0);
    if (placed && (doi || issue?.place || isBorrowed) && Math.hypot(source.lat - pin.lat, source.lon - pin.lon) > 0.1) {
      const neighbor = nearest(byCountry.get(country) ?? [], source, r => r !== pin);
      if (neighbor.deg <= MAX_NEIGHBOR_DEG) {
        Object.assign(pin, {
          lat: Number(source.lat.toFixed(4)), lon: Number(source.lon.toFixed(4)), country,
          site: siteLabel(source.site, source, byCountry.get(country), country), worldScope: neighbor.row.worldScope,
        });
        if (showsPlace) pin.display = standardDisplay(pin);
        counts.location++;
      }
    } else if (isBorrowed) {
      pin.site = siteLabel(source.site, source, byCountry.get(country) ?? [], country);
      if (showsPlace) pin.display = standardDisplay(pin);
      counts.site++;
    }
    const date = Math.round(source.date);
    const epoch = epochOf(date);
    // A date inside the published range can be the more exact one, so it stays.
    const isInRange = pin.dateMeanCe >= source.lo && pin.dateMeanCe <= source.hi;
    const redate = issue?.date || (doi && !person.dateDoubt && Math.abs(date - pin.dateMeanCe) > 100 && !isInRange && !labelConflictsWithDate(pin.groupId, date));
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
  // An average takes the site of the people behind it. One without any drops a name that belongs far away.
  for (const row of corpusRows.filter(r => r.epoch !== 'modern' && !personByPin.has(r))) {
    const source = peopleOf(row).map(p => byKey.get(personKey(p))).find(p => p && kmBetween(p, row) <= 5);
    const isStray = !source && borrowsSite(row, { ...row, site: 'none' }, STRAY_KM) &&
      !foldPlace(row.groupId).includes(foldPlace(row.site.split(/[(,;/]/)[0]));
    if (!isStray && !(source && borrowsSite(row, source))) continue;
    const showsPlace = row.display === standardDisplay(row);
    row.site = source ? siteLabel(source.site, source, byCountry.get(row.country) ?? [], row.country) : row.country;
    if (showsPlace) row.display = standardDisplay(row);
    counts.site++;
  }
  return counts;
}

/** Published studies that only the group label identifies, or that an earlier build confused with another one. */
const LABEL_STUDIES = Object.freeze([
  { doi: '10.1016/j.cell.2026.09.052', label: /^Spain_(?:Cordoba_Lucena|Girona_Pla_de_l'Horta|Zaragoza_[ÉE]pila)_/ },
  // The archives list the nine people of this average under the 2019 study.
  { doi: '10.1126/science.aav4040', label: /^Spain_Girona_Pla_de_lHorta_LateAntiquity_/, insteadOf: '10.1016/j.cell.2026.09.052' },
  { doi: '10.3389/fgene.2026.1864752', label: /^Bulgaria_(?:AquaeCalidae|AulKhanOmurtag)_/ },
  { doi: '10.1038/s42003-025-09194-2', label: /^Italy_Calabria_GrottaDellaMonaca_/ },
  // Averages of these cemeteries cite the study, but their single burials did not.
  { doi: '10.1038/s41586-025-09799-x', label: /^China_Shaanxi_(?:Jingbian_preShimao|Jiangxian_Taosi)_/ },
  { doi: '10.1016/j.cell.2026.07.050', label: /^China_Gansu_Tianshui_.*DaDiWan/ },
  { doi: '10.1186/s12915-025-02299-4', label: /^China_Guizhou_Anshun_Songshan_/ },
  // The 2025 study is about Songshan and has nobody from this cave.
  { doi: '10.1093/nsr/nwag398', label: /^China_Guizhou_Huishui_XianrenqiaoCave_/, insteadOf: '10.1186/s12915-025-02299-4' },
  { doi: '10.1016/j.cub.2026.06.046', label: /^China_Hebei_EN_Xinglong/ },
  { doi: '10.1002/ajpa.24236', label: /^SouthAfrica_VaalkransShelter_/, insteadOf: '10.1038/s41586-023-06770-6' },
  { doi: '10.1186/s13059-023-03013-9', label: /^Poland_Lutomiersk_/ },
  { doi: '10.1038/s41467-023-40072-9', label: /^Poland_BA_(?=(?:Trzciniec|Mierzanowice|Strzyzow|Komarow|Iwno)_)/, insteadOf: '10.1186/s13059-026-03969-4' },
  { doi: '10.1016/j.isci.2026.117783', label: /^Italy_Abruzzo_Amiternum_/, insteadOf: '10.1126/science.aay6826' },
  { doi: '10.1186/s13059-025-03707-2', label: /^Portugal_Centro_(?:LateMedieval|EarlyModern)_/ },
  // "VLBA" is Valencina near Seville. The build read it as a Rhine-Meuse sample.
  { doi: '10.1126/sciadv.abi7038', label: /^Olalde2026_Rhine_(?=VLBA)/, insteadOf: '10.1038/s41586-026-10111-8', name: 'Spain_SW_Iberia_C_', site: 'PP4-Montelirio (Valencina de la Concepción)' },
]);

/** Study by group name for averages whose site a paper outside the archives names, with its evidence in the file. */
function readLabelStudies() {
  const text = readFileSync(new URL('./m89-label-studies.tsv', import.meta.url), 'utf8');
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => l.split('\t')).map(([label, doi]) => ({ stem: groupStem(label), doi }));
}

/** Give rows the study that their group label identifies, when they cite only the AADR data descriptor or a wrong study. */
export function adoptLabelCitation(rows, named = readLabelStudies()) {
  let count = 0;
  for (const row of rows) {
    const stem = groupStem(row.groupId);
    // A single burial with a study of its own keeps it.
    const isOpen = row.epoch !== 'modern' && (row.n > 1 || row.primaryDoi === AADR_DESCRIPTOR_DOI);
    const site = isOpen && named.find(s => row.primaryDoi !== s.doi && (stem === s.stem || stem.startsWith(`${s.stem}_`)));
    const study = LABEL_STUDIES.find(s => s.label.test(row.groupId) && [AADR_DESCRIPTOR_DOI, s.insteadOf].includes(row.primaryDoi)) || site;
    if (!study) continue;
    const showsPlace = row.display === standardDisplay(row);
    Object.assign(row, { primaryDoi: study.doi, dois: [study.doi], site: study.site ?? row.site, groupId: study.name ? row.groupId.replace(study.label, study.name) : row.groupId });
    if (showsPlace) row.display = standardDisplay(row);
    count++;
  }
  return count;
}

const STUDY_KM = 300;
/**
 * Take a study off the rows it cannot have published: the archives hold all its people, and none of them lies
 * within 300 km. Such rows then cite only the AADR paper. `isConfirmed(row)` is true when the row's person is in its study. Library numbers of the 2024 study are its own.
 */
export function releaseWrongStudies(rows, ledger, isConfirmed) {
  const byDoi = new Map();
  for (const p of ledger) for (const doi of p.dois) byDoi.set(doi, [...(byDoi.get(doi) ?? []), p]);
  let count = 0;
  for (const row of rows) {
    const people = byDoi.get(row.primaryDoi);
    if (row.epoch === 'modern' || !people || isConfirmed(row) || row.primaryDoi === AADR_DESCRIPTOR_DOI || DATASETS.has(row.primaryDoi)) continue;
    if (/(?:^|_)(?:NEO|CGG_?)\d/i.test(row.groupId) || people.some(p => !Number.isFinite(p.lat) || kmBetween(p, row) <= STUDY_KM)) continue;
    Object.assign(row, { primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] });
    count++;
  }
  return count;
}

/**
 * An average takes the study of its people when its own published nobody at that place and another one published
 * all of them. People from farther away prove nothing.
 */
export function citeBackingStudy(rows, peopleOf, ledger, citedDois) {
  const held = new Set(ledger.flatMap(p => p.dois));
  let count = 0;
  for (const row of rows) {
    const people = peopleOf(row);
    if (row.epoch === 'modern' || row.n < 2 || people.length === 0 || row.primaryDoi === AADR_DESCRIPTOR_DOI || !held.has(row.primaryDoi)) continue;
    if (people.some(p => p.dois.includes(row.primaryDoi) || kmBetween(p, row) > 50)) continue;
    if (ledger.some(p => p.dois.includes(row.primaryDoi) && kmBetween(p, row) <= 50)) continue;
    const shared = people[0].dois.filter(d => !DATASETS.has(d) && citedDois.has(d) && people.every(p => p.dois.includes(d)));
    if (shared.length === 0) continue;
    Object.assign(row, { primaryDoi: shared[0], dois: [shared[0]] });
    count++;
  }
  return count;
}

/** Rows whose paper only reused the genomes take the study of the archive people behind them. */
export function citeOriginalStudy(rows, peopleOf, citedDois) {
  let count = 0;
  for (const row of rows.filter(isRepublished)) {
    const dois = peopleOf(row).flatMap(p => p.dois).filter(d => !DATASETS.has(d) && citedDois.has(d));
    const [doi] = [...Map.groupBy(dois, d => d)].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))[0] ?? [AADR_DESCRIPTOR_DOI];
    Object.assign(row, { primaryDoi: doi, dois: [doi] });
    count++;
  }
  return count;
}

/** The library rows of the 2024 study store years BP as years BCE. The wider range marks a row as corrected. */
export function correctLibraryDates(rows) {
  const wrong = rows.filter(r => r.primaryDoi === '10.1038/s41586-023-06865-0' && /cgg_2_\d{6}/i.test(r.groupId) && r.cal14cMaxCe - r.cal14cMinCe === 150);
  for (const r of wrong) {
    const date = r.dateMeanCe + 1950;
    const groupId = r.groupId.replace(/_p\d+B?CE(?=_|$)/, '');
    Object.assign(r, { dateMeanCe: date, cal14cMinCe: date - 100, cal14cMaxCe: date + 100, epoch: epochOf(date) ?? r.epoch, display: r.display.replace(r.groupId, () => groupId), groupId });
  }
  return wrong.length;
}

const outside = (lat, lon, deg = 0.8) => r => Math.hypot(r.lat - lat, r.lon - lon) > deg;

/**
 * Rows that an earlier build placed by matching part of a word, or by a culture named after a village.
 * Positions come from the archives or from a cited average of the same cemetery. Zwingendorf takes its
 * village. The islands and Lower Austria take the middle of the area, so a row already there keeps its place.
 */
const PLACE_ERRATA = Object.freeze([
  [/^Spain_Cordoba_Lucena/, { country: 'Spain', site: 'Lucena (Andalusia, Córdoba)', lat: 37.41, lon: -4.48, worldScope: 'europe' }],
  [/^Austria_EBA_Unetice_Zwingendorf/, { country: 'Austria', site: 'Zwingendorf', lat: 48.7042, lon: 16.2392, worldScope: 'europe' }],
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
  [/^England_EarlyMedieval\.AG_s14533/, { site: 'United Kingdom' }],
  [/^Spain_Malaga_Calle_Rosarito/, { site: 'Calle Rosarito (Málaga)' }],
  [/^Denmark_Baltic_Zealand/, { country: 'Denmark', site: 'Zealand', lat: 55.5, lon: 11.8, worldScope: 'europe' }, outside(55.5, 11.8)],
  [/^Finland_.*Levanluhta/, { country: 'Finland', site: 'Levänluhta', lat: 62.95, lon: 22.41, worldScope: 'europe' }],
  [/^Sweden_.*Gotland_\(Baltic/, { country: 'Sweden', site: 'Gotland', lat: 57.5, lon: 18.5, worldScope: 'europe' }, outside(57.5, 18.5)],
  [/^China_Fujian_N_Qihe/, { country: 'China', site: 'Qihe', lat: 25.4, lon: 117.6, worldScope: 'east_asia' }],
  [/^MD_/, { country: 'Greenland' }, r => r.country === 'United Kingdom' && r.lon < -40],
  [/^LaVentanaCave_/, { country: 'United States' }],
  [/^Spain_Girona_Pla_de_l'?Horta/, { country: 'Spain', site: "Pla de l'Horta", lat: 42.0166, lon: 2.8149, worldScope: 'europe' }],
  [/^Spain_Zaragoza_[ÉE]pila/, { country: 'Spain', site: 'Las Lomas del Molino (Épila)', lat: 41.6, lon: -1.28, worldScope: 'europe' }],
  [/^Netherlands_.*_Valkenburg(?:_|$)/, { country: 'Netherlands', site: 'Valkenburg Marktveld', lat: 52.1744, lon: 4.437, worldScope: 'europe' }, outside(52.1744, 4.437)],
  [/^Italy_Calabria_GrottaDellaMonaca/, { country: 'Italy', site: 'Grotta della Monaca', lat: 39.62, lon: 16.01, worldScope: 'europe' }],
  [/^Portugal_Centro_LateMedieval/, { country: 'Portugal', site: 'Santarém - Rua dos Barcos', lat: 39.23, lon: -8.69, worldScope: 'europe' }],
  [/^Portugal_Centro_EarlyModern/, { country: 'Portugal', site: 'Castelo de Montemor o Velho', lat: 40.176, lon: -8.683, worldScope: 'europe' }],
  // Dated by the study from animal bones, because the human dates carry old carbon from fish.
  [/^Russia_Samara_Ekaterinovka_Meso/, { dateMeanCe: -4750, cal14cMinCe: -5050, cal14cMaxCe: -4450 }],
  [/^Germany_EIA_Hallstatt_D_Romerhugel/, { site: 'Ludwigsburg "Römerhügel"', lat: 48.8946, lon: 9.2156 }],
  [/^Italy_Abruzzo_Amiternum_/, { site: 'Amiternum, Santa Maria in Civitate', lat: 42.4, lon: 13.31 }, outside(42.4, 13.31, 0.1)],
  [/^China_Shaanxi_Jingbian_preShimao_/, { site: 'Wuzhuangguoliang (Shaanxi)', lat: 37.8206, lon: 109.0506 }, outside(37.8206, 109.0506)],
  [/^China_Shaanxi_Jiangxian_Taosi_/, { site: 'Taosi', lat: 35.88, lon: 111.49 }, outside(35.88, 111.49)],
  [/^China_Gansu_Tianshui_.*DaDiWan/, { site: 'Dadiwan (Gansu, Tianshui)', lat: 34.58, lon: 105.72 }, outside(34.58, 105.72)],
  [/^China_Guizhou_Anshun_Songshan_/, { site: 'Songshan (Guizhou, Anshun)', lat: 26.25, lon: 105.93 }, outside(26.25, 105.93)],
  [/^Poland_Lutomiersk_/, { site: 'Lutomiersk', lat: 51.75, lon: 19.21 }, outside(51.75, 19.21)],
  [/^Peru_La_Galgada_4100BP/, { site: 'La Galgada', lat: -8.467, lon: -78.15 }],
  // The first build copied these from AADR v66, which moved them away from the site they come from.
  [/^Russia_Chukotka_.*_neo(?:229|230|299)$/, r => ({
    country: 'Russia', site: "Ust'-Belaya (Angara)", lat: 52.9169, lon: 103.6572, worldScope: 'east_asia', groupId: r.groupId.replace('Chukotka', 'UstBelaya'),
  })],
  [/^Romania_Hun-oEastAsia_aszk_1$/, { country: 'Hungary', site: 'Árpás-Szérűskert', lat: 47.6324, lon: 17.4833, worldScope: 'europe', groupId: 'Hungary_Hun-oEastAsia_aszk_1' }],
  [/_mj_?42$/i, { country: 'Russia', site: 'Nikolaevka-2 (Chelyabinsk Oblast)', lat: 53.0188, lon: 61.9737 }],
  [/^Jordan_LBA/, { site: "Baq'ah", lat: 32.08, lon: 35.83 }, r => Math.abs(r.lat - 32.133) < 0.01 && Math.abs(r.lon - 35.561) < 0.01],
]);

/** Returns how many rows changed. */
export function correctPlaces(rows) {
  let count = 0;
  for (const row of rows) {
    const found = PLACE_ERRATA.find(([re, , applies]) => re.test(row.groupId) && (!applies || applies(row)))?.[1] ?? archivePlaceOf(row);
    if (!found || row.epoch === 'modern') continue;
    const fix = typeof found === 'function' ? found(row) : found;
    if (Object.entries(fix).every(([k, v]) => row[k] === v)) continue;
    const showsPlace = row.display === standardDisplay(row);
    Object.assign(row, fix);
    if (showsPlace) row.display = standardDisplay(row);
    count++;
  }
  return count;
}

/**
 * Move rows to the site their own label names, when the reviewed table or the archives know that site.
 * Older builds left many at a country's midpoint or at the nearest site they knew. A row that cites only
 * the AADR paper also gives up a site name its label does not support. `isKnown(row)` is true for a named
 * person, whose record gives the place.
 */
export function placeByLabel(rows, ledger, isKnown) {
  const localities = readLocalities(ledger);
  const borders = readBorders();
  const ancient = rows.filter(r => r.epoch !== 'modern');
  const reviewed = readLabelPlaces();
  const unknown = ancient.filter(r => !isKnown(r));
  const moves = unknown.map(row => ({ row, place: placeFromLabel(row, reviewed, localities, borders) })).filter(m => m.place);
  for (const { row, place } of moves) {
    const showsPlace = row.display === standardDisplay(row);
    const neighbor = nearest(ancient, place, r => r.country === row.country && r !== row).row;
    Object.assign(row, { site: place.site, lat: Number(place.lat.toFixed(4)), lon: Number(place.lon.toFixed(4)), worldScope: neighbor?.worldScope ?? row.worldScope });
    if (showsPlace) row.display = standardDisplay(row);
  }
  let renamed = 0;
  // Averages with a period for a site keep the cemetery that follows it. The Bronze Age ones name only a culture.
  for (const row of unknown.filter(r => PERIOD_SITE_RE.test(r.site))) {
    const showsPlace = row.display === standardDisplay(row);
    row.site = row.site.startsWith('IA_Wielbark') ? row.site.slice('IA_Wielbark'.length) : row.country;
    if (showsPlace) row.display = standardDisplay(row);
    renamed++;
  }
  for (const row of unknown.filter(r => r.primaryDoi === AADR_DESCRIPTOR_DOI)) {
    const site = siteNameFromLabel(row, reviewed);
    if (!site) continue;
    const showsPlace = row.display === standardDisplay(row);
    row.site = site;
    if (showsPlace) row.display = standardDisplay(row);
    renamed++;
  }
  return { moved: moves.length, renamed };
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

/** `claimed.unrepresented` holds the keys of people without a row, and `claimed.pins` the rows that have a person. */
export function harvestArchivePins(people, corpusRows, claimed) {
  const ancient = corpusRows.filter(r => r.epoch !== 'modern');
  const byCountry = Map.groupBy(ancient, r => r.country);
  const pinsWithoutPerson = ancient.filter(r => r.n === 1 && !claimed.pins.has(r));
  const pins = [];
  const rejected = {};
  const reject = reason => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  for (const p of people) {
    if (!claimed.unrepresented.has(personKey(p))) continue;
    const doi = p.dois.find(d => d !== AADR_DESCRIPTOR_DOI && d !== '10.7910/dvn/ffidcw');
    const country = COUNTRY_NAMES[p.country] ?? p.country;
    const date = Math.round(p.date);
    const epoch = epochOf(date);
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
