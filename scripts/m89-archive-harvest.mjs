/**
 * Turn archive individuals that no corpus row represents into Track B metadata pins. Track B rows
 * carry `coords: null`: the archives publish genotypes and context, never calibrated 25D vectors.
 * Every rejected person is counted under a named reason so nothing disappears silently.
 */

import { readFileSync } from 'node:fs';
import { archivePlaceOf } from './build-m89-archive-ledger.mjs';
import { AADR_DESCRIPTOR_DOI, foldPlace, indexPeople, isRepublished, nameSeries, personKey, personNamedBy, pinsAgainstRecord } from './m89-archive-reconcile.mjs';
import { epochOf, labelConflictsWithDate } from './m89-dates.mjs';
import { normSiteBase } from './m89-dedup-helpers.mjs';
import { kmBetween, placeFromLabel, readBorders, readLabelPlaces, readLocalities, siteNameFromLabel } from './m89-place-check.mjs';

/** Crossref-verified records for studies that enter the M89 citation table with this harvest. */
export const ARCHIVE_CITATIONS = Object.freeze([
  ['10.1038/s42003-023-05642-z', 'Anastasiadou et al.', 2024, 'Detection of chromosomal aneuploidy in ancient genomes', 'Communications Biology'],
  ['10.1038/s41467-025-61601-8', 'Croze et al.', 2025, 'Genomic diversity and structure of prehistoric alpine individuals from the Tyrolean Iceman\'s territory', 'Nature Communications'],
  ['10.1093/molbev/msae168', 'Scheib et al.', 2024, 'Low Genetic Impact of the Roman Occupation of Britain in Rural Communities', 'Molecular Biology and Evolution'],
  ['10.1038/s41467-025-63789-1', 'Lee et al.', 2025, 'Slab Grave expansion disrupted long co-existence of distinct Bronze Age herders in central Mongolia', 'Nature Communications'],
  ['10.1038/s41467-024-45438-1', 'Rohrlach et al.', 2024, 'Cases of trisomy 21 and trisomy 18 among historic and prehistoric individuals discovered from ancient DNA', 'Nature Communications'],
  ['10.1038/s41598-026-34996-7', 'Kim et al.', 2026, 'Ancient genomes reveal early-stage admixture and genetic diversity in the Northwestern Kyushu Yayoi', 'Scientific Reports'],
  ['10.1038/s41598-023-45612-3', 'Zedda et al.', 2023, 'Biological and substitute parents in Beaker period adult–child graves', 'Scientific Reports'],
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
/** Remove a Y lineage from a woman, and a paternal or maternal line that the record of the person contradicts. An older build read "N/A" as N. */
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
  const lineage = Object.keys(pin.ySubcladeShares ?? {});
  const [mine, theirs] = [lineage[0], source.y].map(y => /^([CDEGHIJLNOQRST])(?:$|[\d-])/.exec(y ?? '')?.[1]);
  if (lineage.length === 1 && mine && theirs && mine !== theirs) {
    delete pin.ySubcladeShares;
    count++;
  }
  return count;
}

const BORROWED_KM = 25;
/** Some archive positions are off by tens of km, so a name without other evidence must lie farther away. */
const STRAY_KM = 100;
/** A period in place of a site, as in "BA_Trzciniec". */
const PERIOD_SITE_RE = /^(?:(?:[EML]*BA|IA)_)+/;

/** The archive knows only the county of these hospital burials, and the corpus knows the hospital. */
const COUNTY_ONLY_RE = /^(?:cambridgeshire|england|none|unknown)$/;
/** True when nothing in the site name of a row fits the places that the archives give for its person. */
function namesOtherSite(pin, person) {
  const own = foldPlace(clean(pin.site).split(/[(,;/]/)[0]);
  const published = person.places.filter(p => p.length >= 3 && !COUNTY_ONLY_RE.test(p));
  return published.length > 0 && !published.some(p => foldPlace(pin.site).includes(p) || (own.length >= 3 && p.includes(own)));
}

/** A row farther than this from the site of its person stands at a neighbor or in the middle of a region. */
const MISPLACED_KM = 10;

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

const WIDE_YEARS = 500;
/** The release gate takes a longer range for a unit mix-up. */
const MAX_RANGE_YEARS = 5000;
/**
 * A single year, or a narrow range for a burial that is only roughly dated, claims more than the record says. A
 * range that is far wider than the record comes from a lost sign, as in -1438 to 1417 for 1400 to 1438.
 */
function fitRange(pin, from, to) {
  const width = pin.cal14cMaxCe - pin.cal14cMinCe;
  const isBroken = width - (to - from) > WIDE_YEARS && width > 2 * (to - from);
  if (to - from > MAX_RANGE_YEARS || (width > 0 && !isBroken && !(to - from > WIDE_YEARS && width < to - from))) return 0;
  const [lo, hi] = [Math.min(from, pin.dateMeanCe), Math.max(to, pin.dateMeanCe)];
  if (lo === pin.cal14cMinCe && hi === pin.cal14cMaxCe) return 0;
  Object.assign(pin, { cal14cMinCe: lo, cal14cMaxCe: hi });
  return 1;
}

/**
 * Pins that cite only the AADR data descriptor borrow a generic citation and often a regional
 * midpoint, and some cite a study that did not publish them. When such a pin names an archive person,
 * give it that person's study, site, and date.
 * Any other named pin takes the published site or date when its own does not fit the record.
 */
export function adoptArchiveContext(personByPin, people, corpusRows, citedDois) {
  const byKey = new Map(people.map(p => [personKey(p), p]));
  const against = new Map(pinsAgainstRecord(personByPin).map(x => [x.pin, x]));
  const byCountry = Map.groupBy(corpusRows.filter(r => r.epoch !== 'modern'), r => r.country);
  const borrowsSite = siteBorrowing(people);
  const counts = { citation: 0, location: 0, site: 0, date: 0, range: 0, haplogroup: 0 };
  for (const [pin, person] of personByPin) {
    const issue = against.get(pin);
    const source = byKey.get(personKey(person));
    // Short sample names recur between studies, so a citation changes only when place and date agree.
    const agrees = source && Math.hypot(source.lat - pin.lat, source.lon - pin.lon) <= 1 && Math.abs(source.date - pin.dateMeanCe) <= 500;
    const isMiscited = pin.primaryDoi === AADR_DESCRIPTOR_DOI || (agrees && !source.dois.includes(pin.primaryDoi));
    const doi = isMiscited && source?.dois.find(d => d !== AADR_DESCRIPTOR_DOI && citedDois.has(d));
    if (source) counts.haplogroup += dropWrongHaplogroups(pin, source);
    const isBorrowed = Boolean(source) && (borrowsSite(pin, source) || namesOtherSite(pin, person));
    if (!source) continue;
    const placed = Number.isFinite(source.lat) && Number.isFinite(source.lon) && !(source.lat === 0 && source.lon === 0);
    const isMisplaced = placed && kmBetween(source, pin) > MISPLACED_KM;
    const hasRange = Number.isFinite(source.lo) && Number.isFinite(source.hi) && source.lo !== source.hi;
    const [from, to] = [Math.min(source.lo, source.hi), Math.max(source.lo, source.hi)];
    const isOutside = hasRange && !person.dateDoubt && (pin.dateMeanCe < from - 25 || pin.dateMeanCe > to + 25);
    if (source.period && /avar/i.test(pin.groupId)) {
      const groupId = `Hungary_${source.period}_${sampleSlug(source.name)}`;
      Object.assign(pin, { display: pin.display.replace(pin.groupId, () => groupId), groupId });
    }
    if (hasRange && !person.dateDoubt && !isOutside) counts.range += fitRange(pin, Math.round(from), Math.round(to));
    if (!doi && !issue && !isBorrowed && !isMisplaced && !isOutside) continue;
    const showsPlace = pin.display === standardDisplay(pin);
    if (doi) {
      pin.primaryDoi = doi;
      pin.dois = [doi];
      counts.citation++;
    }
    const country = COUNTRY_NAMES[source.country] ?? source.country;
    if (isMisplaced) {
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
      const site = siteLabel(source.site, source, byCountry.get(country) ?? [], country);
      if (site !== pin.site) counts.site++;
      pin.site = site;
      if (showsPlace) pin.display = standardDisplay(pin);
    }
    const date = Math.round(source.date);
    const epoch = epochOf(date);
    // A date inside the published range can be the more exact one, so it stays.
    const isInRange = pin.dateMeanCe >= source.lo && pin.dateMeanCe <= source.hi;
    const redate = issue?.date || isOutside || (doi && !person.dateDoubt && Math.abs(date - pin.dateMeanCe) > 100 && !isInRange && !labelConflictsWithDate(pin.groupId, date));
    if (epoch && redate && (source.isDirect || !labelConflictsWithDate(source.group, date))) {
      const groupId = pin.groupId.replace(/_p\d{1,5}B?CE(?=_|$)/i, '');
      Object.assign(pin, {
        epoch, dateMeanCe: date, display: pin.display.replace(pin.groupId, () => groupId), groupId,
        cal14cMinCe: Number.isFinite(source.lo) ? Math.round(Math.min(source.lo, date)) : date,
        cal14cMaxCe: Number.isFinite(source.hi) ? Math.round(Math.max(source.hi, date)) : date,
      });
      counts.date++;
    }
  }
  // A burial the archives do not list gives up a site name that belongs far away.
  for (const row of corpusRows.filter(r => r.epoch !== 'modern' && !personByPin.has(r))) {
    const isStray = borrowsSite(row, { ...row, site: 'none' }, STRAY_KM) &&
      !foldPlace(row.groupId).includes(foldPlace(row.site.split(/[(,;/]/)[0]));
    if (!isStray) continue;
    const showsPlace = row.display === standardDisplay(row);
    row.site = row.country;
    if (showsPlace) row.display = standardDisplay(row);
    counts.site++;
  }
  return counts;
}

/** Published studies that only the group label identifies, or that an earlier build confused with another one. */
const LABEL_STUDIES = Object.freeze([
  { doi: '10.1016/j.cell.2026.09.052', label: /^Spain_(?:Cordoba_Lucena|Girona_Pla_de_l'Horta|Zaragoza_[ÉE]pila)_/ },
  { doi: '10.3389/fgene.2026.1864752', label: /^Bulgaria_(?:AquaeCalidae|AulKhanOmurtag)_/ },
  { doi: '10.1038/s42003-025-09194-2', label: /^Italy_Calabria_GrottaDellaMonaca_/ },
  { doi: '10.1038/s41586-025-09799-x', label: /^China_Shaanxi_(?:Jingbian_preShimao|Jiangxian_Taosi)_/ },
  { doi: '10.1016/j.cell.2026.07.050', label: /^China_Gansu_Tianshui_.*DaDiWan/ },
  { doi: '10.1186/s12915-025-02299-4', label: /^China_Guizhou_Anshun_Songshan_/ },
  // The 2025 study is about Songshan and has nobody from this cave.
  { doi: '10.1093/nsr/nwag398', label: /^China_Guizhou_Huishui_XianrenqiaoCave_/, insteadOf: '10.1186/s12915-025-02299-4' },
  { doi: '10.1186/s13059-025-03570-1', label: /^Spain_Valencia_.*_gog0\d\d(?=_|$)/i, insteadOf: '10.1126/science.aav4040' },
  { doi: '10.1038/s42003-023-05642-z', label: /^England_.*_(?:c10427|c11119)_/, insteadOf: '10.1038/s41586-021-04287-4' },
  { doi: '10.1016/j.xgen.2025.100976', label: /_ShanNaShuZha_BA1708$/, insteadOf: '10.1016/j.cell.2026.07.050' },
  { doi: '10.1038/s41467-025-61601-8', label: /^Italy_Trentino_CA_MEZ02$/, insteadOf: '10.1016/j.cub.2021.04.022' },
  { doi: '10.1038/s41586-023-06865-0', label: /^Denmark_.*_NEO(?:953|874)$/, insteadOf: '10.1038/s41586-023-06862-3' },
  { doi: '10.1038/s41586-026-10540-5', label: /^Russia_Irkutsk_Angara_(?:BratskiiKamen_)?(?:Serovo|Isakovo)_LN_CGG0245/, insteadOf: '10.1038/s41586-023-06865-0' },
  { doi: '10.1093/molbev/msae168', label: /^England_Cambridgeshire_Roman_NWC00[57]$/, insteadOf: '10.1126/sciadv.adi5903' },
  { doi: '10.1038/s41467-025-63789-1', label: /^Mongolia_.*_(?:MKT|KHG|SOV|AMY)00\d$/, insteadOf: '10.1016/j.cell.2020.10.015' },
  { doi: '10.1038/s41467-024-45438-1', label: /^Spain_Navarra_EIA_(?:CRU013|CRU024|ERE004)$/, insteadOf: '10.1126/science.aav4040' },
  { doi: '10.1038/s41598-026-34996-7', label: /_HiradoIsland_MiddleYayoi_Neshiko\d/, insteadOf: '10.1126/sciadv.abh2419' },
  { doi: '10.1186/s13059-026-04277-7', label: /^Finland_Pernio_Yliskyla_/, insteadOf: '10.61258/mt.128729' },
  { doi: '10.1038/s41598-023-45612-3', label: /^Luxembourg_Altwies_BellBeaker_ALW\d$/, insteadOf: '10.1038/nature25738' },
  { doi: '10.1002/ajpa.24236', label: /^SouthAfrica_VaalkransShelter_/, insteadOf: '10.1038/s41586-023-06770-6' },
  { doi: '10.1186/s13059-023-03013-9', label: /^Poland_Lutomiersk_/ },
  { doi: '10.1038/s41467-023-40072-9', label: /^Poland_BA_(?=(?:Trzciniec|Mierzanowice|Strzyzow|Komarow|Iwno)_)/, insteadOf: '10.1186/s13059-026-03969-4' },
  { doi: '10.1016/j.isci.2026.117783', label: /^Italy_Abruzzo_Amiternum_/, insteadOf: '10.1126/science.aay6826' },
  { doi: '10.1186/s13059-025-03707-2', label: /^Portugal_Centro_(?:LateMedieval|EarlyModern)_/ },
]);

/** Group name without date bins, strata, or library suffixes. */
function groupStem(groupId) {
  return groupId
    .replace(/_p\d{1,5}B?CE(?=_|$)/g, '')
    .replace(/\.(?:AG|SG|DG|TW|HO)(?=_|$)/gi, '')
    .replace(/_(?:s\d{1,2}|w5)$/i, '');
}

/** Study by group name for sites that a paper outside the archives names, with its evidence in the file. */
function readLabelStudies() {
  const text = readFileSync(new URL('./m89-label-studies.tsv', import.meta.url), 'utf8');
  return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => l.split('\t')).map(([label, doi]) => ({ stem: groupStem(label), doi }));
}

/** Give rows the study that their group label identifies, when they cite only the AADR data descriptor or a wrong study. */
export function adoptLabelCitation(rows, named = readLabelStudies()) {
  let count = 0;
  for (const row of rows) {
    const stem = groupStem(row.groupId);
    // A burial with a study of its own keeps it.
    const isOpen = row.epoch !== 'modern' && row.primaryDoi === AADR_DESCRIPTOR_DOI;
    const site = isOpen && named.find(s => (stem === s.stem || stem.startsWith(`${s.stem}_`)));
    const study = LABEL_STUDIES.find(s => s.label.test(row.groupId) && [AADR_DESCRIPTOR_DOI, s.insteadOf].includes(row.primaryDoi)) || site;
    if (!study) continue;
    Object.assign(row, { primaryDoi: study.doi, dois: [study.doi] });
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

/** Rows whose paper only reused the genome take the study of the archive person they name. */
export function citeOriginalStudy(rows, personByPin, citedDois) {
  let count = 0;
  for (const row of rows.filter(isRepublished)) {
    const doi = personByPin.get(row)?.dois.find(d => !DATASETS.has(d) && citedDois.has(d)) ?? AADR_DESCRIPTOR_DOI;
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

/** Carthage's town Kerkouane was given up about 250 BCE, so its burials dated CE have lost their minus sign. */
export function correctPunicDates(rows) {
  const wrong = rows.filter(r => r.epoch !== 'modern' && r.dateMeanCe > 0 && /kerkou[ae]ne/i.test(r.site));
  for (const r of wrong) {
    const groupId = r.groupId.replace(/_p(\d+)CE(?=_|$)/, '_p$1BCE');
    Object.assign(r, { dateMeanCe: -r.dateMeanCe, cal14cMinCe: -Math.abs(r.cal14cMaxCe), cal14cMaxCe: -Math.abs(r.cal14cMinCe), epoch: epochOf(-r.dateMeanCe), display: r.display.replace(r.groupId, () => groupId), groupId });
  }
  return wrong.length;
}

const outside = (lat, lon, deg = 0.8) => r => Math.hypot(r.lat - lat, r.lon - lon) > deg;

/**
 * Rows that an earlier build placed by matching part of a word, or by a culture named after a village.
 * Positions come from the archives or from the cited study. The islands and Lower Austria take the middle of
 * the area, so a row already there keeps its place.
 */
const PLACE_ERRATA = Object.freeze([
  [/^Spain_Cordoba_Lucena/, { country: 'Spain', site: 'Lucena (Andalusia, Córdoba)', lat: 37.41, lon: -4.48, worldScope: 'europe' }],
  [/^Austria_Lower_Unetice/, { country: 'Austria', site: 'Lower Austria', lat: 48.55, lon: 16.65, worldScope: 'europe' }, r => r.site !== 'Lower Austria' && !/\(Lower Austria\)$/.test(r.site)],
  [/^Poland_GreaterPoland_LekiMale/, { country: 'Poland', site: 'Łęki Małe', lat: 52.143, lon: 16.538, worldScope: 'europe' }],
  [/^Denmark_Baltic_Bornholm/, { country: 'Denmark', site: 'Bornholm', lat: 55.1, lon: 14.9, worldScope: 'europe' }, outside(55.1, 14.9)],
  [/^Sweden_Baltic_Oland/, { country: 'Sweden', site: 'Öland', lat: 56.7, lon: 16.6, worldScope: 'europe' }, outside(56.7, 16.6)],
  [/^Ireland_Megalithic_prs/, { country: 'Ireland', site: 'Primrose Grange', lat: 54.2469, lon: -8.5561, worldScope: 'europe' }],
  [/^Bulgaria_AquaeCalidae/, { site: 'Aquae Calidae' }],
  [/^Spain_Malaga_Calle_Rosarito/, { site: 'Calle Rosarito (Málaga)' }],
  [/^Denmark_Baltic_Zealand/, { country: 'Denmark', site: 'Zealand', lat: 55.5, lon: 11.8, worldScope: 'europe' }, outside(55.5, 11.8)],
  [/^Finland_.*Levanluhta/, { country: 'Finland', site: 'Levänluhta', lat: 62.95, lon: 22.41, worldScope: 'europe' }],
  [/^Serbia_IronGates_.*_vlasa\d+_mkdupr$/, { site: 'Vlasac', lat: 44.5331, lon: 22.0499 }],
  [/^Japan_Chiba_Kosaku_Shell_Midden/, { site: 'Kosaku Shell Mound (Chiba, Funabashi)', lat: 35.717, lon: 139.96 }],
  [/^Slovakia_N_i24871$/, { site: 'Slovakia' }],
  [/_Kisapostag_s(?:6|13)_bc_/, { site: 'Balatonkeresztúr-Réti-dűlő', lat: 46.699, lon: 17.372 }],
  [/^Mongolia_Late_Xiongnu_TAK006$/, { site: 'Takhiltyn-Khotgor-1 (Khovd Province, Mankhan District)', lat: 47.4031, lon: 92.1049, dateMeanCe: 5, cal14cMinCe: -45, cal14cMaxCe: 55 }],
  [/^Mongolia_Late_Xiongnu_tak\d/, { site: 'Takhiltyn-Khotgor-1 (Khovd Province, Mankhan District)', lat: 47.4031, lon: 92.1049 }],
  // No open source has these two numbers, so the site and the study of an older table are not confirmed.
  [/^England_Roman_i14491_i14492$/, { site: 'United Kingdom', lat: 52.5, lon: -1.5, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] }, r => r.primaryDoi !== AADR_DESCRIPTOR_DOI],
  // Dates that the study of each burial gives for its sample code.
  [/^Portugal_Centro_MN_pt_222(?:00|04|07|12|13)_|^Portugal_Centro_MN_pt_22194_/, { epoch: 'prehistoric', dateMeanCe: -3088, cal14cMinCe: -3263, cal14cMaxCe: -2913 }],
  [/^Ukraine_Igren_BA_neo510(?=_|$)/, { epoch: 'medieval', dateMeanCe: 1350, cal14cMinCe: 1300, cal14cMaxCe: 1400, groupId: 'Ukraine_Igren_Medieval_neo510' }],
  [/_UstIda_Isakovo_LN_CGG024511$/, { epoch: 'prehistoric', dateMeanCe: -3573, cal14cMinCe: -3768, cal14cMaxCe: -3377 }],
  [/_Gionbara_.*_gb_3_3_/, { dateMeanCe: -2000, cal14cMinCe: -2124, cal14cMaxCe: -1876 }],
  [/_Gionbara_.*_gb_3_9_/, { dateMeanCe: -2242, cal14cMinCe: -2345, cal14cMaxCe: -2138 }],
  // Grave 4/6 of Aru Manara has a radiocarbon date of 51 BCE to 76 CE. An older table took it for a man of 1855.
  [/^Indonesia_North Moluccas_ama004$/, { site: 'Aru Manara (North Moluccas, Morotai)', epoch: 'iron_age', dateMeanCe: 4, cal14cMinCe: -51, cal14cMaxCe: 76, groupId: 'Indonesia_Morotai_AruManara_ama004' }],
  [/^MD_/, { country: 'Greenland' }, r => r.country === 'United Kingdom' && r.lon < -40],
  // The archive package gives this cave the position of its namesake in Arizona.
  [/^LaVentanaCave_/, { country: 'Mexico', site: 'La Ventana Cave (Chihuahua, Sierra Tarahumara)', lat: 27, lon: -107.25, worldScope: 'americas' }],
  // A radiocarbon date of 3504 to 3348 BCE contradicts this label.
  [/^Czech_IA_Hallstatt_o_i16092$/, { groupId: 'Czech_Eneolithic_i16092' }],
  [/^Hungary_Conqueror_[Cc]ommoner_sh_?(?:12|98|66)(?=_)/, { site: 'Sárrétudvari-Hízóföld (Hajdú-Bihar County)', lat: 47.3053, lon: 21.2141 }],
  [/^Hungary_LateAvar\.SG_obh_52_/, { site: 'Orosháza-Béketsz-Homokbánya (Békés County)', lat: 46.5999, lon: 20.7384 }],
  [/^Thailand_BanChiang_BAIA_I2948/, { country: 'Vietnam', site: 'Nui Nap', lat: 19.8, lon: 105.78, worldScope: 'southeast_asia', groupId: 'Vietnam_NuiNap_BAIA_I2948' }],
  [/^Spain_Girona_Pla_de_l'?Horta/, { country: 'Spain', site: "Pla de l'Horta", lat: 42.0166, lon: 2.8149, worldScope: 'europe' }],
  [/^Spain_Zaragoza_[ÉE]pila/, { country: 'Spain', site: 'Las Lomas del Molino (Épila)', lat: 41.6, lon: -1.28, worldScope: 'europe' }],
  [/^Italy_Calabria_GrottaDellaMonaca/, { country: 'Italy', site: 'Grotta della Monaca', lat: 39.62, lon: 16.01, worldScope: 'europe' }],
  [/^Portugal_Centro_LateMedieval/, { country: 'Portugal', site: 'Santarém - Rua dos Barcos', lat: 39.23, lon: -8.69, worldScope: 'europe' }],
  [/^Portugal_Centro_EarlyModern/, { country: 'Portugal', site: 'Castelo de Montemor o Velho', lat: 40.176, lon: -8.683, worldScope: 'europe' }],
  [/^Italy_Abruzzo_Amiternum_/, { site: 'Amiternum, Santa Maria in Civitate', lat: 42.4, lon: 13.31 }, outside(42.4, 13.31, 0.1)],
  // Hospital of St John, in use from 1195 to 1511. AADR gives these burials the years 1550 to 1900.
  [/^England_Cambridgeshire_Medieval_EarlyModern_(?:jds\d+|psn31_j05)$/, { site: 'Hospital of St John (Cambridge)', epoch: 'medieval', dateMeanCe: 1353, cal14cMinCe: 1195, cal14cMaxCe: 1511 }],
  [/^China_Shaanxi_Jingbian_preShimao_/, { site: 'Wuzhuangguoliang (Shaanxi)', lat: 37.8206, lon: 109.0506 }, outside(37.8206, 109.0506)],
  [/^China_Shaanxi_Jiangxian_Taosi_/, { site: 'Taosi', lat: 35.88, lon: 111.49 }, outside(35.88, 111.49)],
  [/^China_Gansu_Tianshui_.*DaDiWan/, { site: 'Dadiwan (Gansu, Tianshui)', lat: 34.58, lon: 105.72 }, outside(34.58, 105.72)],
  [/^China_Guizhou_Anshun_Songshan_/, { site: 'Songshan (Guizhou, Anshun)', lat: 26.25, lon: 105.93 }, outside(26.25, 105.93)],
  [/^Poland_Lutomiersk_/, { site: 'Lutomiersk', lat: 51.75, lon: 19.21 }, outside(51.75, 19.21)],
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
    if (!found) continue;
    const fix = typeof found === 'function' ? found(row) : found;
    if (row.epoch === 'modern' && !fix.epoch) continue;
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

/** `claimed.unrepresented` holds the keys of people without a row, and `claimed.pins` the rows that have a person. */
export function harvestArchivePins(people, corpusRows, claimed) {
  const ancient = corpusRows.filter(r => r.epoch !== 'modern');
  const byCountry = Map.groupBy(ancient, r => r.country);
  const pinsWithoutPerson = ancient.filter(r => r.n === 1 && !claimed.pins.has(r));
  const byId = indexPeople(people);
  const holding = new Set();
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
    if (p.dateDoubt) { reject('date-in-doubt'); continue; }
    if (hi - lo > MAX_DATE_SPAN_YEARS) { reject('date-span'); continue; }
    if (!p.isDirect && labelConflictsWithDate(p.group, date)) { reject('label-date-conflict'); continue; }
    if (p.possibleTwin) { reject('possible-archive-twin'); continue; }
    const sameCountry = nearest(byCountry.get(country) ?? [], p, () => true);
    if (sameCountry.deg > MAX_NEIGHBOR_DEG) { reject('coordinates-far-from-country'); continue; }
    // A corpus pin with an unrecognised name at this place and date may already be this person. It can only be one.
    // A pin with another number of the same series, as "cl23" for CL25, is somebody else.
    const series = new Set(p.ids.map(id => id.replace(/\d.*$/, '')).filter(Boolean));
    const holder = pinsWithoutPerson.find(
      r =>
        !holding.has(r) && !series.has(nameSeries(r)) && Math.abs(r.lat - p.lat) <= 0.05 && Math.abs(r.lon - p.lon) <= 0.05 &&
        r.cal14cMinCe - 100 <= hi && r.cal14cMaxCe + 100 >= lo &&
        (p.dois.includes(r.primaryDoi) || r.primaryDoi === AADR_DESCRIPTOR_DOI),
    );
    if (holder) { holding.add(holder); reject('possible-corpus-twin'); continue; }

    const site = siteLabel(p.site, p, byCountry.get(country), country);
    const group = slug(p.group);
    const labelled = p.archives.includes('aadr') || foldPlace(group).startsWith(foldPlace(country));
    const groupId = `${labelled ? '' : `${slug(country)}_`}${group}_${sampleSlug(p.name)}`;
    const y = /^[A-T](?:[A-Z0-9]{0,3}-[A-Za-z0-9]+|\d[A-Za-z0-9]*~?)$/.test(p.y) && p.sex === 'M' ? p.y : '';
    const mt = /^[A-Z]/.test(p.mt) ? p.mt.replace(/\s+/g, '') : '';
    const pin = {
      id: `archive_${foldPlace(p.ids[0])}_${pins.length}`, track: 'track_b', display: standardDisplay({ country, site, groupId }), epoch,
      worldScope: sameCountry.row.worldScope, country, site, groupId,
      lat: Number(p.lat.toFixed(4)), lon: Number(p.lon.toFixed(4)), n: 1, effectiveN: 1,
      dateMeanCe: date, cal14cMinCe: lo, cal14cMaxCe: hi,
      isOutlier: false, excludeFromKde: true, isMinorityDiasporaEnclave: /african/i.test(group) && epoch === 'early_modern',
      primaryDoi: doi, dois: [doi], spdx: 'CC-BY-4.0', coords: null, m26Horizon: null, m68Subgroup: null,
      ...(y ? { ySubcladeShares: { [y]: 1 } } : {}), ...(mt ? { mtSubcladeShares: { [mt]: 1 } } : {}),
    };
    // A label that does not lead back to its person could count somebody twice in the next build.
    if (personNamedBy(pin, byId) !== p) { reject('name-not-unique'); continue; }
    pins.push(pin);
  }
  return { pins, rejected };
}
