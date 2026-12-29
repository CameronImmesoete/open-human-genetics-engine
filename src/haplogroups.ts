import type {
  AncientCohort,
  CitationRecord,
  HaplogroupGranularity,
  HaplogroupKeyEntry,
  HaplogroupKrigingResult,
  HaplogroupMapPoint,
  MapEpoch,
  MapPieSlice,
  MapRegionId,
  ModernPopulation,
  WorldScopeId,
} from './types.js';
import { G25_CITATIONS } from './citations.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import { collapseCoLocatedAnchors, filterModernSurfaceAnchors, solveScalarKrigingGrid } from './kriging.js';
import { cohortMatchesEpoch } from './solver.js';
import {
  isEuropeanLandOutsideMena,
  MAP_REGION_BOUNDS,
  resolveSettlementEpoch,
  resolveValidatedGridSize,
} from './worldGeo.js';
import {
  CANONICAL_Y_SUBCLADE_IDS,
  dedupeLeadingCountryPrefix,
  isRawLongIsoggYClade,
  normalizeYCladeKey,
  normalizeYSubcladeShares,
  RAW_LONG_ISOGG_Y_CLADE_RE,
} from './yCladeNormalizer.js';
import {
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  getPeripheryScopes,
  isExcludedNonMenaCohort,
} from './worldScopes.js';

export {
  CANONICAL_Y_SUBCLADE_IDS,
  dedupeLeadingCountryPrefix,
  isRawLongIsoggYClade,
  normalizeYCladeKey,
  normalizeYSubcladeShares,
  RAW_LONG_ISOGG_Y_CLADE_RE,
};

/** Haplogroup key entry annotated with the WorldScopeIds where it is a primary native lineage. */
export interface ScopedHaplogroupKeyEntry extends HaplogroupKeyEntry {
  readonly worldScopes: readonly WorldScopeId[];
}

/** Mandatory scientific caveat for uniparental Y-DNA geographic distributions. */
export const YDNA_INTERPRETIVE_CAVEAT =
  'Y-chromosome DNA traces only a single direct paternal line (one ancestor out of 2^n biological ancestors n generations ago). Subclade maps summarize historical patrilineal connections and demographic expansions, never deterministic language, nationality, or ethnicity.';

/**
 * Crossref-verified peer-reviewed modern Y-DNA phylogeography citations complementing
 * `G25_CITATIONS` (ancient DNA cohorts) so every haplogroup key entry links to verified primary literature.
 */
export const HAPLOGROUP_CITATIONS: Readonly<Record<string, CitationRecord>> = {
  helgason2000: {
    id: 'helgason2000',
    authors: 'Helgason, A., Sigurdardottir, S., Nicholson, J., ..., & Stefansson, K.',
    year: 2000,
    title: 'Estimating Scandinavian and Gaelic Ancestry in the Male Settlers of Iceland',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/303046',
    url: 'https://doi.org/10.1086/303046',
  },
  myres2011: {
    id: 'myres2011',
    authors: 'Myres, N. M., Rootsi, S., Lin, A. A., ..., & Underhill, P. A.',
    year: 2011,
    title: 'A major Y-chromosome haplogroup R1b Holocene era founder effect in Central and Western Europe',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/ejhg.2010.146',
    url: 'https://doi.org/10.1038/ejhg.2010.146',
  },
  busby2012: {
    id: 'busby2012',
    authors: 'Busby, G. B. J., Brisighelli, F., Sanchez-Diz, P., ..., & Capelli, C.',
    year: 2012,
    title: 'The peopling of Europe and the cautionary tale of Y chromosome lineage R-M269',
    journal: 'Proceedings of the Royal Society B',
    doi: '10.1098/rspb.2011.1044',
    url: 'https://doi.org/10.1098/rspb.2011.1044',
  },
  solemorata2017df27: {
    id: 'solemorata2017df27',
    authors: 'Sole-Morata, N., Villaescusa, P., Garcia-Fernandez, C., ..., & Calafell, F.',
    year: 2017,
    title: 'Analysis of the R1b-DF27 haplogroup shows that a large fraction of Iberian Y-chromosome lineages originated recently in situ',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-017-07710-x',
    url: 'https://doi.org/10.1038/s41598-017-07710-x',
  },
  underhill2015: {
    id: 'underhill2015',
    authors: 'Underhill, P. A., Poznik, G. D., Rootsi, S., ..., & Villems, R.',
    year: 2015,
    title: 'The phylogenetic and geographic structure of Y-chromosome haplogroup R1a',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/ejhg.2014.50',
    url: 'https://doi.org/10.1038/ejhg.2014.50',
  },
  rootsi2004: {
    id: 'rootsi2004',
    authors: 'Rootsi, S., Kivisild, T., Benuzzi, G., ..., & Semino, O.',
    year: 2004,
    title: 'Phylogeography of Y-Chromosome Haplogroup I Reveals Distinct Domains of Prehistoric Gene Flow in Europe',
    journal: 'American Journal of Human Genetics',
    doi: '10.1086/422196',
    url: 'https://doi.org/10.1086/422196',
  },
  battaglia2009: {
    id: 'battaglia2009',
    authors: 'Battaglia, V., Fornarino, S., Al-Zahery, N., ..., & Semino, O.',
    year: 2009,
    title: 'Y-chromosomal evidence of the cultural diffusion of agriculture in southeast Europe',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/ejhg.2008.249',
    url: 'https://doi.org/10.1038/ejhg.2008.249',
  },
  semino2004: {
    id: 'semino2004',
    authors: 'Semino, O., Magri, C., Benuzzi, G., ..., & Santachiara-Benerecetti, A. S.',
    year: 2004,
    title: 'Origin, Diffusion, and Differentiation of Y-Chromosome Haplogroups E and J: Inferences on the Neolithization of Europe and Later Migratory Events in the Mediterranean Area',
    journal: 'American Journal of Human Genetics',
    doi: '10.1086/386295',
    url: 'https://doi.org/10.1086/386295',
  },
  cruciani2007: {
    id: 'cruciani2007',
    authors: 'Cruciani, F., La Fratta, R., Trombetta, B., ..., & Scozzari, R.',
    year: 2007,
    title: 'Tracing Past Human Male Movements in Northern/Eastern Africa and Western Eurasia: New Clues from Y-Chromosomal Haplogroups E-M78 and J-M12',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msm049',
    url: 'https://doi.org/10.1093/molbev/msm049',
  },
  solemorata2017em81: {
    id: 'solemorata2017em81',
    authors: 'Sole-Morata, N., Garcia-Fernandez, C., Urasin, V., ..., & Calafell, F.',
    year: 2017,
    title: 'Whole Y-chromosome sequences reveal an extremely recent origin of the most common North African paternal lineage E-M183 (M81)',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-017-16271-y',
    url: 'https://doi.org/10.1038/s41598-017-16271-y',
  },
  chiaroni2010: {
    id: 'chiaroni2010',
    authors: 'Chiaroni, J., King, R. J., Myres, N. M., ..., & Underhill, P. A.',
    year: 2010,
    title: 'The emergence of Y-chromosome haplogroup J1e among Arabic-speaking populations',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/ejhg.2009.166',
    url: 'https://doi.org/10.1038/ejhg.2009.166',
  },
  rootsi2012: {
    id: 'rootsi2012',
    authors: 'Rootsi, S., Myres, N. M., Lin, A. A., ..., & Underhill, P. A.',
    year: 2012,
    title: 'Distinguishing the co-ancestries of haplogroup G Y-chromosomes in the populations of Europe and the Caucasus',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/ejhg.2012.86',
    url: 'https://doi.org/10.1038/ejhg.2012.86',
  },
  rootsi2007: {
    id: 'rootsi2007',
    authors: 'Rootsi, S., Zhivotovsky, L. A., Baldovic, M., ..., & Villems, R.',
    year: 2007,
    title: 'A counter-clockwise northern route of the Y-chromosome haplogroup N from Southeast Asia towards Europe',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/sj.ejhg.5201748',
    url: 'https://doi.org/10.1038/sj.ejhg.5201748',
  },
  mendez2011: {
    id: 'mendez2011',
    authors: 'Mendez, F. L., Karafet, T. M., Krahn, T., ..., & Hammer, M. F.',
    year: 2011,
    title: 'Increased Resolution of Y Chromosome Haplogroup T Defines Relationships among Populations of the Near East, Europe, and Africa',
    journal: 'Human Biology',
    doi: '10.1353/hub.2011.a427992',
    url: 'https://doi.org/10.1353/hub.2011.a427992',
  },
  grugni2019: {
    id: 'grugni2019',
    authors: 'Grugni, V., Raveane, A., Ongaro, L., ..., & Semino, O.',
    year: 2019,
    title: 'Analysis of the human Y-chromosome haplogroup Q characterizes ancient population movements in Eurasia and the Americas',
    journal: 'BMC Biology',
    doi: '10.1186/s12915-018-0622-4',
    url: 'https://doi.org/10.1186/s12915-018-0622-4',
  },
  karmin2015: {
    id: 'karmin2015',
    authors: 'Karmin, M., Saag, L., Vicente, M., ..., & Kivisild, T.',
    year: 2015,
    title: 'A recent bottleneck of Y chromosome diversity coincides with a global change in culture',
    journal: 'Genome Research',
    doi: '10.1101/gr.186684.114',
    url: 'https://doi.org/10.1101/gr.186684.114',
  },
  poznik2016: {
    id: 'poznik2016',
    authors: 'Poznik, G. D., Xue, Y., Mendez, F. L., ..., & Tyler-Smith, C.',
    year: 2016,
    title: 'Punctuated bursts in human male demography inferred from 1,244 worldwide Y-chromosome sequences',
    journal: 'Nature Genetics',
    doi: '10.1038/ng.3559',
    url: 'https://doi.org/10.1038/ng.3559',
  },
};

/** Resolve any citationId referenced by a haplogroup entry from either G25_CITATIONS or HAPLOGROUP_CITATIONS. */
export function resolveHaplogroupCitation(id: string): CitationRecord | undefined {
  if (Object.hasOwn(HAPLOGROUP_CITATIONS, id)) return HAPLOGROUP_CITATIONS[id];
  if (Object.hasOwn(G25_CITATIONS, id)) return G25_CITATIONS[id];
  return undefined;
}

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/**
 * Phylogenetic macro-haplogroup key entries using conventional population-genetics color coding
 * (R1b = red, R1a = yellow/gold, I1/I2 = blue/cyan, E1b1b = green, J2 = purple),
 * with every foreground ink verified >= 4.5:1 WCAG AA contrast.
 */
export const HAPLOGROUP_MACRO_KEY: readonly ScopedHaplogroupKeyEntry[] = [
  {
    id: 'R1b',
    label: 'R1b (M269 / L51)',
    macroGroup: 'R1b',
    isMacro: true,
    synonyms: ['R1b1a1b', 'M269', 'L51'],
    associatedLabel: 'Western Steppe / Bell Beaker & Atlantic-Central Europe',
    geographicPeak: 'Western, Central & Atlantic Europe',
    horizon: 'Yamnaya -> Bell Beaker (2600 BCE onward)',
    color: '#dc2626',
    ink: '#ffffff',
    explanation:
      'Dominant paternal lineage across Western Europe. Splits into geographically distinct regional branches (U106/S21, U152/S28, L21/S145, DF27, and eastern Z2103) that separate Germanic, Celtic, Italic, and Iberian paternal histories.',
    citationIds: ['olalde2018', 'olalde2026', 'mccoll2026'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'R1a',
    label: 'R1a (M417)',
    macroGroup: 'R1a',
    isMacro: true,
    synonyms: ['R1a1a', 'M17', 'M417'],
    associatedLabel: 'Corded Ware -> Balto-Slavic, Nordic & Steppe Iranic',
    geographicPeak: 'Eastern Europe, Scandinavia, Central & South Asia',
    horizon: 'Corded Ware / Battle Axe & Sintashta (2900 BCE onward)',
    color: '#eab308',
    ink: '#010133',
    explanation:
      'Expanded rapidly with the Corded Ware and Sintashta horizons. Deep subclades cleanly separate Scandinavian Z284, Central-West Slavic M458, Balto-Slavic Z280, and Steppe Iranic / Indo-Iranian Z93.',
    citationIds: ['haak2015', 'malmstrom2019', 'gretzinger2025', 'narasimhan2019'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'global'],
  },
  {
    id: 'I1',
    label: 'I1 (M253)',
    macroGroup: 'I1',
    isMacro: true,
    synonyms: ['I-M253', 'I-DF29'],
    associatedLabel: 'Nordic Bronze Age / Germanic Core',
    geographicPeak: 'Scandinavia, Denmark, Northern Germany & England',
    horizon: 'Nordic Bronze Age -> Iron Age Germanic expansion',
    color: '#1d4ed8',
    ink: '#ffffff',
    explanation:
      'Signature paternal lineage of Iron Age Scandinavia and the North, East, and West Germanic migrations. Reaches 30% to 40% in modern Sweden, Denmark, and Norway while remaining rare (< 3%) in unmixed Iron Age Gaulish burials.',
    citationIds: ['mccoll2026', 'rodriguezvarela2023', 'gretzinger2022'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'I2',
    label: 'I2 (M438 / I2a)',
    macroGroup: 'I2',
    isMacro: true,
    synonyms: ['I-M438', 'I2a1', 'I2a2'],
    associatedLabel: 'European Hunter-Gatherer -> Funnelbeaker Germanic, Early Slavic & Sardinian',
    geographicPeak: 'Dinaric Balkans, North Sea / Lower Saxony, Sardinia & Ukraine',
    horizon: 'Mesolithic WHG -> Funnelbeaker (I2a2a-M223), Sardinia (I2a1a-M26) & Early Slavic (I2a-L621)',
    color: '#0369a1',
    ink: '#ffffff',
    explanation:
      'Pre-Neolithic European paternal clade split sharply by subclade: I2a2a-M223 tracks Funnelbeaker (TRB) and North Sea / Germanic survival, I2a-L621 (CTS10228) expanded massively during the Early Slavic migration into the Balkans, and I2a1a-M26 anchors Nuragic and modern Sardinia.',
    citationIds: ['rootsi2004', 'olalde2026', 'gretzinger2025', 'moots2023'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'E1b1b',
    label: 'E1b1b (M215)',
    macroGroup: 'E1b1b',
    isMacro: true,
    synonyms: ['E-M215', 'E-M78', 'E-V13', 'E-M81'],
    associatedLabel: 'Paleo-Balkan / Thracian-Aegean, Horn of Africa & North African',
    geographicPeak: 'Balkans, Greece, Horn of Africa, Egypt & Maghreb',
    horizon: 'Bronze/Iron Age Balkan (E-V13), Horn (E-V32) & Maghreb (E-M81)',
    color: '#15803d',
    ink: '#ffffff',
    explanation:
      'Includes distinct regional expansions: E-V13 (hallmark of Iron Age Thracian and modern Albanian/Greek/Bulgarian paternal pools), E-M81 (hallmark of Amazigh / Maghreb North Africa), and E-M78/V32 in Egypt and the Horn of Africa.',
    citationIds: ['lazaridis2022', 'ringbauer2025', 'cruciani2007'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'J2',
    label: 'J2 (M172)',
    macroGroup: 'J2',
    isMacro: true,
    synonyms: ['J-M172', 'J2a', 'J2b-L283'],
    associatedLabel: 'Aegean / Anatolian / Illyrian-Adriatic & Iranian Plateau',
    geographicPeak: 'Greece, Anatolia, Southern Italy, Caucasus, Iran & South Asia',
    horizon: 'Bronze Age Aegean-Anatolian (J2a) & Illyrian (J2b-L283)',
    color: '#7e22ce',
    ink: '#ffffff',
    explanation:
      'Major Eastern and Central Mediterranean and West/South Asian lineage. Subclade J2b-L283 strongly marks Bronze/Iron Age Illyrian and Western Balkan burials, whereas J2a peaks in Minoan/Mycenaean Greece, Anatolia, Southern Italy, Iran, and the Caucasus.',
    citationIds: ['lazaridis2022', 'skourtanioti2023', 'patterson2022'],
    worldScopes: ['europe', 'mena', 'south_asia', 'global'],
  },
  {
    id: 'G2a',
    label: 'G2a (P15 / M201)',
    macroGroup: 'G2a',
    isMacro: true,
    synonyms: ['G-P15', 'G-M201', 'G2a2b', 'G-L497'],
    associatedLabel: 'Early European Farmer / Alpine & Caucasus',
    geographicPeak: 'Caucasus, Alps, Sardinia, Tyrol & Southern Europe',
    horizon: 'Anatolian Neolithic farming expansion (6500 BCE)',
    color: '#0f766e',
    ink: '#ffffff',
    explanation:
      'Primary paternal lineage of Early European Farmers (including Alpine Iceman Otzi and Hallstatt Central Celtic sites) and modern Caucasus populations such as Georgians.',
    citationIds: ['gretzinger2024', 'lazaridis2022', 'fischer2022'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'N1c',
    label: 'N1c (Tat / M46)',
    macroGroup: 'N1c',
    isMacro: true,
    synonyms: ['N1a1', 'N-M46', 'N-Tat', 'N-L392'],
    associatedLabel: 'Finnic / Uralic, Siberian & Eastern Baltic',
    geographicPeak: 'Finland, Estonia, Latvia, Lithuania, Siberia & Northern China',
    horizon: 'Late Bronze / Iron Age Uralic & Siberian dispersal',
    color: '#c2410c',
    ink: '#ffffff',
    explanation:
      'Characteristic lineage of Finnic, Baltic, and Siberian paternal ancestry (up to 60% in Finland and 40% in Lithuania/Latvia, plus Yakut and Northern Sinitic minority lineages).',
    citationIds: ['saag2019', 'lamnidis2018', 'mittnik2018', 'karmin2015'],
    worldScopes: ['europe', 'east_asia', 'global'],
  },
  {
    id: 'J1',
    label: 'J1 (M267)',
    macroGroup: 'J1',
    isMacro: true,
    synonyms: ['J1-M267', 'J-M267', 'J-P58'],
    associatedLabel: 'Levantine / Arabian & Near Eastern',
    geographicPeak: 'Arabian Peninsula, Levant, Mesopotamia & Horn of Africa',
    horizon: 'Bronze/Iron Age Semitic & Levantine expansions',
    color: '#a21caf',
    ink: '#ffffff',
    explanation:
      'Dominant paternal haplogroup of the Arabian Peninsula and a major component of the ancient and modern Levant, Mesopotamia, and the Horn of Africa.',
    citationIds: ['chiaroni2010', 'lazaridis2022', 'antonio2019'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'T',
    label: 'T (M184)',
    macroGroup: 'T',
    isMacro: true,
    synonyms: ['T-M184', 'T1a'],
    associatedLabel: 'Eastern Mediterranean / Red Sea / Horn & Maritime Trade',
    geographicPeak: 'Horn of Africa, Levant, Egypt, Southern Italy & South Asia',
    horizon: 'Neolithic / Maritime Mediterranean & Red Sea networks',
    color: '#be185d',
    ink: '#ffffff',
    explanation:
      'Widespread Near Eastern, Horn of Africa, and maritime Mediterranean lineage observed from Somalia, Egypt, and the Levant across Southern Italy and India.',
    citationIds: ['mendez2011', 'lazaridis2022'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'south_asia', 'global'],
  },
  {
    id: 'Other',
    label: 'Q / O / C / D / Other',
    macroGroup: 'Other',
    isMacro: true,
    synonyms: ['Q-M242', 'O-M175', 'C-M130', 'H-L901'],
    associatedLabel: 'Minor & Cross-Regional Lineages',
    geographicPeak: 'Global cross-regional trace clades',
    horizon: 'Residual macro lineages outside regional primary panels',
    color: '#475569',
    ink: '#ffffff',
    explanation:
      'Aggregates minor and residual Y-chromosome lineages not broken out separately in a regional view.',
    citationIds: ['damgaard2018', 'karmin2015'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas', 'global'],
  },
  {
    id: 'O',
    label: 'O (M175)',
    macroGroup: 'O',
    isMacro: true,
    synonyms: ['O-M175', 'O1a', 'O1b', 'O2'],
    associatedLabel: 'East & Southeast Asian Core (Sinitic, Austronesian, Austroasiatic, Kra-Dai, Japonic-Koreanic)',
    geographicPeak: 'China, Korea, Japan, Vietnam, Thailand, Taiwan & Island SEA',
    horizon: 'Holocene Yellow River, Yangtze & Austronesian agricultural expansions',
    color: '#0369a1',
    ink: '#ffffff',
    explanation:
      'Modal paternal lineage across East and Southeast Asia (70% to 85% of male lineages). Deep branches cleanly separate Austronesian/Coastal O1a-M119, Austroasiatic/Kra-Dai/Japonic-Koreanic O1b-M268, and Sino-Tibetan O2-M122.',
    citationIds: ['karmin2015', 'poznik2016', 'wang2021eas'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'global'],
  },
  {
    id: 'C',
    label: 'C (M130)',
    macroGroup: 'C',
    isMacro: true,
    synonyms: ['C-M130', 'C2-M217', 'C1-F3393'],
    associatedLabel: 'Eastern Steppe Mongolic-Tungusic, Oceanian & Paleolithic Asian',
    geographicPeak: 'Mongolia, Kazakhstan, Siberia, Polynesia & Australia',
    horizon: 'Paleolithic coastal dispersal (C1) & Eastern Steppe expansion (C2-M217)',
    color: '#0e7490',
    ink: '#ffffff',
    explanation:
      'Encompasses both the major Mongolic, Tungusic, and Kazakh Steppe lineage C2-M217 (plus Na-Dene C2b in North America) and deep Oceanian/Polynesian and Jomon C1 branches.',
    citationIds: ['karmin2015', 'poznik2016', 'jeong2020'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'americas', 'global'],
  },
  {
    id: 'D',
    label: 'D (M174)',
    macroGroup: 'D',
    isMacro: true,
    synonyms: ['D-M174', 'D1a-M174', 'D1a2a', 'D1a1'],
    associatedLabel: 'Tibetan Highland, Jomon / Japanese & Andamanese',
    geographicPeak: 'Tibet (~45%), Japan (~33%) & Andaman Islands',
    horizon: 'Deep East Eurasian Paleolithic -> Jomon & Tibetan Plateau',
    color: '#4f46e5',
    ink: '#ffffff',
    explanation:
      'Deep East Eurasian paternal haplogroup preserved at high frequency in two iconic island and highland refugia: Jomon-descended Japanese (D1a2a-M55) and Tibetan Plateau populations (D1a1-M15/P99).',
    citationIds: ['karmin2015', 'poznik2016', 'cooke2021'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'global'],
  },
  {
    id: 'H',
    label: 'H (M69 / L901)',
    macroGroup: 'H',
    isMacro: true,
    synonyms: ['H-M69', 'H1a-M82', 'H-L901'],
    associatedLabel: 'Indigenous South Asian (Dravidian & Indo-Aryan)',
    geographicPeak: 'Southern, Central & Western India and Sri Lanka',
    horizon: 'Deep Holocene South Asian lineage -> Indus & Peninsular India',
    color: '#b45309',
    ink: '#ffffff',
    explanation:
      'Characteristic indigenous South Asian paternal lineage reaching 20% to 35% across Tamil, Telugu, Malayalam, and Central Indian populations and widespread across both Dravidian and Indo-Aryan groups.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'global'],
  },
  {
    id: 'L',
    label: 'L (M20)',
    macroGroup: 'L',
    isMacro: true,
    synonyms: ['L-M20', 'L1a-M27', 'L1b-M317'],
    associatedLabel: 'Indus Periphery, Western/Southern South Asia & Iranian Plateau',
    geographicPeak: 'Pakistan, Gujarat, Tamil Nadu, Balochistan & Iran',
    horizon: 'Indus Valley / Iranian Plateau Neolithic-Bronze Age network',
    color: '#0f766e',
    ink: '#ffffff',
    explanation:
      'Major South Asian and Eastern Iranian Plateau lineage (L1a-M27 and L1a-M357) linking Indus-region populations, Dravidian South India, and Balochi/Iranic groups.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'mena', 'global'],
  },
  {
    id: 'R2',
    label: 'R2 (M479)',
    macroGroup: 'R2',
    isMacro: true,
    synonyms: ['R2-M479', 'R2a-M124'],
    associatedLabel: 'South Asian & Eastern Iranian Plateau',
    geographicPeak: 'Eastern/Southern India, Bengal, Sri Lanka & Iran',
    horizon: 'Pre-Steppe South/Central Asian R2 dispersal',
    color: '#9a3412',
    ink: '#ffffff',
    explanation:
      'Sister macro-clade of R1, centered in South Asia (10% to 20% in Bengal, Andhra, and Sri Lanka) with lower frequencies across Iran and Central Asia.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'mena', 'global'],
  },
  {
    id: 'E1b1a',
    label: 'E1b1a (M2 / V38)',
    macroGroup: 'E1b1a',
    isMacro: true,
    synonyms: ['E-M2', 'E-V38', 'E-P252', 'E-U175'],
    associatedLabel: 'West African Niger-Congo & Bantu Expansion',
    geographicPeak: 'West, Central, East & Southern Africa (>75%)',
    horizon: 'Holocene West African farming -> Bantu Iron Age expansion',
    color: '#166534',
    ink: '#ffffff',
    explanation:
      'Overwhelmingly dominant paternal lineage of West, Central, and Bantu-speaking East and Southern Africa (80% to 95% in Yoruba, Mandinka, Luhya, and Zulu cohorts).',
    citationIds: ['karmin2015', 'poznik2016', 'skoglund2017afr'],
    worldScopes: ['sub_saharan_africa', 'americas', 'global'],
  },
  {
    id: 'A',
    label: 'A (M91 / M13)',
    macroGroup: 'A',
    isMacro: true,
    synonyms: ['A-M13', 'A1b1b2b', 'A3b2'],
    associatedLabel: 'Deep African Root Lineages (Khoisan & Nilotic)',
    geographicPeak: 'Southern Africa (San/Khoisan), South Sudan & Horn of Africa',
    horizon: 'Deepest branching human Y-chromosome lineages in Africa',
    color: '#713f12',
    ink: '#ffffff',
    explanation:
      'Represents the deepest basal branches of the global human Y-chromosome phylogeny, peaking among Southern African Khoisan foragers (A1b1b2a-M51) and East African Nilotic pastoralists (A1b1b2b-M13).',
    citationIds: ['karmin2015', 'poznik2016', 'skoglund2017afr'],
    worldScopes: ['sub_saharan_africa', 'global'],
  },
  {
    id: 'B',
    label: 'B (M60)',
    macroGroup: 'B',
    isMacro: true,
    synonyms: ['B-M60', 'B2a-M150', 'B2b-M112'],
    associatedLabel: 'Central & Southern African Forager & East African',
    geographicPeak: 'Central African Rainforest, Southern Africa (San) & East Africa',
    horizon: 'Deep African Holocene forager & pastoralist lineages',
    color: '#92400e',
    ink: '#ffffff',
    explanation:
      'Ancient African lineage prominent among Central African rainforest foragers (Mbuti, Biaka, Baka), Khoe-San, Hadza, and East/Southern African Bantu-contact groups.',
    citationIds: ['karmin2015', 'poznik2016', 'lipson2020afr'],
    worldScopes: ['sub_saharan_africa', 'global'],
  },
  {
    id: 'Q',
    label: 'Q (M242)',
    macroGroup: 'Q',
    isMacro: true,
    synonyms: ['Q-M242', 'Q-M3', 'Q-L54'],
    associatedLabel: 'Indigenous Americas & Siberian / Central Asian',
    geographicPeak: 'Indigenous Americas (>80%), Siberia & Central Asia',
    horizon: 'Paleolithic Beringian dispersal -> Pan-American Q-M3 founder',
    color: '#4338ca',
    ink: '#ffffff',
    explanation:
      'Modal paternal lineage of Indigenous North, Central, and South American populations (via founder subclade Q1b1a1a-M3) and recurrent across Siberia and Central Asia.',
    citationIds: ['grugni2019', 'karmin2015', 'poznik2016', 'morenomayar2018'],
    worldScopes: ['americas', 'east_asia', 'south_asia', 'global'],
  },
  {
    id: 'S/M',
    label: 'S / M (K2b1)',
    macroGroup: 'S/M',
    isMacro: true,
    synonyms: ['M-P256', 'S-B254', 'K2b1'],
    associatedLabel: 'Papuan, Melanesian & Sahul Indigenous',
    geographicPeak: 'Papua New Guinea Highlands (~75%), Melanesia & Australia',
    horizon: 'Late Pleistocene Sahul settlement -> New Guinea Highlands',
    color: '#6d28d9',
    ink: '#ffffff',
    explanation:
      'Endemic Sahul / Near Oceanian K2b1 paternal lineages (M-P256 and S-B254) dominating Highland Papuan and Melanesian male gene pools.',
    citationIds: ['karmin2015', 'skoglund2016oc'],
    worldScopes: ['southeast_asia', 'global'],
  },
];

/**
 * Deep Y-DNA subclade interpretive key: turns broad haplogroups like R1b, R1a, I2, E1b1b,
 * and J2 into archaeologically informative branches with explicit SNP synonyms (e.g. R1b-U106 = S21,
 * I2a2a-M223 = Germanic / Funnelbeaker TRB). Uses conventional phylogenetic color families.
 */
export const HAPLOGROUP_SUBCLADE_KEY: readonly ScopedHaplogroupKeyEntry[] = [
  {
    id: 'R1b-U106',
    label: 'R1b-U106 (S21)',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['S21', 'M405', 'R1b1a1b1a1a1'],
    associatedLabel: 'Germanic / North Sea & Lower Rhine',
    geographicPeak: 'Netherlands (Friesland), Lower Saxony, Denmark, England',
    horizon: 'Lower Rhine Bell Beaker -> Iron Age Germanic & Anglo-Saxon',
    color: '#dc2626',
    ink: '#ffffff',
    explanation:
      'R1b-U106 (phylogenetically identical to S21 and M405) is the signature R1b branch of West and North Germanic populations. Peaks around 35% in Friesland and 24% to 30% across Northern Germany, Denmark, and Anglo-Saxon England, distinguishing Bell Beaker-rich Germanic lineages from Gaulish R1b-U152.',
    citationIds: ['myres2011', 'busby2012', 'mccoll2026', 'olalde2026', 'gretzinger2022'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1b-U152',
    label: 'R1b-U152 (S28)',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['S28', 'PF6570', 'L2', 'Z56'],
    associatedLabel: 'Alpine / Italo-Celtic / Gaulish & Etruscan',
    geographicPeak: 'Northern Italy, Switzerland, Eastern France, Southern Germany',
    horizon: 'Central European Bell Beaker -> Hallstatt, La Tene Gaulish, Latin & Etruscan',
    color: '#b91c1c',
    ink: '#ffffff',
    explanation:
      'R1b-U152 (synonym S28, parent of L2 and Z56) dominates Iron Age Hallstatt, La Tene Gaulish, Etruscan, Picene, and Latin cemeteries. High frequency in modern Southern Germany, Switzerland, France, and Northern Italy tracks Alpine and Iron Age Celtic-Italic continuity.',
    citationIds: ['fischer2022', 'gretzinger2024', 'posth2021', 'olalde2018'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1b-L21',
    label: 'R1b-L21 (S145)',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['S145', 'M529', 'DF13', 'DF49'],
    associatedLabel: 'Insular / Atlantic Celtic (Brittonic & Gaelic)',
    geographicPeak: 'Ireland, Scotland, Wales, Brittany & Western England',
    horizon: 'British & Irish Bell Beaker -> Insular Iron Age Celtic',
    color: '#ef4444',
    ink: '#010133',
    explanation:
      'R1b-L21 (synonyms S145 and M529) exceeds 60% to 80% in modern Ireland, Western Scotland, Wales, and Iron Age Britain (including Durotriges and Picts), with secondary migration into Brittany and early Iceland.',
    citationIds: ['olalde2018', 'patterson2022', 'cassidy2025', 'morez2023', 'helgason2000'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1b-DF27',
    label: 'R1b-DF27',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['S250', 'Z196', 'M167'],
    associatedLabel: 'Iberian / Vasconic & Southwestern European',
    geographicPeak: 'Basque Country (~70%), Spain, Portugal & SW France',
    horizon: 'Iberian Bronze Age turnover -> Celtiberian & Iberian Iron Age',
    color: '#e11d48',
    ink: '#ffffff',
    explanation:
      'Dominant paternal clade of the Iberian Peninsula since the Early Bronze Age (~2000 BCE), reaching ~72% among modern Basques and ~40% to 50% across Spain and Portugal.',
    citationIds: ['solemorata2017df27', 'olalde2019', 'olalde2018'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1b-Z2103',
    label: 'R1b-Z2103',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['CTS1078', 'L23-Eastern', 'PF7562'],
    associatedLabel: 'Yamnaya Steppe -> East Balkan / Anatolian / Armenian',
    geographicPeak: 'Armenia, Albania, Eastern Balkans, Volga-Ural & Anatolia',
    horizon: 'Yamnaya Steppe -> Carpathian-Balkan Bronze/Iron Age & Orontid Armenia',
    color: '#7f1d1d',
    ink: '#ffffff',
    explanation:
      'Eastern brother branch of Western European R1b-L51, directly descended from Yamnaya steppe pastoralists. Frequently recovered in Carpathian/Balkan Iron Age burials (Gomolava, Cinamak) and modern Armenians and Albanians.',
    citationIds: ['haak2015', 'lazaridis2022', 'fibiger2026'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'R1b-Other',
    label: 'R1b-P312 / L51 (Undiff.)',
    macroGroup: 'R1b',
    isMacro: false,
    synonyms: ['P312*', 'L51*', 'L151*', 'DF19'],
    associatedLabel: 'Basal Western R1b (Bell Beaker / NW Europe)',
    geographicPeak: 'Western & Central Europe',
    horizon: 'Early Bell Beaker / Corded Ware L51 dispersal',
    color: '#f87171',
    ink: '#010133',
    explanation:
      'Includes basal P312*, L51*, and rarer parallel branches (such as DF19 and L238) or ancient genomes whose coverage resolves only to the parent R1b-P312 / L51 node.',
    citationIds: ['olalde2018', 'papac2021'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'I1-M253',
    label: 'I1-M253',
    macroGroup: 'I1',
    isMacro: false,
    synonyms: ['I-DF29', 'I-Z58', 'I-Z63', 'I-L22'],
    associatedLabel: 'Nordic Germanic (Scandinavia, Wielbark Gothic, Saxon)',
    geographicPeak: 'Sweden, Denmark, Norway, Northern Germany, Poland (Wielbark)',
    horizon: 'Nordic Bronze Age -> North, East & West Germanic Iron Age',
    color: '#1d4ed8',
    ink: '#ffffff',
    explanation:
      'Star-like Bronze Age expansion centered in Southern Scandinavia. Alongside R1b-U106 and I2a2a-M223, I1-M253 is a primary paternal tie-breaker separating Germanic-descended populations from Gaulish/Celtic lineages.',
    citationIds: ['rootsi2004', 'mccoll2026', 'rodriguezvarela2023', 'stolarek2023'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'I2a2a-M223',
    label: 'I2a2a (M223)',
    macroGroup: 'I2',
    isMacro: false,
    synonyms: ['I2a1b1-M223 (ISOGG v15.73)', 'I-M223', 'I-L801', 'I-Z161', 'I-CTS616', 'I-M284'],
    associatedLabel: 'Germanic / Funnelbeaker (TRB) & North Sea',
    geographicPeak: 'Lower Saxony, Netherlands (Friesland), Denmark, Sweden & England',
    horizon: 'Mesolithic WHG -> Funnelbeaker (TRB) -> Nordic & West Germanic',
    color: '#06b6d4',
    ink: '#010133',
    explanation:
      'I2a2a-M223 (renumbered I2a1b1-M223 in ISOGG v15.73, encompassing L801, Z161, CTS616, and M284) is the signature pre-Steppe Funnelbeaker (TRB) paternal lineage absorbed directly into the Nordic Bronze Age and North Sea / Elbe Germanic gene pools. Peaks around 10% to 12% across Lower Saxony and the Netherlands and recurs in ancient TRB, Saxon (Drantum), Frisian, and Langobard (Szolad) cemeteries.',
    citationIds: ['rootsi2004', 'olalde2026', 'mccoll2026', 'gretzinger2022', 'amorim2018'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'I2a-L621',
    label: 'I2a1b-L621 (CTS10228)',
    macroGroup: 'I2',
    isMacro: false,
    synonyms: ['I2a-Din', 'CTS10228', 'Y3120', 'S17250'],
    associatedLabel: 'Early Slavic & Dinaric-Balkan Expansion',
    geographicPeak: 'Bosnia, Croatia (Dalmatia), Serbia, Ukraine, Belarus',
    horizon: 'Early Medieval Slavic expansion (550 to 900 CE)',
    color: '#0e7490',
    ink: '#ffffff',
    explanation:
      'Underwent a dramatic demographic expansion out of the East-Central European Slavic homeland during the 6th to 8th centuries CE, reaching 38% to 55% in the Western Balkans (Old Croat Velim, Avar-period South Slavic, modern Croatia, Bosnia, Serbia).',
    citationIds: ['olalde2023', 'gretzinger2025', 'wang2025'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'I2a1a-M26',
    label: 'I2a1a (M26)',
    macroGroup: 'I2',
    isMacro: false,
    synonyms: ['I-M26', 'I-L160', 'I-PF4088'],
    associatedLabel: 'Sardinian Nuragic & Western Mediterranean',
    geographicPeak: 'Sardinia (~38%), Corsica (~14%), Basque Country & SW France',
    horizon: 'Cardial Neolithic -> Nuragic Sardinia & SW European WHG survival',
    color: '#2563eb',
    ink: '#ffffff',
    explanation:
      'Distinct Mediterranean-Atlantic branch of I2a (unrelated to Funnelbeaker/Germanic I2a2a-M223) that expanded in Neolithic Western Europe and survives at ~38% in Nuragic and modern Sardinia.',
    citationIds: ['rootsi2004', 'moots2023', 'olalde2019'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1a-Z284',
    label: 'R1a-Z284',
    macroGroup: 'R1a',
    isMacro: false,
    synonyms: ['R1a-S4458', 'R1a-L448'],
    associatedLabel: 'Scandinavian / North Germanic (Battle Axe -> Viking)',
    geographicPeak: 'Norway (~26%), Sweden, Scotland (Northern Isles), Denmark',
    horizon: 'Scandinavian Battle Axe Culture -> Iron Age & Viking Norse',
    color: '#facc15',
    ink: '#010133',
    explanation:
      'Distinctly Scandinavian branch of R1a originating in the Swedish-Norwegian Battle Axe horizon (Corded Ware), carried into Scotland, Ireland, Iceland, and the Baltic during the Iron and Viking Ages.',
    citationIds: ['underhill2015', 'malmstrom2019', 'margaryan2020', 'mccoll2026', 'helgason2000'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1a-M458',
    label: 'R1a-M458',
    macroGroup: 'R1a',
    isMacro: false,
    synonyms: ['PF6155', 'L260', 'L1029'],
    associatedLabel: 'West & Central Slavic (Elbe-Oder-Vistula)',
    geographicPeak: 'Poland, Czechia, Slovakia, Eastern Germany, Western Ukraine',
    horizon: 'Early Medieval West Slavic expansion (Niemcza, Pohansko, Steuden)',
    color: '#eab308',
    ink: '#010133',
    explanation:
      'Core West Slavic marker peaking in Poland (~28%) and Eastern Germany/Czechia (~15% to 20%), repeatedly recovered in Early Medieval Slavic cemeteries across the Elbe and Vistula basins.',
    citationIds: ['gretzinger2025', 'stolarek2023'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1a-Z280',
    label: 'R1a-Z280',
    macroGroup: 'R1a',
    isMacro: false,
    synonyms: ['S204', 'CTS1211', 'Z92'],
    associatedLabel: 'Balto-Slavic (East Slavic & Baltic)',
    geographicPeak: 'Belarus, Ukraine, Western Russia, Lithuania, Latvia, Poland',
    horizon: 'Bronze/Iron Age Balto-Slavic forest-steppe -> East Slavic',
    color: '#ca8a04',
    ink: '#010133',
    explanation:
      'Primary paternal branch shared across Baltic (Lithuanian, Latvian) and East/West Slavic populations, attested in Iron Age Estonia/Lithuania and Early Medieval Slavic sites.',
    citationIds: ['saag2019', 'gretzinger2025', 'mittnik2018'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'R1a-Z93',
    label: 'R1a-Z93',
    macroGroup: 'R1a',
    isMacro: false,
    synonyms: ['Z94', 'L657', 'Z2124'],
    associatedLabel: 'Steppe Iranic (Sarmatian / Scythian) & Indo-Iranian',
    geographicPeak: 'Central Asia, South Asia, Volga-Don Steppe & Iran',
    horizon: 'Sintashta -> Iron Age Scythian, Sarmatian & Indo-Aryan',
    color: '#a16207',
    ink: '#ffffff',
    explanation:
      'Eastern steppe sister branch of European R1a-Z282, defining Iron Age Scythian and Sarmatian warrior burials from Pokrovka and the Don to the Hungarian Great Plain, as well as modern Central and South Asia.',
    citationIds: ['krzewinska2018', 'schutz2025', 'jarve2019', 'damgaard2018', 'narasimhan2019'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'global'],
  },
  {
    id: 'E-V13',
    label: 'E1b1b-V13',
    macroGroup: 'E1b1b',
    isMacro: false,
    synonyms: ['E1b1b1a1b1a', 'CTS5856'],
    associatedLabel: 'Paleo-Balkan / Thracian & Aegean',
    geographicPeak: 'Albania/Kosovo (~32%), Greece, Bulgaria, Romania, Southern Italy',
    horizon: 'Bronze/Iron Age Thracian & Balkan expansion (Kapitan Andreevo)',
    color: '#15803d',
    ink: '#ffffff',
    explanation:
      'Signature European subclade of E1b1b, attested directly in Early Iron Age Thracian burials in Bulgaria and peaking today across Albania, Greece, Bulgaria, and Southern Italy.',
    citationIds: ['cruciani2007', 'battaglia2009', 'lazaridis2022', 'reitsema2022'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'E-M81',
    label: 'E1b1b-M81',
    macroGroup: 'E1b1b',
    isMacro: false,
    synonyms: ['E1b1b1b1a', 'E-PF2546', 'E-M183'],
    associatedLabel: 'Maghreb / Amazigh (North African)',
    geographicPeak: 'Morocco, Algeria (Kabyle), Tunisia & minor Iberia',
    horizon: 'Holocene North African founder expansion',
    color: '#22c55e',
    ink: '#010133',
    explanation:
      'Strongly localized Maghrebi paternal founder clade reaching 50% to 80% in parts of Morocco, Algeria, and Tunisia, with documented Iron Age/Medieval gene flow into Southern Iberia.',
    citationIds: ['solemorata2017em81', 'semino2004', 'olalde2019', 'ringbauer2025'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'E-Other',
    label: 'E-M123 / M78 / V32 (Near East & Horn)',
    macroGroup: 'E1b1b',
    isMacro: false,
    synonyms: ['E-M34', 'E-V12', 'E-V22', 'E-V32', 'E-M215*'],
    associatedLabel: 'Levantine / Egyptian & Horn of Africa E1b1b',
    geographicPeak: 'Egypt, Levant, Ethiopia, Somalia & Kenya',
    horizon: 'Near Eastern E-M123/V12/V22 & Cushitic Horn E-V32',
    color: '#166534',
    ink: '#ffffff',
    explanation:
      'Covers Levantine and Egyptian E1b1b branches (E-M123, E-V12, E-V22) plus Cushitic Horn of Africa E-V32.',
    citationIds: ['lazaridis2022', 'moots2023', 'cruciani2007'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'J2b-L283',
    label: 'J2b2a-L283',
    macroGroup: 'J2',
    isMacro: false,
    synonyms: ['J-Z622', 'J-Z597', 'J-M241'],
    associatedLabel: 'Illyrian / Western Balkan & Adriatic',
    geographicPeak: 'Albania (~18%), Croatia, Montenegro, Adriatic Italy',
    horizon: 'Bronze/Iron Age Cetina -> Illyrian (Cinamak, Smiljan, Velim)',
    color: '#6b21a8',
    ink: '#ffffff',
    explanation:
      'Archaeogenomic hallmark of Bronze and Iron Age Illyrian cemeteries along the eastern Adriatic (Albania and Croatia), strongly represented today in Albanians and Adriatic Italians.',
    citationIds: ['lazaridis2022', 'patterson2022'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'J2a',
    label: 'J2a (M410)',
    macroGroup: 'J2',
    isMacro: false,
    synonyms: ['J-M410', 'J-L26', 'J-M67'],
    associatedLabel: 'Aegean / Classical Greek / Anatolian, Iranic & South Asian',
    geographicPeak: 'Greece (Crete/Aegean), Anatolia, Southern Italy, Georgia, Iran & Levant',
    horizon: 'Minoan/Mycenaean Greece -> Classical Greek, Anatolian & Iranian IA',
    color: '#9333ea',
    ink: '#ffffff',
    explanation:
      'Core Eastern Mediterranean, Anatolian-Aegean, and Iranian Plateau paternal lineage observed across Mycenaean/Classical Greek sites, Iron Age Anatolia/Iran, and modern Greece, Turkey, Caucasus, and South Asia.',
    citationIds: ['lazaridis2022', 'skourtanioti2023', 'reitsema2022'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'global'],
  },
  {
    id: 'G2a',
    label: 'G2a (P15 / M201)',
    macroGroup: 'G2a',
    isMacro: false,
    synonyms: ['G-P15', 'G-M201', 'G-L497', 'G-PF3359'],
    associatedLabel: 'Early European Farmer / Hallstatt Alpine & Caucasus',
    geographicPeak: 'Georgia/Caucasus (~38%), Tyrol, Switzerland, Northern Italy, Sardinia',
    horizon: 'Anatolian Neolithic -> Hallstatt Celtic elites & Caucasus Iron Age',
    color: '#0f766e',
    ink: '#ffffff',
    explanation:
      'Preserved at elevated rates across the Caucasus and Alpine Europe; G2a2b-L497 is prominent in Early Iron Age Hallstatt burials (Magdalenenberg, Hochdorf, Heuneburg) alongside R1b-U152.',
    citationIds: ['rootsi2012', 'gretzinger2024', 'lazaridis2022'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'N1c-Tat',
    label: 'N1c-Tat (M46 / L392)',
    macroGroup: 'N1c',
    isMacro: false,
    synonyms: ['N1a1a', 'M46', 'L392', 'L550', 'L1026'],
    associatedLabel: 'Finnic / Uralic, Siberian & Eastern Baltic',
    geographicPeak: 'Finland (~60%), Estonia, Latvia, Lithuania (~40%), Siberia & Northern China',
    horizon: 'Iron Age Finnic-Baltic & Siberian expansion',
    color: '#c2410c',
    ink: '#ffffff',
    explanation:
      'Arrived in the Eastern Baltic and Fennoscandia during the Late Bronze to Early Iron Age alongside Siberian-affiliated ancestry, becoming the modal paternal lineage of Finns, Estonians, Latvians, Lithuanians, and Yakuts.',
    citationIds: ['rootsi2007', 'saag2019', 'lamnidis2018', 'mittnik2018'],
    worldScopes: ['europe', 'east_asia', 'global'],
  },
  {
    id: 'J1',
    label: 'J1 (M267 / P58)',
    macroGroup: 'J1',
    isMacro: false,
    synonyms: ['J1-M267', 'J-M267', 'J-P58'],
    associatedLabel: 'Levantine / Arabian & Near Eastern',
    geographicPeak: 'Arabia (~62%), Levant (~26%), Egypt, Ethiopia & Caucasus',
    horizon: 'Bronze/Iron Age Levantine & Arabian populations',
    color: '#a21caf',
    ink: '#ffffff',
    explanation:
      'High-frequency Semitic-associated Near Eastern lineage recovered in Iron Age Beirut, Imperial Roman East Mediterranean clusters, and modern Arabian, Levantine, and Ethiosemitic populations.',
    citationIds: ['chiaroni2010', 'lazaridis2022', 'antonio2019'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'T',
    label: 'T (M184 / L206)',
    macroGroup: 'T',
    isMacro: false,
    synonyms: ['T-M184', 'T1a', 'M70'],
    associatedLabel: 'East Mediterranean / Red Sea / Horn & South Asian',
    geographicPeak: 'Horn of Africa, Egypt, Levant, Southern Italy & India',
    horizon: 'Neolithic / Maritime East Mediterranean & Red Sea dispersal',
    color: '#be185d',
    ink: '#ffffff',
    explanation:
      'Distinctive clade linking the Near East, Horn of Africa, Egypt, maritime Southern Europe, and Western/Southern India.',
    citationIds: ['mendez2011', 'lazaridis2022'],
    worldScopes: ['europe', 'mena', 'south_asia', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'Q',
    label: 'Q (M242 / L275)',
    macroGroup: 'Q',
    isMacro: false,
    synonyms: ['Q1b', 'Q-L275', 'Q-L54'],
    associatedLabel: 'Siberian / Central Asian & Basal Americas Q',
    geographicPeak: 'Siberia, Central Asia, South Asia & Americas',
    horizon: 'Paleolithic Beringian dispersal & Eurasian Steppe',
    color: '#4338ca',
    ink: '#ffffff',
    explanation:
      'Parent Eurasian and Beringian branch of haplogroup Q, recurring across Siberia, Central Asia, Iran, and South Asia, and ancestral to Pan-American Q-M3.',
    citationIds: ['grugni2019', 'damgaard2018'],
    worldScopes: ['europe', 'east_asia', 'south_asia', 'americas', 'global'],
  },
  {
    id: 'Other',
    label: 'Other / Minor Clades',
    macroGroup: 'Other',
    isMacro: false,
    synonyms: ['K*', 'NO*', 'P*', 'Trace'],
    associatedLabel: 'Minor & Trace Regional Clades',
    geographicPeak: 'Global residual lineages',
    horizon: 'Trace paternal clades outside primary regional panels',
    color: '#475569',
    ink: '#ffffff',
    explanation:
      'Groups rare and residual paternal clades across regions.',
    citationIds: ['damgaard2018', 'karmin2015'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas', 'global'],
  },
  {
    id: 'O1a-M119',
    label: 'O1a (M119)',
    macroGroup: 'O',
    isMacro: false,
    synonyms: ['O1a1', 'M119', 'F140'],
    associatedLabel: 'Austronesian & Southern Coastal China (Taiwan / Island SEA)',
    geographicPeak: 'Taiwan Indigenous (>65%), Philippines, Indonesia & Southern Coastal China',
    horizon: 'Neolithic Liangzhu / Hemudu -> Austronesian expansion',
    color: '#0369a1',
    ink: '#ffffff',
    explanation:
      'Signature paternal lineage of Indigenous Taiwanese and Island Southeast Asian Austronesian populations (Filipino, Javanese, Malay), also prominent along southeastern coastal China.',
    citationIds: ['karmin2015', 'poznik2016', 'wang2021eas'],
    worldScopes: ['east_asia', 'southeast_asia', 'global'],
  },
  {
    id: 'O1b-M268',
    label: 'O1b (M268 / M95 / M176)',
    macroGroup: 'O',
    isMacro: false,
    synonyms: ['O1b1a1a-M95', 'O1b2-M176', 'M268', 'P31'],
    associatedLabel: 'Austroasiatic / Kra-Dai (M95) & Japonic-Koreanic (M176)',
    geographicPeak: 'Vietnam, Thailand, Cambodia, Munda India, Korea & Japan',
    horizon: 'Mainland SEA rice farming (M95) & Yayoi-Koreanic expansion (M176)',
    color: '#075985',
    ink: '#ffffff',
    explanation:
      'Major East and Southeast Asian clade splitting into O1b1a1a-M95 (modal in Austroasiatic, Kra-Dai, and Munda speakers) and O1b2-M176 (a hallmark Yayoi/Koreanic lineage reaching ~32% in Japan and ~30% in Korea).',
    citationIds: ['karmin2015', 'poznik2016', 'lipson2018sea', 'cooke2021'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'global'],
  },
  {
    id: 'O2-M122',
    label: 'O2 (M122 / F11)',
    macroGroup: 'O',
    isMacro: false,
    synonyms: ['O2a-M324', 'O3-M122 (legacy)', 'M122', 'M134'],
    associatedLabel: 'Sino-Tibetan / Yellow River Core (Han, Korean, Tibetan, Hmong)',
    geographicPeak: 'China (~55%), Korea (~42%), Tibet (~35%) & Mainland SEA',
    horizon: 'Yangshao / Longshan Yellow River -> Han & Sino-Tibetan expansion',
    color: '#1e40af',
    ink: '#ffffff',
    explanation:
      'Most common Y-chromosome lineage in East Asia, comprising more than half of Han Chinese paternal lineages and major shares of Korean, Tibetan, Vietnamese, and Thai male ancestry.',
    citationIds: ['karmin2015', 'poznik2016', 'wang2021eas', 'yang2020ea'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'global'],
  },
  {
    id: 'C2-M217',
    label: 'C2 (M217)',
    macroGroup: 'C',
    isMacro: false,
    synonyms: ['C2a-F1396', 'C3-M217 (legacy)', 'M217', 'P39'],
    associatedLabel: 'Mongolic / Tungusic / Kazakh Steppe & Na-Dene North America',
    geographicPeak: 'Mongolia (~52%), Kazakhstan (~58%), Buryatia, Manchuria & Athabaskan',
    horizon: 'Eastern Steppe Xiongnu / Mongol -> Central Asian Turkic & Na-Dene',
    color: '#0e7490',
    ink: '#ffffff',
    explanation:
      'Signature Eastern Steppe paternal lineage dominating modern Mongols, Kazakhs, Tungusic peoples, and medieval Mongol/Xiongnu burials, with a deep sister branch (C2b-P39) in North American Na-Dene speakers.',
    citationIds: ['karmin2015', 'poznik2016', 'jeong2020'],
    worldScopes: ['east_asia', 'americas', 'global'],
  },
  {
    id: 'C1-F3393',
    label: 'C1 (F3393 / M208 / M8)',
    macroGroup: 'C',
    isMacro: false,
    synonyms: ['C1b2a-M208', 'C1a1-M8', 'C1b1a1-M356'],
    associatedLabel: 'Polynesian / Oceanian, Australian & Jomon C1',
    geographicPeak: 'Polynesia (~55%), Papua/Melanesia, Australia & Japan',
    horizon: 'Lapita / Polynesian dispersal (C1b2a) & Jomon Japan (C1a1)',
    color: '#155e75',
    ink: '#ffffff',
    explanation:
      'Includes the hallmark Polynesian and Near Oceanian paternal clade C1b2a-M208 (reaching 40% to 70% in Samoa, Tonga, and Maori) alongside minor Japanese C1a1-M8 and South Asian C1b1a1-M356.',
    citationIds: ['karmin2015', 'skoglund2016oc'],
    worldScopes: ['southeast_asia', 'east_asia', 'south_asia', 'global'],
  },
  {
    id: 'D1a-M174',
    label: 'D1a (M174 / M55 / M15)',
    macroGroup: 'D',
    isMacro: false,
    synonyms: ['D1a2a-M55', 'D1a1a-M15', 'D1a1b-P99', 'M174'],
    associatedLabel: 'Jomon / Japanese (M55) & Tibetan Plateau (M15 / P99)',
    geographicPeak: 'Tibet (~45%), Japan (~33%), Ainu & Andaman Islands',
    horizon: 'Paleolithic East Eurasia -> Jomon Japan & Tibetan Highland',
    color: '#4f46e5',
    ink: '#ffffff',
    explanation:
      'Distinguishes ancient Jomon-derived Japanese paternal ancestry (D1a2a-M55, ~33% in modern Japan) and Tibetan highland paternal continuity (D1a1-M15/P99, ~45% in Tibet) from mainland Han O2-M122.',
    citationIds: ['karmin2015', 'poznik2016', 'cooke2021'],
    worldScopes: ['east_asia', 'southeast_asia', 'south_asia', 'global'],
  },
  {
    id: 'H-M69',
    label: 'H (M69 / M82)',
    macroGroup: 'H',
    isMacro: false,
    synonyms: ['H1a1-M82', 'H-M69', 'H-L901'],
    associatedLabel: 'Indigenous South Asian (Dravidian & Peninsular)',
    geographicPeak: 'Tamil Nadu (~28%), South & Central India, Sri Lanka & Gujarat',
    horizon: 'Deep Holocene South Asian lineage',
    color: '#b45309',
    ink: '#ffffff',
    explanation:
      'Primary indigenous South Asian paternal lineage reaching ~25% to 35% in Tamil, Telugu, and Peninsular Indian populations and ~10% to 20% across Indo-Aryan North India and Bengal.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'global'],
  },
  {
    id: 'L-M20',
    label: 'L (M20 / M27 / M357)',
    macroGroup: 'L',
    isMacro: false,
    synonyms: ['L1a1-M27', 'L1a2-M357', 'L-M20'],
    associatedLabel: 'Indus Valley / Western & Southern South Asia & Iran',
    geographicPeak: 'Pakistan (~18%), Gujarat, Tamil Nadu (~18%), Balochistan & Iran',
    horizon: 'Indus Periphery & Iranian Plateau Bronze Age interaction',
    color: '#0f766e',
    ink: '#ffffff',
    explanation:
      'Signature Indus-region and South Indian paternal lineage (L1a-M27 and L1a-M357), shared across Punjabis, Gujaratis, Tamils, Balochis, and Eastern Iranians.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'mena', 'global'],
  },
  {
    id: 'R2-M479',
    label: 'R2 (M479 / M124)',
    macroGroup: 'R2',
    isMacro: false,
    synonyms: ['R2a-M124', 'M479'],
    associatedLabel: 'South Asian & Eastern Iranic',
    geographicPeak: 'Bengal (~16%), South & East India, Sri Lanka & Iran',
    horizon: 'Holocene South Asian & Iranian Plateau dispersal',
    color: '#9a3412',
    ink: '#ffffff',
    explanation:
      'Distinctively South Asian brother lineage to R1, frequent across Bengal, Andhra Pradesh, Tamil Nadu, Gujarat, and Pakistan.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'mena', 'global'],
  },
  {
    id: 'E-M2',
    label: 'E1b1a (M2 / V38)',
    macroGroup: 'E1b1a',
    isMacro: false,
    synonyms: ['E1b1a1-M2', 'E-P252', 'E-U175', 'E-M191'],
    associatedLabel: 'West African Niger-Congo & Bantu Expansion',
    geographicPeak: 'Nigeria/Yoruba (~93%), Gambia/Mandinka (~82%), Kenya/Luhya (~82%), South Africa/Zulu (~78%)',
    horizon: 'West African Holocene farming -> Bantu expansion across Central, East & Southern Africa',
    color: '#166534',
    ink: '#ffffff',
    explanation:
      'Defines the vast majority of West African and Bantu-speaking Central, East, and Southern African paternal lineages, sharply separating Niger-Congo/Bantu male ancestry from Horn of Africa E1b1b and Khoisan A/B.',
    citationIds: ['karmin2015', 'poznik2016', 'skoglund2017afr'],
    worldScopes: ['sub_saharan_africa', 'americas', 'global'],
  },
  {
    id: 'A-M13',
    label: 'A (M13 / M51)',
    macroGroup: 'A',
    isMacro: false,
    synonyms: ['A1b1b2a-M51', 'A1b1b2b-M13', 'A3b2'],
    associatedLabel: 'Southern African Khoisan & East African Nilotic',
    geographicPeak: 'San/Khoisan (~48%), South Sudan/Dinka (~45%), Ethiopia & Kenya',
    horizon: 'Deepest branching African paternal lineages',
    color: '#713f12',
    ink: '#ffffff',
    explanation:
      'Basal African Y-DNA clade comprising Khoisan A1b1b2a-M51 in Southern Africa and Nilotic/Cushitic A1b1b2b-M13 across South Sudan, Ethiopia, and Kenya.',
    citationIds: ['karmin2015', 'poznik2016', 'skoglund2017afr'],
    worldScopes: ['sub_saharan_africa', 'global'],
  },
  {
    id: 'B-M60',
    label: 'B (M60 / M112 / M150)',
    macroGroup: 'B',
    isMacro: false,
    synonyms: ['B2a-M150', 'B2b-M112', 'B-M60'],
    associatedLabel: 'Central & Southern African Forager & Bantu-Contact B',
    geographicPeak: 'Central African Foragers (~55%), San (~28%), East & Southern Africa',
    horizon: 'Deep African rainforest & savannah forager lineages',
    color: '#92400e',
    ink: '#ffffff',
    explanation:
      'Ancient African paternal clade peaking in Central African rainforest foragers (Mbuti, Biaka, Baka) and Southern African San, with secondary representation in Bantu-speaking East and Southern Africa.',
    citationIds: ['karmin2015', 'poznik2016', 'lipson2020afr'],
    worldScopes: ['sub_saharan_africa', 'global'],
  },
  {
    id: 'Q-M3',
    label: 'Q1b1a1a (M3)',
    macroGroup: 'Q',
    isMacro: false,
    synonyms: ['Q1a2a1a1-M3', 'Q-M3', 'Q-Z780'],
    associatedLabel: 'Indigenous Americas Founder Lineage',
    geographicPeak: 'Quechua (~88%), Maya (~84%), Karitiana (~96%) & North America',
    horizon: 'Terminal Pleistocene Beringian -> Pan-American settlement (~15,000 BP)',
    color: '#4338ca',
    ink: '#ffffff',
    explanation:
      'Overwhelmingly dominant founder paternal lineage of Indigenous Mesoamerican, Andean, Amazonian, and North American populations (80% to 98% of unadmixed Indigenous male lines).',
    citationIds: ['grugni2019', 'karmin2015', 'poznik2016', 'morenomayar2018'],
    worldScopes: ['americas', 'global'],
  },
  {
    id: 'M-P256',
    label: 'M / S (P256 / B254)',
    macroGroup: 'S/M',
    isMacro: false,
    synonyms: ['M-P256', 'S-B254', 'K2b1a'],
    associatedLabel: 'Papuan, Melanesian & Sahul Indigenous',
    geographicPeak: 'Papua New Guinea Highlands (~78%) & Near Oceania',
    horizon: 'Pleistocene Sahul & New Guinea Highland continuity',
    color: '#6d28d9',
    ink: '#ffffff',
    explanation:
      'Endemic Near Oceanian paternal clades M-P256 and S-B254 dominating Highland Papuan and Melanesian male pools prior to Lapita Austronesian arrival.',
    citationIds: ['karmin2015', 'skoglund2016oc'],
    worldScopes: ['southeast_asia', 'global'],
  },
];

/**
 * Ancestral-Group Y-DNA interpretive key (m12-12): groups phylogenetically distinct paternal
 * subclades into historically attested paternal expansion clusters (Germanic, Balto-Slavic,
 * Celtic & Atlantic, Italic & Alpine, Iberian & Vasconic, etc.) alongside Macro and Subclades.
 */
export const HAPLOGROUP_ANCESTRAL_KEY: readonly ScopedHaplogroupKeyEntry[] = [
  {
    id: 'Germanic',
    label: 'Germanic (I1 + U106 + M223 + Z284)',
    macroGroup: 'Germanic',
    isMacro: false,
    synonyms: ['I1-M253', 'R1b-U106', 'I2a2a-M223', 'R1a-Z284'],
    associatedLabel: 'Nordic, North Sea, Elbe & West Germanic Paternal Cluster',
    geographicPeak: 'Scandinavia, Netherlands, Northern & Central Germany, England',
    horizon: 'Funnelbeaker + Battle Axe + Lower Rhine Beaker -> Iron Age & Migration Germanic',
    color: '#1d4ed8',
    ink: '#ffffff',
    explanation:
      'Aggregates the four signature paternal lineages co-expanding across Nordic Bronze Age, Iron Age Germanic, Anglo-Saxon, Langobard, and Viking cemeteries: I1-M253, R1b-U106 (S21), Funnelbeaker-derived I2a2a-M223, and Scandinavian R1a-Z284.',
    citationIds: ['rootsi2004', 'myres2011', 'mccoll2026', 'gretzinger2022', 'olalde2026'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'Balto-Slavic',
    label: 'Balto-Slavic (M458 + Z280 + L621)',
    macroGroup: 'Balto-Slavic',
    isMacro: false,
    synonyms: ['R1a-M458', 'R1a-Z280', 'I2a-L621'],
    associatedLabel: 'West, East & South Slavic and Baltic Paternal Cluster',
    geographicPeak: 'Poland, Belarus, Ukraine, Western Russia, Croatia, Bosnia, Serbia, Lithuania',
    horizon: 'Forest-Steppe Balto-Slavic -> Early Medieval Slavic expansion (550 to 900 CE)',
    color: '#eab308',
    ink: '#010133',
    explanation:
      'Aggregates R1a-M458 (West Slavic), R1a-Z280 (Balto-Slavic), and I2a1b-L621 / CTS10228 (Early Slavic and Dinaric expansion), capturing the core patrilineal signature of Early Medieval Slavic and Baltic groups.',
    citationIds: ['underhill2015', 'gretzinger2025', 'olalde2023', 'saag2019'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'Celtic & Atlantic',
    label: 'Celtic & Atlantic (L21 + Basal P312)',
    macroGroup: 'Celtic & Atlantic',
    isMacro: false,
    synonyms: ['R1b-L21', 'R1b-Other'],
    associatedLabel: 'Insular & Atlantic Celtic Paternal Cluster',
    geographicPeak: 'Ireland, Scotland, Wales, Brittany & Western Britain',
    horizon: 'Atlantic Bell Beaker -> Insular Brittonic & Gaelic Celtic',
    color: '#15803d',
    ink: '#ffffff',
    explanation:
      'Aggregates Insular/Atlantic R1b-L21 (S145) and undifferentiated Western Bell Beaker R1b-P312/L51 clades dominating Iron Age and modern Ireland, Scotland, Wales, and Brittany.',
    citationIds: ['olalde2018', 'patterson2022', 'cassidy2025', 'morez2023'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'Italic & Alpine',
    label: 'Italic, Gaulish & Alpine (U152 + M26)',
    macroGroup: 'Italic & Alpine',
    isMacro: false,
    synonyms: ['R1b-U152', 'I2a1a-M26'],
    associatedLabel: 'Alpine Celtic, Gaulish, Italic & Tyrrhenian Paternal Cluster',
    geographicPeak: 'Northern & Central Italy, Switzerland, France, Southern Germany, Sardinia',
    horizon: 'Hallstatt / La Tene Gaulish, Latin-Etruscan Italic & Nuragic Sardinia',
    color: '#b91c1c',
    ink: '#ffffff',
    explanation:
      'Aggregates R1b-U152 (S28), shared across Hallstatt/La Tene Gaulish, Etruscan, Picene, and Latin Italic burials, together with Western Mediterranean I2a1a-M26.',
    citationIds: ['fischer2022', 'gretzinger2024', 'posth2021', 'moots2023'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'Iberian & Vasconic',
    label: 'Iberian & Vasconic (R1b-DF27)',
    macroGroup: 'Iberian & Vasconic',
    isMacro: false,
    synonyms: ['R1b-DF27'],
    associatedLabel: 'Iberian, Celtiberian & Basque Paternal Cluster',
    geographicPeak: 'Basque Country (~72%), Spain, Portugal & Aquitania',
    horizon: 'Iberian Bronze Age turnover -> Celtiberian & Basque continuity',
    color: '#e11d48',
    ink: '#ffffff',
    explanation:
      'Represents R1b-DF27, the primary paternal lineage of the Iberian Peninsula and Aquitania since ~2000 BCE.',
    citationIds: ['solemorata2017df27', 'olalde2019'],
    worldScopes: ['europe', 'global'],
  },
  {
    id: 'Paleo-Balkan & Aegean',
    label: 'Paleo-Balkan & Aegean (E-V13 + J2b + J2a)',
    macroGroup: 'Paleo-Balkan & Aegean',
    isMacro: false,
    synonyms: ['E-V13', 'J2b-L283', 'J2a'],
    associatedLabel: 'Thracian, Illyrian, Hellenic & Anatolian Paternal Cluster',
    geographicPeak: 'Greece, Albania, Bulgaria, Southern Italy, Anatolia & Levant',
    horizon: 'Aegean Minoan/Mycenaean, Illyrian Cetina & Thracian Iron Age',
    color: '#9333ea',
    ink: '#ffffff',
    explanation:
      'Aggregates Thracian/Balkan E1b1b-V13, Illyrian/Adriatic J2b2a-L283, and Aegean/Anatolian J2a-M410.',
    citationIds: ['cruciani2007', 'lazaridis2022', 'skourtanioti2023'],
    worldScopes: ['europe', 'mena', 'south_asia', 'global'],
  },
  {
    id: 'Uralic & Finnic',
    label: 'Uralic & Finnic (N1c-Tat)',
    macroGroup: 'Uralic & Finnic',
    isMacro: false,
    synonyms: ['N1c-Tat'],
    associatedLabel: 'Finnic, Uralic, Siberian & Eastern Baltic Paternal Cluster',
    geographicPeak: 'Finland, Estonia, Latvia, Lithuania, Karelia & Siberia',
    horizon: 'Late Bronze to Iron Age Siberian -> Finnic-Baltic expansion',
    color: '#c2410c',
    ink: '#ffffff',
    explanation:
      'Represents N1c-Tat (M46 / L392), tracking Uralic, Finnic, and Siberian paternal gene flow into Fennoscandia and the Eastern Baltic.',
    citationIds: ['rootsi2007', 'saag2019', 'lamnidis2018'],
    worldScopes: ['europe', 'east_asia', 'global'],
  },
  {
    id: 'Steppe & Indo-Iranian',
    label: 'Steppe & Indo-Iranian (Z93 + Z2103 + Q)',
    macroGroup: 'Steppe & Indo-Iranian',
    isMacro: false,
    synonyms: ['R1a-Z93', 'R1b-Z2103', 'Q'],
    associatedLabel: 'Yamnaya, Sintashta, Scythian, Sarmatian & Indo-Iranian Cluster',
    geographicPeak: 'Central Asia, Northern South Asia, Volga-Ural, Armenia & Steppe',
    horizon: 'Yamnaya / Sintashta -> Scythian, Sarmatian & Indo-Iranian',
    color: '#a16207',
    ink: '#ffffff',
    explanation:
      'Aggregates eastern steppe R1a-Z93, Yamnaya-descended R1b-Z2103, and Eurasian Steppe/Siberian Q-M242.',
    citationIds: ['haak2015', 'krzewinska2018', 'damgaard2018', 'narasimhan2019'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'global'],
  },
  {
    id: 'Caucasian & Early Farmer', // m60-allow: legacy compat key
    label: 'Caucasus & Early Farmer (G2a)',
    macroGroup: 'Caucasian & Early Farmer', // m60-allow: legacy compat key
    isMacro: false,
    synonyms: ['G2a'],
    associatedLabel: 'Caucasus Highland & Anatolian Neolithic Farmer Cluster',
    geographicPeak: 'Georgia, North Caucasus, Tyrol, Switzerland & Sardinia',
    horizon: 'Anatolian Neolithic -> Caucasus Bronze/Iron Age & Alpine survival',
    color: '#0f766e',
    ink: '#ffffff',
    explanation:
      'Represents G2a (P15 / M201), linking Anatolian Neolithic farmers, Hallstatt Alpine elites, and modern Caucasus populations.',
    citationIds: ['rootsi2012', 'lazaridis2022'],
    worldScopes: ['europe', 'mena', 'global'],
  },
  {
    id: 'Semitic & North African',
    label: 'Semitic & North African (J1 + E-M81 + E-M123 + T)',
    macroGroup: 'Semitic & North African',
    isMacro: false,
    synonyms: ['J1', 'E-M81', 'E-Other', 'T'],
    associatedLabel: 'Arabian, Levantine, Amazigh & Horn Afroasiatic Cluster',
    geographicPeak: 'Arabia, Levant, Maghreb, Egypt & Horn of Africa',
    horizon: 'Holocene Afroasiatic, Amazigh, Levantine & Arabian expansions',
    color: '#a21caf',
    ink: '#ffffff',
    explanation:
      'Aggregates J1-M267 (Arabian/Levantine), E1b1b-M81 (Maghreb/Amazigh), E-M123/M78/V32 (Levantine/Egyptian/Horn), and T-M184.',
    citationIds: ['chiaroni2010', 'solemorata2017em81', 'semino2004', 'mendez2011'],
    worldScopes: ['europe', 'mena', 'sub_saharan_africa', 'global'],
  },
  {
    id: 'East Asian & Steppe',
    label: 'East Asian & Eastern Steppe (O2 + O1b + C2 + D1a)',
    macroGroup: 'East Asian & Steppe',
    isMacro: false,
    synonyms: ['O2-M122', 'O1b-M268', 'C2-M217', 'D1a-M174'],
    associatedLabel: 'Sino-Tibetan, Japonic-Koreanic, Mongolic-Turkic & Jomon Cluster',
    geographicPeak: 'China, Japan, Korea, Mongolia, Tibet & Kazakhstan',
    horizon: 'Yellow River, Jomon/Yayoi & Eastern Steppe paternal expansions',
    color: '#1e40af',
    ink: '#ffffff',
    explanation:
      'Aggregates Sino-Tibetan O2-M122, Yayoi/Mainland O1b-M268, Mongolic/Kazakh C2-M217, and Jomon/Tibetan D1a-M174.',
    citationIds: ['karmin2015', 'poznik2016', 'wang2021eas', 'cooke2021', 'jeong2020'],
    worldScopes: ['east_asia', 'southeast_asia', 'global'],
  },
  {
    id: 'South Asian',
    label: 'Indigenous South Asian (H + L + R2)',
    macroGroup: 'South Asian',
    isMacro: false,
    synonyms: ['H-M69', 'L-M20', 'R2-M479'],
    associatedLabel: 'Dravidian, Indus & Peninsular South Asian Cluster',
    geographicPeak: 'India, Pakistan, Sri Lanka & Bangladesh',
    horizon: 'Holocene Peninsular & Indus Valley paternal continuity',
    color: '#b45309',
    ink: '#ffffff',
    explanation:
      'Aggregates Peninsular H-M69, Indus/Western L-M20, and South Asian R2-M479.',
    citationIds: ['karmin2015', 'poznik2016', 'narasimhan2019'],
    worldScopes: ['south_asia', 'mena', 'global'],
  },
  {
    id: 'Austronesian & Sahul',
    label: 'Austronesian & Sahul (O1a + C1 + M/S)',
    macroGroup: 'Austronesian & Sahul',
    isMacro: false,
    synonyms: ['O1a-M119', 'C1-F3393', 'M-P256'],
    associatedLabel: 'Austronesian, Polynesian, Papuan & Melanesian Cluster',
    geographicPeak: 'Taiwan, Philippines, Indonesia, Polynesia & Papua New Guinea',
    horizon: 'Pleistocene Sahul & Austronesian / Lapita maritime dispersal',
    color: '#0369a1',
    ink: '#ffffff',
    explanation:
      'Aggregates Austronesian O1a-M119, Polynesian/Oceanian C1-F3393, and Papuan/Melanesian M-P256/S-B254.',
    citationIds: ['karmin2015', 'skoglund2016oc', 'lipson2018sea'],
    worldScopes: ['southeast_asia', 'east_asia', 'global'],
  },
  {
    id: 'Sub-Saharan African', // m60-allow: legacy compat key
    label: 'African (E-M2 + A + B)',
    macroGroup: 'Sub-Saharan African', // m60-allow: legacy compat key
    isMacro: false,
    synonyms: ['E-M2', 'A-M13', 'B-M60'],
    associatedLabel: 'Niger-Congo/Bantu, Khoe-San, Nilotic & Forager Cluster',
    geographicPeak: 'West, Central, East & Southern Africa',
    horizon: 'Deep African root lineages & Holocene Bantu expansion',
    color: '#166534',
    ink: '#ffffff',
    explanation:
      'Aggregates Niger-Congo/Bantu E1b1a-M2 together with deep basal African A-M13 and B-M60.',
    citationIds: ['karmin2015', 'poznik2016', 'skoglund2017afr', 'lipson2020afr'],
    worldScopes: ['sub_saharan_africa', 'americas', 'global'],
  },
  {
    id: 'Indigenous American',
    label: 'Indigenous American (Q-M3)',
    macroGroup: 'Indigenous American',
    isMacro: false,
    synonyms: ['Q-M3'],
    associatedLabel: 'Pan-American Indigenous Founder Cluster',
    geographicPeak: 'North, Central & South America',
    horizon: 'Terminal Pleistocene Beringian -> Pan-American settlement',
    color: '#4338ca',
    ink: '#ffffff',
    explanation:
      'Represents Pan-American founder subclade Q1b1a1a-M3 across Indigenous North, Central, and South America.',
    citationIds: ['grugni2019', 'morenomayar2018'],
    worldScopes: ['americas', 'global'],
  },
  {
    id: 'Other',
    label: 'Other / Minor Lineages',
    macroGroup: 'Other',
    isMacro: false,
    synonyms: ['Other'],
    associatedLabel: 'Trace & Unassigned Regional Clades',
    geographicPeak: 'Global residual lineages',
    horizon: 'Trace paternal lineages outside primary clusters',
    color: '#475569',
    ink: '#ffffff',
    explanation:
      'Groups residual or low-coverage paternal calls that do not resolve into a primary ancestral lineage cluster.',
    citationIds: ['karmin2015'],
    worldScopes: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas', 'global'],
  },
];

const SUBCLADE_TO_ANCESTRAL: Readonly<Record<string, string>> = {
  'R1b-U106': 'Germanic',
  'I1-M253': 'Germanic',
  'I2a2a-M223': 'Germanic',
  'R1a-Z284': 'Germanic',
  'R1a-M458': 'Balto-Slavic',
  'R1a-Z280': 'Balto-Slavic',
  'I2a-L621': 'Balto-Slavic',
  'R1b-L21': 'Celtic & Atlantic',
  'R1b-Other': 'Celtic & Atlantic',
  'R1b-U152': 'Italic & Alpine',
  'I2a1a-M26': 'Italic & Alpine',
  'R1b-DF27': 'Iberian & Vasconic',
  'E-V13': 'Paleo-Balkan & Aegean',
  'J2b-L283': 'Paleo-Balkan & Aegean',
  J2a: 'Paleo-Balkan & Aegean',
  'N1c-Tat': 'Uralic & Finnic',
  'R1a-Z93': 'Steppe & Indo-Iranian',
  'R1b-Z2103': 'Steppe & Indo-Iranian',
  Q: 'Steppe & Indo-Iranian',
  G2a: 'Caucasian & Early Farmer',
  J1: 'Semitic & North African',
  'E-M81': 'Semitic & North African',
  'E-Other': 'Semitic & North African',
  T: 'Semitic & North African',
  'O2-M122': 'East Asian & Steppe',
  'O1b-M268': 'East Asian & Steppe',
  'C2-M217': 'East Asian & Steppe',
  'D1a-M174': 'East Asian & Steppe',
  'H-M69': 'South Asian',
  'L-M20': 'South Asian',
  'R2-M479': 'South Asian',
  'O1a-M119': 'Austronesian & Sahul',
  'C1-F3393': 'Austronesian & Sahul',
  'M-P256': 'Austronesian & Sahul',
  'E-M2': 'Sub-Saharan African', // m60-allow: legacy compat key
  'A-M13': 'Sub-Saharan African', // m60-allow: legacy compat key
  'B-M60': 'Sub-Saharan African', // m60-allow: legacy compat key
  'Q-M3': 'Indigenous American',
  Other: 'Other',
};

const CLADE_ALIAS_MAP: Readonly<Record<string, string>> = {
  'J1-M267': 'J1',
  'T-M184': 'T',
};

const SUBCLADE_TO_MACRO: Readonly<Record<string, string>> = Object.fromEntries(
  HAPLOGROUP_SUBCLADE_KEY.map(entry => [entry.id, entry.macroGroup]),
);

const KEY_BY_ID: Readonly<Record<string, ScopedHaplogroupKeyEntry>> = Object.fromEntries(
  [...HAPLOGROUP_ANCESTRAL_KEY, ...HAPLOGROUP_MACRO_KEY, ...HAPLOGROUP_SUBCLADE_KEY].map(entry => [entry.id, entry]),
);

/** Normalize canonical SNP-qualified clade aliases and raw ISOGG Y-DNA keys. */
function normalizeCladeAlias(id: string, worldScope?: string): string {
  if (Object.hasOwn(CLADE_ALIAS_MAP, id)) return CLADE_ALIAS_MAP[id];
  if (Object.hasOwn(KEY_BY_ID, id)) return id;
  return normalizeYCladeKey(id, worldScope) ?? id;
}

/** Look up metadata, color swatch, synonyms, and explanation for any macro or subclade ID. */
export function getHaplogroupEntry(id: string): ScopedHaplogroupKeyEntry | undefined {
  const canonical = normalizeCladeAlias(id);
  return Object.hasOwn(KEY_BY_ID, canonical) ? KEY_BY_ID[canonical] : undefined;
}

/**
 * Return the ordered interpretive key for the selected granularity (`macro` or `subclade`),
 * optionally filtered to a WorldScopeId. Defaults to `'europe'` (exact 11 macro / 25 subclade view);
 * pass `'global'` to inspect all worldwide lineages or any regional WorldScopeId for its native clades.
 */
export function getHaplogroupKey(
  granularity: HaplogroupGranularity,
  worldScope: WorldScopeId = 'europe',
  includePeriphery = false,
): readonly ScopedHaplogroupKeyEntry[] {
  const full =
    granularity === 'macro'
      ? HAPLOGROUP_MACRO_KEY
      : granularity === 'ancestral'
        ? HAPLOGROUP_ANCESTRAL_KEY
        : HAPLOGROUP_SUBCLADE_KEY;
  if (worldScope === 'global') return full;
  if (!includePeriphery) {
    return full.filter(entry => entry.worldScopes.includes(worldScope));
  }
  const allowed = new Set<WorldScopeId>([worldScope, ...getPeripheryScopes(worldScope)]);
  return full.filter(entry => entry.worldScopes.some(ws => allowed.has(ws)));
}

/** Return only adjacent periphery Y-DNA clades not already native to `worldScope`. */
export function getPeripheryHaplogroupKey(
  granularity: HaplogroupGranularity,
  worldScope: WorldScopeId = 'europe',
): readonly ScopedHaplogroupKeyEntry[] {
  if (worldScope === 'global') return [];
  const full =
    granularity === 'macro'
      ? HAPLOGROUP_MACRO_KEY
      : granularity === 'ancestral'
        ? HAPLOGROUP_ANCESTRAL_KEY
        : HAPLOGROUP_SUBCLADE_KEY;
  const peripherySet = new Set<WorldScopeId>(getPeripheryScopes(worldScope));
  return full.filter(
    entry =>
      !entry.worldScopes.includes(worldScope) &&
      entry.worldScopes.some(ws => peripherySet.has(ws)),
  );
}

/** Roll up a deep subclade share map into historically attested ancestral paternal clusters (sum === 1). */
export function rollupSubcladesToAncestral(
  subcladeShares: Readonly<Record<string, number>>,
  worldScope?: string,
): Readonly<Record<string, number>> {
  const acc: Record<string, number> = {};
  let total = 0;
  for (const [clade, val] of Object.entries(subcladeShares)) {
    if (!Number.isFinite(val) || val <= 0) continue;
    const canonical = normalizeCladeAlias(clade, worldScope);
    const anc = Object.hasOwn(SUBCLADE_TO_ANCESTRAL, canonical)
      ? SUBCLADE_TO_ANCESTRAL[canonical]
      : 'Other';
    acc[anc] = (acc[anc] ?? 0) + val;
    total += val;
  }
  if (total <= 0) return {};
  const normalized: Record<string, number> = {};
  for (const [k, v] of Object.entries(acc)) {
    normalized[k] = v / total;
  }
  return normalized;
}

/** Roll up a deep subclade share map into macro haplogroup shares (normalized to sum === 1). */
export function rollupSubcladesToMacro(
  subcladeShares: Readonly<Record<string, number>>,
  worldScope?: string,
): Readonly<Record<string, number>> {
  const acc: Record<string, number> = {};
  let total = 0;
  for (const [clade, val] of Object.entries(subcladeShares)) {
    if (!Number.isFinite(val) || val <= 0) continue;
    const canonical = normalizeCladeAlias(clade, worldScope);
    const macro = Object.hasOwn(SUBCLADE_TO_MACRO, canonical) ? SUBCLADE_TO_MACRO[canonical] : 'Other';
    acc[macro] = (acc[macro] ?? 0) + val;
    total += val;
  }
  if (total <= 0) return {};
  const normalized: Record<string, number> = {};
  for (const [k, v] of Object.entries(acc)) {
    normalized[k] = v / total;
  }
  return normalized;
}

function normalizeSubcladeShares(
  subcladeShares: Readonly<Record<string, number>>,
  worldScope?: string,
): Readonly<Record<string, number>> {
  const acc: Record<string, number> = {};
  for (const [clade, val] of Object.entries(subcladeShares)) {
    if (!Number.isFinite(val) || val <= 0) continue;
    if (clade === 'Other') {
      acc.Other = (acc.Other ?? 0) + val;
      continue;
    }
    const canonical = Object.hasOwn(CLADE_ALIAS_MAP, clade)
      ? CLADE_ALIAS_MAP[clade]
      : Object.hasOwn(KEY_BY_ID, clade)
        ? clade
        : normalizeYCladeKey(clade, worldScope);
    if (!canonical) continue;
    acc[canonical] = (acc[canonical] ?? 0) + val;
  }
  return acc;
}

function isOtherOnlySlices(slices: readonly MapPieSlice[]): boolean {
  if (slices.length === 0) return true;
  let otherShare = 0;
  for (let i = 0; i < slices.length; i++) {
    if (slices[i].key === 'Other') otherShare += slices[i].share;
  }
  return otherShare >= 0.99;
}

function sharesToSlices(shares: Readonly<Record<string, number>>): readonly MapPieSlice[] {
  let total = 0;
  for (const v of Object.values(shares)) {
    if (Number.isFinite(v) && v > 0) total += v;
  }
  if (total <= 0) return [];
  return Object.entries(shares)
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .map(([key, v]) => ({ key, share: v / total }))
    .sort((a, b) => b.share - a.share);
}

/**
 * Return geolocated Y-DNA pie points across Modern populations or any historical archaeological
 * epoch (`copper_bronze`, `iron_age`, `migration`, `medieval`), respecting Macro vs. Subclade mode.
 */
export function computeHaplogroupMapPoints(
  epoch: MapEpoch,
  granularity: HaplogroupGranularity,
  region: MapRegionId,
  options: {
    readonly includePrehistoric?: boolean;
    readonly includePost1492?: boolean;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly populations?: readonly ModernPopulation[];
    readonly cohorts?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
  } = {},
): readonly HaplogroupMapPoint[] {
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const worldScope = options.worldScope;
  const includePeriphery = Boolean(options.includePeriphery);
  const strictMenaOnly = worldScope === 'mena' && !includePeriphery;
  const inBounds = (lon: number, lat: number): boolean =>
    safeRegion === 'world' ||
    (lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat);

  if (epoch === 'modern') {
    const basePops = options.populations ?? MODERN_POPULATIONS;
    const rawPops =
      options.extraModern && options.extraModern.length > 0
        ? [...basePops, ...options.extraModern]
        : basePops;
    const indigenousPops = options.includePost1492 ? rawPops : filterIndigenousModernPopulations(rawPops);
    const scopedPops =
      worldScope && worldScope !== 'global'
        ? filterModernByScope(indigenousPops, worldScope, includePeriphery)
        : indigenousPops;
    const pops = strictMenaOnly
      ? scopedPops.filter(
          m => !isExcludedNonMenaCohort(m) && !isEuropeanLandOutsideMena(m.lon, m.lat),
        )
      : scopedPops;
    const out: HaplogroupMapPoint[] = [];
    for (const m of pops) {
      if (!inBounds(m.lon, m.lat) || !m.ySubcladeShares) continue;
      const scopeHint = m.worldScope ?? worldScope;
      const raw =
        granularity === 'macro'
          ? rollupSubcladesToMacro(m.ySubcladeShares, scopeHint)
          : granularity === 'ancestral'
            ? rollupSubcladesToAncestral(m.ySubcladeShares, scopeHint)
            : normalizeSubcladeShares(m.ySubcladeShares, scopeHint);
      const slices = sharesToSlices(raw);
      if (isOtherOnlySlices(slices)) continue;
      out.push({
        id: m.id,
        display: m.display,
        country: m.country,
        lat: m.lat,
        lon: m.lon,
        n: m.n,
        groupLabel: m.macroGroup,
        slices,
        dominantClade: slices[0].key,
        dominantShare: slices[0].share,
      });
    }
    return out;
  }

  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const combinedCohorts =
    options.extraAncient && options.extraAncient.length > 0
      ? [...baseCohorts, ...options.extraAncient]
      : baseCohorts;
  const scopedCohorts =
    worldScope && worldScope !== 'global'
      ? filterAncientByScope(combinedCohorts, worldScope, includePeriphery)
      : combinedCohorts;
  const cohorts = strictMenaOnly
    ? scopedCohorts.filter(
        c => !isExcludedNonMenaCohort(c) && !isEuropeanLandOutsideMena(c.lon, c.lat),
      )
    : scopedCohorts;
  const includePrehistoric = Boolean(options.includePrehistoric);
  const out: HaplogroupMapPoint[] = [];
  for (const c of cohorts) {
    if (!cohortMatchesEpoch(c, epoch, includePrehistoric)) continue;
    if (!inBounds(c.lon, c.lat) || !c.ySubcladeShares) continue;
    const scopeHint = c.worldScope ?? worldScope;
    const raw =
      granularity === 'macro'
        ? rollupSubcladesToMacro(c.ySubcladeShares, scopeHint)
        : granularity === 'ancestral'
          ? rollupSubcladesToAncestral(c.ySubcladeShares, scopeHint)
          : normalizeSubcladeShares(c.ySubcladeShares, scopeHint);
    const slices = sharesToSlices(raw);
    if (isOtherOnlySlices(slices)) continue;
    out.push({
      id: c.id,
      display: c.display,
      country: c.region,
      lat: c.lat,
      lon: c.lon,
      n: c.n,
      groupLabel: c.subgroup,
      dateRange: c.dateRange,
      citationId: c.citationId,
      slices,
      dominantClade: slices[0].key,
      dominantShare: slices[0].share,
    });
  }
  return out;
}

/**
 * Resolve arbitrary Y-DNA clade IDs strictly into valid canonical IDs for `granularity`,
 * returning an empty array (never silently substituting a default clade) when no valid IDs match.
 */
export function resolveHaplogroupCladeIds(
  cladeIds: readonly string[],
  granularity: HaplogroupGranularity,
): readonly string[] {
  const allowedClades = new Set(getHaplogroupKey(granularity, 'global').map(k => k.id));
  return Array.from(
    new Set(
      cladeIds
        .filter(id => typeof id === 'string')
        .map(id => normalizeCladeAlias(id))
        .filter(id => allowedClades.has(id)),
    ),
  );
}

/**
 * Compute an Ordinary Kriging spatial frequency heatmap (0.0 to 1.0) for ANY single or
 * multi-selected combination of Y-DNA macro haplogroups or deep subclades (e.g. combining
 * I1-M253 + R1b-U106 + I2a2a-M223 + R1a-Z284) across Modern or any historical epoch.
 */
export function computeMultiHaplogroupKriging(
  cladeIds: readonly string[],
  epoch: MapEpoch,
  granularity: HaplogroupGranularity,
  region: MapRegionId,
  options: {
    readonly includePrehistoric?: boolean;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly populations?: readonly ModernPopulation[];
    readonly cohorts?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly gridSize?: { readonly cols: number; readonly rows: number };
  } = {},
): HaplogroupKrigingResult {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const padLon = (bounds.maxLon - bounds.minLon) * 0.18;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.18;

  const uniqueClades = resolveHaplogroupCladeIds(cladeIds, granularity);
  const activeClades =
    uniqueClades.length > 0
      ? uniqueClades
      : [granularity === 'macro' ? 'R1b' : granularity === 'ancestral' ? 'Germanic' : 'R1b-U106'];
  const cladeSet = new Set(activeClades);

  const allPoints = computeHaplogroupMapPoints(epoch, granularity, 'world', options);
  const padded = allPoints.filter(
    p =>
      safeRegion === 'world' ||
      (p.lon >= bounds.minLon - padLon &&
        p.lon <= bounds.maxLon + padLon &&
        p.lat >= bounds.minLat - padLat &&
        p.lat <= bounds.maxLat + padLat),
  );
  const active = padded.length >= 6 ? padded : allPoints;

  const getCombinedShare = (pt: HaplogroupMapPoint): number => {
    let combined = 0;
    for (let i = 0; i < pt.slices.length; i++) {
      if (cladeSet.has(pt.slices[i].key)) combined += pt.slices[i].share;
    }
    return Math.min(1, Math.max(0, combined));
  };

  // Keep co-located sibling annotations via collapseCoLocatedAnchors('max') for UI drawer;
  // for modern epochs, apply singleton suppression + small-sample (n < 8) / diaspora protection
  // and sample-size-weighted trimmed mean so a lone n=1 male (e.g. HG01527 I2a2a or HG01791 DF27)
  // never creates a 100% frequency bullseye; for ancient epochs, pool by sample-size empirical frequency.
  const { annotatedAnchors } = collapseCoLocatedAnchors(
    active,
    getCombinedShare,
    'max',
  );

  let scalarAnchors: { readonly lon: number; readonly lat: number; readonly value: number; readonly weight?: number }[];
  if (epoch === 'modern') {
    const YDNA_DIASPORA_RE = /\b(?:ashkenazi|sephardic|mizrahi|jew(?:ish|s)?|romani|sinti|kalderash)\b/i;
    const singletonScreened = filterModernSurfaceAnchors(
      active.map(pt => ({ ...pt, value: getCombinedShare(pt) })),
    );
    const nonDiaspora = singletonScreened.filter(
      pt => !YDNA_DIASPORA_RE.test(`${pt.id} ${pt.display}`),
    );
    const pool = nonDiaspora.length >= 2 ? nonDiaspora : singletonScreened;
    const wellSampled = pool.filter(
      pt => typeof pt.n === 'number' && Number.isFinite(pt.n) && pt.n >= 8,
    );
    const surfacePool =
      wellSampled.length >= 2
        ? (() => {
            const filtered = pool.filter(pt => {
              const nVal = typeof pt.n === 'number' && Number.isFinite(pt.n) ? pt.n : 0;
              if (nVal >= 8) return true;
              if (pt.id.startsWith('m17_') && nVal <= 2) return false;
              for (let j = 0; j < wellSampled.length; j++) {
                const o = wellSampled[j];
                if (Math.hypot(o.lon - pt.lon, o.lat - pt.lat) <= 4.0) return false;
              }
              return true;
            });
            return filtered.length >= 2 ? filtered : pool;
          })()
        : pool;
    const { surfaceAnchors } = collapseCoLocatedAnchors(surfacePool, getCombinedShare, 'max');
    scalarAnchors = surfaceAnchors.map(pt => ({
      lon: pt.lon,
      lat: pt.lat,
      value:
        typeof pt.surfaceValue === 'number' && Number.isFinite(pt.surfaceValue)
          ? pt.surfaceValue
          : getCombinedShare(pt),
      weight:
        typeof pt.surfaceWeight === 'number' && Number.isFinite(pt.surfaceWeight)
          ? pt.surfaceWeight
          : Math.sqrt(Math.max(1, typeof pt.n === 'number' && Number.isFinite(pt.n) ? pt.n : 1)),
    }));
  } else {
    const clusterDeg = 0.55;
    const buckets = new Map<string, { lonSum: number; latSum: number; valSum: number; wSum: number }>();
    for (let i = 0; i < active.length; i++) {
      const pt = active[i];
      const w = Math.max(1, typeof pt.n === 'number' && Number.isFinite(pt.n) ? pt.n : 1);
      const bx = Math.round(pt.lon / clusterDeg);
      const by = Math.round(pt.lat / clusterDeg);
      const key = `${bx}|${by}`;
      let b = buckets.get(key);
      if (!b) {
        b = { lonSum: 0, latSum: 0, valSum: 0, wSum: 0 };
        buckets.set(key, b);
      }
      b.lonSum += pt.lon * w;
      b.latSum += pt.lat * w;
      b.valSum += getCombinedShare(pt) * w;
      b.wSum += w;
    }
    scalarAnchors = Array.from(buckets.values()).map(b => ({
      lon: b.lonSum / b.wSum,
      lat: b.latSum / b.wSum,
      value: b.valSum / b.wSum,
      weight: Math.min(8, Math.sqrt(b.wSum)),
    }));
  }

  const maxObserved = scalarAnchors.reduce((mx, a) => (a.value > mx ? a.value : mx), 0.1);
  const scaleCeil = Math.min(1, Math.max(0.25, Math.ceil(maxObserved * 10) / 10));
  const baseSettlement = resolveSettlementEpoch(epoch, options.populations);
  const settlementEpoch =
    baseSettlement === 'modern' && options.extraModern && options.extraModern.length > 0
      ? resolveSettlementEpoch(epoch, options.extraModern)
      : baseSettlement;

  const solved = solveScalarKrigingGrid(scalarAnchors, safeRegion, {
    maxScale: scaleCeil,
    clampMax: 1,
    gridSize: resolveValidatedGridSize(
      options.gridSize,
      safeRegion === 'world' ? { cols: 400, rows: 200 } : { cols: 168, rows: 108 },
    ),
    contourStepOverride: scaleCeil <= 0.4 ? 0.05 : 0.1,
    worldScope: options.worldScope,
    epoch: settlementEpoch,
    atlanticBarrier: true,
  });

  const visiblePoints = annotatedAnchors.filter(
    p =>
      p.lon >= bounds.minLon &&
      p.lon <= bounds.maxLon &&
      p.lat >= bounds.minLat &&
      p.lat <= bounds.maxLat,
  );

  const t1 = nowMs();
  return {
    cladeId: activeClades.join(' + '),
    cladeIds: activeClades,
    epoch,
    granularity,
    region: solved.region,
    bounds: solved.bounds,
    cols: solved.cols,
    rows: solved.rows,
    values: solved.values,
    landMask: solved.landMask,
    minFreq: solved.minVal,
    maxFreq: solved.maxVal,
    points: visiblePoints.length > 0 ? visiblePoints : annotatedAnchors,
    contours: solved.contours,
    contourStep: solved.contourStep,
    elapsedMs: Math.max(1, Math.round(t1 - t0)),
  };
}

/**
 * Compute an Ordinary Kriging spatial frequency heatmap (0.0 to 1.0) for a single selected
 * Y-DNA macro haplogroup or deep subclade across Modern or any historical epoch.
 */
export function computeHaplogroupKriging(
  cladeId: string,
  epoch: MapEpoch,
  granularity: HaplogroupGranularity,
  region: MapRegionId,
  options: {
    readonly includePrehistoric?: boolean;
    readonly populations?: readonly ModernPopulation[];
    readonly cohorts?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly gridSize?: { readonly cols: number; readonly rows: number };
  } = {},
): HaplogroupKrigingResult {
  return computeMultiHaplogroupKriging([cladeId], epoch, granularity, region, options);
}
