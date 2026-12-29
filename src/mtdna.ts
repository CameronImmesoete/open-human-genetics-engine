import type {
  AncientCohort,
  CitationRecord,
  ContourSegment,
  GeoBounds,
  HaplogroupGranularity,
  HaplogroupKrigingResult,
  HaplogroupMapPoint,
  MapEpoch,
  MapPieSlice,
  MapRegionId,
  ModernPopulation,
  WorldScopeId,
} from './types.js';
import { isAlternativeModernComposite } from './alternativeModernEras.js';
import { G25_CITATIONS } from './citations.js';
import { MODERN_POPULATIONS } from './datasets.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import {
  MTDNA_MACRO_CLADES,
  MTDNA_SUBCLADE_TO_MACRO,
  normalizeMtDnaMacroClade,
  normalizeMtDnaSubclade,
  type MtDnaMacroClade,
} from './mtdnaMacroClade.js';
export { MTDNA_MACRO_CLADES, normalizeMtDnaMacroClade, normalizeMtDnaSubclade, type MtDnaMacroClade };
import {
  computeMultiHaplogroupKriging,
  resolveHaplogroupCladeIds,
  type ScopedHaplogroupKeyEntry,
} from './haplogroups.js';
import { collapseCoLocatedAnchors, filterModernSurfaceAnchors, solveScalarKrigingGrid } from './kriging.js';
import {
  getAadrAncientMtDnaSites,
  getCoreModernMtDnaProfile,
  getCoreModernMtSubcladeShares,
  isMtDnaBaselinesLoaded,
  loadMtDnaBaselines,
  MTDNA_CORPUS_COUNTS,
  registerMtDnaBaselines,
  type AncientMtDnaSiteRecord,
  type ModernMtDnaProfileEntry,
  type MtDnaBaselinesProvider,
} from './mtdnaBaselinesRegistry.js';
import {
  getCachedLandMaskForEpoch,
  isEuropeanLandOutsideMena,
  MAP_REGION_BOUNDS,
  resolveSettlementEpoch,
  resolveValidatedGridSize,
} from './worldGeo.js';
import {
  filterIndigenousModernPopulations,
  filterModernByScope,
  getPeripheryScopes,
  isExcludedNonMenaCohort,
} from './worldScopes.js';

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/** Mandatory scientific caveat for uniparental maternal mtDNA geographic distributions. */
export const MTDNA_INTERPRETIVE_CAVEAT =
  'Mitochondrial DNA traces only a single direct maternal line (one ancestor out of 2^n biological ancestors n generations ago). Macro-clade and subclade maps summarize historical matrilineal continuity and female-mediated gene flow, never deterministic language, nationality, or ethnicity.';

/**
 * Crossref-verified peer-reviewed mtDNA phylogeny, modern frequency, and sex-biased migration
 * bibliography complementing `G25_CITATIONS` and `HAPLOGROUP_CITATIONS`.
 */
export const MTDNA_CITATIONS: Readonly<Record<string, CitationRecord>> = {
  andrews1999: {
    id: 'andrews1999',
    authors: 'Andrews, R. M., Kubacka, I., Chinnery, P. F., ..., & Turnbull, D. M.',
    year: 1999,
    title: 'Reanalysis and revision of the Cambridge reference sequence for human mitochondrial DNA',
    journal: 'Nature Genetics',
    doi: '10.1038/13779',
    url: 'https://doi.org/10.1038/13779',
  },
  vanoven2009: {
    id: 'vanoven2009',
    authors: 'van Oven, M., & Kayser, M.',
    year: 2009,
    title: 'Updated comprehensive phylogenetic tree of global human mitochondrial DNA variation',
    journal: 'Human Mutation',
    doi: '10.1002/humu.20921',
    url: 'https://doi.org/10.1002/humu.20921',
  },
  vanoven2015: {
    id: 'vanoven2015',
    authors: 'van Oven, M.',
    year: 2015,
    title: 'PhyloTree Build 17: Growing the human mitochondrial DNA tree',
    journal: 'Forensic Science International: Genetics Supplement Series',
    doi: '10.1016/j.fsigss.2015.09.155',
    url: 'https://doi.org/10.1016/j.fsigss.2015.09.155',
  },
  soares2009: {
    id: 'soares2009',
    authors: 'Soares, P., Ermini, L., Thomson, N., ..., & Richards, M. B.',
    year: 2009,
    title: 'Correcting for Purifying Selection: An Improved Human Mitochondrial Molecular Clock',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2009.05.001',
    url: 'https://doi.org/10.1016/j.ajhg.2009.05.001',
  },
  behar2012: {
    id: 'behar2012',
    authors: 'Behar, D. M., van Oven, M., Rosset, S., ..., & Torroni, A.',
    year: 2012,
    title: 'A Copernican Reassessment of the Human Mitochondrial DNA Tree from its Root',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2012.03.002',
    url: 'https://doi.org/10.1016/j.ajhg.2012.03.002',
  },
  mishmar2003: {
    id: 'mishmar2003',
    authors: 'Mishmar, D., Ruiz-Pesini, E., Golik, P., ..., & Wallace, D. C.',
    year: 2003,
    title: 'Natural selection shaped regional mtDNA variation in humans',
    journal: 'Proceedings of the National Academy of Sciences',
    doi: '10.1073/pnas.0136972100',
    url: 'https://doi.org/10.1073/pnas.0136972100',
  },
  mallick2024aadr: {
    id: 'mallick2024aadr',
    authors: 'Mallick, S., Micco, A., Mah, M., ..., & Reich, D.',
    year: 2024,
    title: 'The Allen Ancient DNA Resource (AADR): a curated compendium of ancient human genomes',
    journal: 'Scientific Data',
    doi: '10.1038/s41597-024-03031-7',
    url: 'https://doi.org/10.1038/s41597-024-03031-7',
  },
  richards2000: {
    id: 'richards2000',
    authors: 'Richards, M., Macaulay, V., Hickey, E., ..., & Sykes, B.',
    year: 2000,
    title: 'Tracing European Founder Lineages in the Near Eastern mtDNA Pool',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/s0002-9297(07)62954-1',
    url: 'https://doi.org/10.1016/s0002-9297(07)62954-1',
  },
  achilli2004: {
    id: 'achilli2004',
    authors: 'Achilli, A., Rengo, C., Magri, C., ..., & Torroni, A.',
    year: 2004,
    title: 'The Molecular Dissection of mtDNA Haplogroup H Confirms That the Franco-Cantabrian Glacial Refuge Was a Major Source for the European Gene Pool',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/425590',
    url: 'https://doi.org/10.1086/425590',
  },
  torroni2006: {
    id: 'torroni2006',
    authors: 'Torroni, A., Achilli, A., Macaulay, V., Richards, M., & Bandelt, H. J.',
    year: 2006,
    title: 'Harvesting the fruit of the human mtDNA tree',
    journal: 'Trends in Genetics',
    doi: '10.1016/j.tig.2006.04.001',
    url: 'https://doi.org/10.1016/j.tig.2006.04.001',
  },
  roostalu2007: {
    id: 'roostalu2007',
    authors: 'Roostalu, U., Kutuev, I., Loogvali, E. L., ..., & Villems, R.',
    year: 2007,
    title: 'Origin and Expansion of Haplogroup H, the Dominant Human Mitochondrial DNA Lineage in West Eurasia',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msl173',
    url: 'https://doi.org/10.1093/molbev/msl173',
  },
  pala2012: {
    id: 'pala2012',
    authors: 'Pala, M., Olivieri, A., Achilli, A., ..., & Torroni, A.',
    year: 2012,
    title: 'Mitochondrial DNA Signals of Late Glacial Recolonization of Europe from Near Eastern Refugia',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2012.04.003',
    url: 'https://doi.org/10.1016/j.ajhg.2012.04.003',
  },
  olivieri2006: {
    id: 'olivieri2006',
    authors: 'Olivieri, A., Achilli, A., Pala, M., ..., & Torroni, A.',
    year: 2006,
    title: 'The mtDNA Legacy of the Levantine Early Upper Palaeolithic in Africa',
    journal: 'Science',
    doi: '10.1126/science.1135566',
    url: 'https://doi.org/10.1126/science.1135566',
  },
  malyarchuk2010: {
    id: 'malyarchuk2010',
    authors: 'Malyarchuk, B., Derenko, M., Denisova, G., & Kravtsova, O.',
    year: 2010,
    title: 'Mitogenomic Diversity in Tatars from the Volga-Ural Region of Russia',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msq065',
    url: 'https://doi.org/10.1093/molbev/msq065',
  },
  costa2013: {
    id: 'costa2013',
    authors: 'Costa, M. D., Pereira, J. B., Pala, M., ..., & Richards, M. B.',
    year: 2013,
    title: 'A substantial prehistoric European ancestry amongst Ashkenazi maternal lineages',
    journal: 'Nature Communications',
    doi: '10.1038/ncomms3543',
    url: 'https://doi.org/10.1038/ncomms3543',
  },
  brotherton2013: {
    id: 'brotherton2013',
    authors: 'Brotherton, P., Haak, W., Templeton, J., ..., & Cooper, A.',
    year: 2013,
    title: 'Neolithic mitochondrial haplogroup H genomes and the genetic origins of Europeans',
    journal: 'Nature Communications',
    doi: '10.1038/ncomms2656',
    url: 'https://doi.org/10.1038/ncomms2656',
  },
  brandt2013: {
    id: 'brandt2013',
    authors: 'Brandt, G., Haak, W., Adler, C. J., ..., & Alt, K. W.',
    year: 2013,
    title: 'Ancient DNA Reveals Key Stages in the Formation of Central European Mitochondrial Genetic Diversity',
    journal: 'Science',
    doi: '10.1126/science.1241844',
    url: 'https://doi.org/10.1126/science.1241844',
  },
  posth2016: {
    id: 'posth2016',
    authors: 'Posth, C., Renaud, G., Mittnik, A., ..., & Krause, J.',
    year: 2016,
    title: 'Pleistocene Mitochondrial Genomes Suggest a Single Major Dispersal of Non-Africans and a Late Glacial Population Turnover in Europe',
    journal: 'Current Biology',
    doi: '10.1016/j.cub.2016.01.037',
    url: 'https://doi.org/10.1016/j.cub.2016.01.037',
  },
  helgason2001: {
    id: 'helgason2001',
    authors: 'Helgason, A., Hickey, E., Goodacre, S., ..., & Stefansson, K.',
    year: 2001,
    title: 'mtDNA and the Islands of the North Atlantic: Estimating the Proportions of Norse and Gaelic Ancestry',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/318785',
    url: 'https://doi.org/10.1086/318785',
  },
  salas2002: {
    id: 'salas2002',
    authors: 'Salas, A., Richards, M., De la Fe, T., ..., & Bandelt, H. J.',
    year: 2002,
    title: 'The Making of the African mtDNA Landscape',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/344348',
    url: 'https://doi.org/10.1086/344348',
  },
  gonder2007: {
    id: 'gonder2007',
    authors: 'Gonder, M. K., Mortensen, H. M., Reed, F. A., de Sousa, A., & Tishkoff, S. A.',
    year: 2007,
    title: 'Whole-mtDNA Genome Sequence Analysis of Ancient African Lineages',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msl209',
    url: 'https://doi.org/10.1093/molbev/msl209',
  },
  behar2008: {
    id: 'behar2008',
    authors: 'Behar, D. M., Villems, R., Soodyall, H., ..., & Rosset, S.',
    year: 2008,
    title: 'The Dawn of Human Matrilineal Diversity',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2008.04.002',
    url: 'https://doi.org/10.1016/j.ajhg.2008.04.002',
  },
  chan2019: {
    id: 'chan2019',
    authors: 'Chan, E. K. F., Timmermann, A., Baldi, B. F., ..., & Hayes, V. M.',
    year: 2019,
    title: 'Human origins in a southern African palaeo-wetland and first migrations',
    journal: 'Nature',
    doi: '10.1038/s41586-019-1714-1',
    url: 'https://doi.org/10.1038/s41586-019-1714-1',
  },
  metspalu2004: {
    id: 'metspalu2004',
    authors: 'Metspalu, M., Kivisild, T., Metspalu, E., ..., & Villems, R.',
    year: 2004,
    title: 'Most of the extant mtDNA boundaries in South and Southwest Asia were likely shaped during the initial settlement of Eurasia',
    journal: 'BMC Genetics',
    doi: '10.1186/1471-2156-5-26',
    url: 'https://doi.org/10.1186/1471-2156-5-26',
  },
  palanichamy2004: {
    id: 'palanichamy2004',
    authors: 'Palanichamy, M. G., Sun, C., Agrawal, S., ..., & Zhang, Y. P.',
    year: 2004,
    title: 'Phylogeny of Mitochondrial DNA Macrohaplogroup N in India, Based on Complete Sequencing',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/425871',
    url: 'https://doi.org/10.1086/425871',
  },
  chandrasekar2009: {
    id: 'chandrasekar2009',
    authors: 'Chandrasekar, A., Kumar, S., Sreenath, J., ..., & Rao, V. R.',
    year: 2009,
    title: 'Updating Phylogeny of Mitochondrial DNA Macrohaplogroup M in India',
    journal: 'PLoS ONE',
    doi: '10.1371/journal.pone.0007447',
    url: 'https://doi.org/10.1371/journal.pone.0007447',
  },
  macaulay2005: {
    id: 'macaulay2005',
    authors: 'Macaulay, V., Hill, C., Achilli, A., ..., & Richards, M.',
    year: 2005,
    title: 'Single, Rapid Coastal Settlement of Asia Revealed by Analysis of Complete Mitochondrial Genomes',
    journal: 'Science',
    doi: '10.1126/science.1109792',
    url: 'https://doi.org/10.1126/science.1109792',
  },
  kong2006: {
    id: 'kong2006',
    authors: 'Kong, Q. P., Bandelt, H. J., Sun, C., ..., & Zhang, Y. P.',
    year: 2006,
    title: 'Updating the East Asian mtDNA phylogeny: a prerequisite for the identification of pathogenic mutations',
    journal: 'Human Molecular Genetics',
    doi: '10.1093/hmg/ddl130',
    url: 'https://doi.org/10.1093/hmg/ddl130',
  },
  derenko2007: {
    id: 'derenko2007',
    authors: 'Derenko, M., Malyarchuk, B., Grzybowski, T., ..., & Zakharov, I.',
    year: 2007,
    title: 'Phylogeographic Analysis of Mitochondrial DNA in Northern Asian Populations',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/522933',
    url: 'https://doi.org/10.1086/522933',
  },
  soares2008: {
    id: 'soares2008',
    authors: 'Soares, P., Trejaut, J. A., Loo, J. H., ..., & Richards, M.',
    year: 2008,
    title: 'Climate Change and Postglacial Human Dispersals in Southeast Asia',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msn068',
    url: 'https://doi.org/10.1093/molbev/msn068',
  },
  soares2011: {
    id: 'soares2011',
    authors: 'Soares, P., Rito, T., Trejaut, J., ..., & Richards, M. B.',
    year: 2011,
    title: 'Ancient Voyaging and Polynesian Origins',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2011.01.009',
    url: 'https://doi.org/10.1016/j.ajhg.2011.01.009',
  },
  malaspinas2016: {
    id: 'malaspinas2016',
    authors: 'Malaspinas, A. S., Westaway, M. C., Muller, C., ..., & Willerslev, E.',
    year: 2016,
    title: 'A genomic history of Aboriginal Australia',
    journal: 'Nature',
    doi: '10.1038/nature18299',
    url: 'https://doi.org/10.1038/nature18299',
  },
  tamm2007: {
    id: 'tamm2007',
    authors: 'Tamm, E., Kivisild, T., Reidla, M., ..., & Malhi, R. S.',
    year: 2007,
    title: 'Beringian Standstill and Spread of Native American Founders',
    journal: 'PLoS ONE',
    doi: '10.1371/journal.pone.0000829',
    url: 'https://doi.org/10.1371/journal.pone.0000829',
  },
  achilli2008: {
    id: 'achilli2008',
    authors: 'Achilli, A., Perego, U. A., Bravi, C. M., ..., & Torroni, A.',
    year: 2008,
    title: 'The Phylogeny of the Four Pan-American MtDNA Haplogroups: Implications for Evolutionary and Disease Studies',
    journal: 'PLoS ONE',
    doi: '10.1371/journal.pone.0001764',
    url: 'https://doi.org/10.1371/journal.pone.0001764',
  },
  perego2009: {
    id: 'perego2009',
    authors: 'Perego, U. A., Achilli, A., Angerhofer, N., ..., & Torroni, A.',
    year: 2009,
    title: 'Distinctive Paleo-Indian Migration Routes from Beringia Marked by Two Rare mtDNA Haplogroups',
    journal: 'Current Biology',
    doi: '10.1016/j.cub.2008.11.058',
    url: 'https://doi.org/10.1016/j.cub.2008.11.058',
  },
  llamas2016: {
    id: 'llamas2016',
    authors: 'Llamas, B., Fehren-Schmitz, L., Valverde, G., ..., & Cooper, A.',
    year: 2016,
    title: 'Ancient mitochondrial DNA provides high-resolution time scale of the peopling of the Americas',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.1501385',
    url: 'https://doi.org/10.1126/sciadv.1501385',
  },
  goldberg2017: {
    id: 'goldberg2017',
    authors: 'Goldberg, A., Gunther, T., Rosenberg, N. A., & Jakobsson, M.',
    year: 2017,
    title: 'Ancient X chromosomes reveal contrasting sex bias in Neolithic and Bronze Age Eurasia',
    journal: 'Proceedings of the National Academy of Sciences',
    doi: '10.1073/pnas.1616392114',
    url: 'https://doi.org/10.1073/pnas.1616392114',
  },
  alves2000: {
    id: 'alves2000',
    authors: 'Alves-Silva, J., da Silva Santos, M., Guimaraes, P. E., ..., & Pena, S. D.',
    year: 2000,
    title: 'The Ancestry of Brazilian mtDNA Lineages',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/303004',
    url: 'https://doi.org/10.1086/303004',
  },
  carvalhosilva2001: {
    id: 'carvalhosilva2001',
    authors: 'Carvalho-Silva, D. R., Santos, F. R., Rocha, J., & Pena, S. D.',
    year: 2001,
    title: 'The Phylogeography of Brazilian Y-Chromosome Lineages',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1086/316931',
    url: 'https://doi.org/10.1086/316931',
  },
  bedoya2006: {
    id: 'bedoya2006',
    authors: 'Bedoya, G., Montoya, P., Garcia, J., ..., & Ruiz-Linares, A.',
    year: 2006,
    title: 'Admixture dynamics in Hispanics: A shift in the nuclear genetic ancestry of a South American population isolate',
    journal: 'Proceedings of the National Academy of Sciences',
    doi: '10.1073/pnas.0508716103',
    url: 'https://doi.org/10.1073/pnas.0508716103',
  },
  wang2008: {
    id: 'wang2008',
    authors: 'Wang, S., Ray, N., Rojas, W., ..., & Ruiz-Linares, A.',
    year: 2008,
    title: 'Geographic Patterns of Genome Admixture in Latin American Mestizos',
    journal: 'PLoS Genetics',
    doi: '10.1371/journal.pgen.1000037',
    url: 'https://doi.org/10.1371/journal.pgen.1000037',
  },
  wood2005: {
    id: 'wood2005',
    authors: 'Wood, E. T., Stover, D. A., Ehret, C., ..., & Hammer, M. F.',
    year: 2005,
    title: 'Contrasting patterns of Y chromosome and mtDNA variation in Africa: evidence for sex-biased demographic processes',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/sj.ejhg.5201408',
    url: 'https://doi.org/10.1038/sj.ejhg.5201408',
  },
  destrobisol2004: {
    id: 'destrobisol2004',
    authors: 'Destro-Bisol, G., Donati, F., Coia, V., ..., & Spedini, G.',
    year: 2004,
    title: 'Variation of Female and Male Lineages in Sub-Saharan Populations: the Importance of Sociocultural Factors',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msh186',
    url: 'https://doi.org/10.1093/molbev/msh186',
  },
  kayser2006: {
    id: 'kayser2006',
    authors: 'Kayser, M., Brauer, S., Cordaux, R., ..., & Stoneking, M.',
    year: 2006,
    title: 'Melanesian and Asian Origins of Polynesians: mtDNA and Y Chromosome Gradients Across the Pacific',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msl093',
    url: 'https://doi.org/10.1093/molbev/msl093',
  },
};

/** Landmark peer-reviewed sex-biased Y-DNA vs mtDNA migration citations. */
export const MTDNA_SEX_BIAS_CITATION_IDS: readonly string[] = [
  'goldberg2017',
  'helgason2001',
  'alves2000',
  'carvalhosilva2001',
  'bedoya2006',
  'wang2008',
  'wood2005',
  'destrobisol2004',
  'kayser2006',
];

/** Resolve an mtDNA citation ID across both MTDNA_CITATIONS and G25_CITATIONS. */
export function resolveMtDnaCitation(id: string): CitationRecord | undefined {
  if (Object.hasOwn(MTDNA_CITATIONS, id)) return MTDNA_CITATIONS[id];
  if (Object.hasOwn(G25_CITATIONS, id)) return G25_CITATIONS[id];
  return undefined;
}

type MacroSpecTuple = readonly [
  id: MtDnaMacroClade,
  label: string,
  color: string,
  ink: string,
  associatedLabel: string,
  geographicPeak: string,
  horizon: string,
  explanation: string,
  citationIds: readonly string[],
  worldScopes: readonly WorldScopeId[],
];

type SubcladeSpecTuple = readonly [
  id: string,
  label: string,
  macroGroup: MtDnaMacroClade,
  ancestralCluster: string,
  color: string,
  ink: string,
  associatedLabel: string,
  citationIds: readonly string[],
  worldScopes: readonly WorldScopeId[],
];

type AncestralSpecTuple = readonly [
  id: string,
  label: string,
  color: string,
  ink: string,
  subclades: readonly string[],
  citationIds: readonly string[],
  worldScopes: readonly WorldScopeId[],
];

const MTDNA_SPECS_MAX_INFLATED_BYTES = 40960 as const;
const MTDNA_SPECS_Z64 = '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';
const [RAW_MACRO_SPECS, RAW_SUBCLADE_SPECS, RAW_ANCESTRAL_SPECS] = JSON.parse(
  decodeUtf8Bytes(inflateRawBase64(MTDNA_SPECS_Z64, MTDNA_SPECS_MAX_INFLATED_BYTES)),
) as readonly [
  readonly MacroSpecTuple[],
  readonly SubcladeSpecTuple[],
  readonly AncestralSpecTuple[],
];

/** Tier 1: All 30 canonical PhyloTree Build 17 maternal macro-haplogroups with unique WCAG AA swatches. */
export const MTDNA_MACRO_KEY: readonly ScopedHaplogroupKeyEntry[] = RAW_MACRO_SPECS.map(s => ({
  id: s[0],
  label: s[1],
  macroGroup: s[0],
  isMacro: true,
  synonyms: [s[0]],
  associatedLabel: s[4],
  geographicPeak: s[5],
  horizon: s[6],
  color: s[2],
  ink: s[3],
  explanation: s[7],
  citationIds: s[8],
  worldScopes: s[9],
}));

/** Tier 2: All 74 canonical PhyloTree Build 17 deep maternal subclades. */
export const MTDNA_SUBCLADE_KEY: readonly ScopedHaplogroupKeyEntry[] = RAW_SUBCLADE_SPECS.map(s => ({
  id: s[0],
  label: s[1],
  macroGroup: s[2],
  isMacro: false,
  synonyms: [s[0]],
  associatedLabel: s[6],
  geographicPeak: s[6],
  horizon: s[3],
  color: s[4],
  ink: s[5],
  explanation: `${s[6]} (macro-haplogroup ${s[2]}, historical cluster ${s[3]}).`,
  citationIds: s[7],
  worldScopes: s[8],
}));

const SUBCLADE_TO_MACRO_MAP = MTDNA_SUBCLADE_TO_MACRO;
const SUBCLADE_TO_ANCESTRAL_MAP = new Map<string, string>(
  RAW_SUBCLADE_SPECS.map(s => [s[0], s[3]]),
);

/** Tier 3: 15 historically attested maternal expansion clusters mirroring HAPLOGROUP_ANCESTRAL_KEY. */
export const MTDNA_ANCESTRAL_KEY: readonly ScopedHaplogroupKeyEntry[] = RAW_ANCESTRAL_SPECS.map(s => ({
  id: s[0],
  label: s[1],
  macroGroup: s[0],
  isMacro: false,
  synonyms: s[4],
  associatedLabel: s[1],
  geographicPeak: s[0],
  horizon: s[0],
  color: s[2],
  ink: s[3],
  explanation: `Aggregates canonical maternal subclades ${s[4].join(', ')} into the ${s[0]} historical expansion cluster.`,
  citationIds: s[5],
  worldScopes: s[6],
}));

const ENTRY_LOOKUP = new Map<string, ScopedHaplogroupKeyEntry>();
for (const list of [MTDNA_MACRO_KEY, MTDNA_SUBCLADE_KEY, MTDNA_ANCESTRAL_KEY]) {
  for (const e of list) {
    if (!ENTRY_LOOKUP.has(e.id.toLowerCase())) {
      ENTRY_LOOKUP.set(e.id.toLowerCase(), e);
    }
  }
}

/** Look up any canonical mtDNA macro, subclade, or ancestral-group entry by ID. */
export function getMtDnaEntry(id: string): ScopedHaplogroupKeyEntry | undefined {
  if (!id || typeof id !== 'string') return undefined;
  return ENTRY_LOOKUP.get(id.trim().toLowerCase());
}

/** Return the ordered mtDNA key entries filtered to a WorldScopeId (mirroring getHaplogroupKey). */
export function getMtDnaKey(
  granularity: HaplogroupGranularity,
  worldScope: WorldScopeId = 'global',
  includePeriphery = false,
): readonly ScopedHaplogroupKeyEntry[] {
  const full =
    granularity === 'macro'
      ? MTDNA_MACRO_KEY
      : granularity === 'ancestral'
        ? MTDNA_ANCESTRAL_KEY
        : MTDNA_SUBCLADE_KEY;
  if (worldScope === 'global') return full;
  const allowed = new Set<WorldScopeId>([worldScope]);
  if (includePeriphery) {
    for (const ps of getPeripheryScopes(worldScope)) allowed.add(ps);
  }
  return full.filter(e => e.worldScopes.some(s => allowed.has(s)));
}

/** Return periphery-only mtDNA key entries adjacent to a regional WorldScopeId. */
export function getPeripheryMtDnaKey(
  granularity: HaplogroupGranularity,
  worldScope: WorldScopeId,
): readonly ScopedHaplogroupKeyEntry[] {
  if (worldScope === 'global') return [];
  const coreIds = new Set(getMtDnaKey(granularity, worldScope, false).map(e => e.id));
  return getMtDnaKey(granularity, worldScope, true).filter(e => !coreIds.has(e.id));
}

/**
 * Resolve arbitrary mtDNA clade IDs (macro, subclade, ancestral cluster, or raw PhyloTree strings)
 * strictly into valid canonical IDs for the requested granularity tier, rolling up or expanding
 * across tiers so frequency Kriging and Era Shift never silently return all-zero grids.
 */
export function resolveMtDnaCladeIdsForGranularity(
  cladeIds: readonly string[],
  granularity: HaplogroupGranularity,
): readonly string[] {
  const allowedEntries = getMtDnaKey(granularity, 'global');
  const allowed = new Set<string>(allowedEntries.map(e => e.id));
  const ancestralById = new Map<string, ScopedHaplogroupKeyEntry>(
    MTDNA_ANCESTRAL_KEY.map(e => [e.id.toLowerCase(), e]),
  );
  const macroById = new Map<string, ScopedHaplogroupKeyEntry>(
    MTDNA_MACRO_KEY.map(e => [e.id.toLowerCase(), e]),
  );
  const subcladeById = new Map<string, ScopedHaplogroupKeyEntry>(
    MTDNA_SUBCLADE_KEY.map(e => [e.id.toLowerCase(), e]),
  );
  const out: string[] = [];
  const pushUnique = (id: string): void => {
    if (allowed.has(id) && !out.includes(id)) out.push(id);
  };

  for (let i = 0; i < cladeIds.length; i++) {
    const raw = cladeIds[i];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();

    if (allowed.has(trimmed)) {
      pushUnique(trimmed);
      continue;
    }

    const ancEntry = ancestralById.get(lower);
    const macEntry = macroById.get(lower);
    const subEntry = subcladeById.get(lower);

    if (granularity === 'macro') {
      if (macEntry) {
        pushUnique(macEntry.id);
        continue;
      }
      if (subEntry) {
        pushUnique(subEntry.macroGroup);
        continue;
      }
      if (ancEntry) {
        for (let j = 0; j < ancEntry.synonyms.length; j++) {
          const m = SUBCLADE_TO_MACRO_MAP.get(ancEntry.synonyms[j]);
          if (m) pushUnique(m);
        }
        continue;
      }
    } else if (granularity === 'subclade') {
      if (subEntry) {
        pushUnique(subEntry.id);
        continue;
      }
      if (macEntry) {
        for (let j = 0; j < MTDNA_SUBCLADE_KEY.length; j++) {
          if (MTDNA_SUBCLADE_KEY[j].macroGroup === macEntry.id) {
            pushUnique(MTDNA_SUBCLADE_KEY[j].id);
          }
        }
        continue;
      }
      if (ancEntry) {
        for (let j = 0; j < ancEntry.synonyms.length; j++) {
          pushUnique(ancEntry.synonyms[j]);
        }
        continue;
      }
    } else {
      // granularity === 'ancestral'
      if (ancEntry) {
        pushUnique(ancEntry.id);
        continue;
      }
      if (subEntry) {
        const a = SUBCLADE_TO_ANCESTRAL_MAP.get(subEntry.id);
        if (a) pushUnique(a);
        continue;
      }
      if (macEntry) {
        for (let j = 0; j < MTDNA_SUBCLADE_KEY.length; j++) {
          if (MTDNA_SUBCLADE_KEY[j].macroGroup === macEntry.id) {
            const a = SUBCLADE_TO_ANCESTRAL_MAP.get(MTDNA_SUBCLADE_KEY[j].id);
            if (a) pushUnique(a);
          }
        }
        continue;
      }
    }

    const normSub = normalizeMtDnaSubclade(trimmed);
    if (!normSub) continue;
    if (granularity === 'subclade') {
      pushUnique(normSub);
    } else if (granularity === 'macro') {
      const m = SUBCLADE_TO_MACRO_MAP.get(normSub);
      if (m) pushUnique(m);
    } else {
      const a = SUBCLADE_TO_ANCESTRAL_MAP.get(normSub);
      if (a) pushUnique(a);
    }
  }

  return out;
}

/** Roll up canonical mtDNA subclade shares into normalized macro-haplogroup shares summing to 1. */
export function rollupMtSubcladesToMacro(
  shares: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const acc = new Map<string, number>();
  let total = 0;
  for (const [k, v] of Object.entries(shares)) {
    if (!Number.isFinite(v) || v <= 0) continue;
    const macro = SUBCLADE_TO_MACRO_MAP.get(k) ?? normalizeMtDnaMacroClade(k) ?? 'Other';
    acc.set(macro, (acc.get(macro) ?? 0) + v);
    total += v;
  }
  if (total <= 0) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of acc.entries()) {
    out[k] = v / total;
  }
  return out;
}

/** Roll up canonical mtDNA subclade shares into the 15 historically attested ancestral maternal clusters. */
export function rollupMtSubcladesToAncestral(
  shares: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const acc = new Map<string, number>();
  let total = 0;
  for (const [k, v] of Object.entries(shares)) {
    if (!Number.isFinite(v) || v <= 0) continue;
    const canonSub = SUBCLADE_TO_ANCESTRAL_MAP.has(k) ? k : (normalizeMtDnaSubclade(k) ?? 'Other');
    const anc = SUBCLADE_TO_ANCESTRAL_MAP.get(canonSub) ?? 'Other';
    acc.set(anc, (acc.get(anc) ?? 0) + v);
    total += v;
  }
  if (total <= 0) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of acc.entries()) {
    out[k] = v / total;
  }
  return out;
}

function resolveModernMtShares(
  pop: ModernPopulation,
): { readonly shares: Readonly<Record<string, number>>; readonly citationId: string } | null {
  if (pop.mtSubcladeShares && Object.keys(pop.mtSubcladeShares).length > 0) {
    return { shares: pop.mtSubcladeShares, citationId: pop.citationId ?? 'richards2000' };
  }
  if (isAlternativeModernComposite(pop) && Array.isArray(pop.constituents) && pop.constituents.length > 0) {
    const acc = new Map<string, number>();
    let totalW = 0;
    let firstCit = 'richards2000';
    for (let i = 0; i < pop.constituents.length; i++) {
      const c = pop.constituents[i];
      if (!Number.isFinite(c.weight) || c.weight <= 0) continue;
      const prof = getCoreModernMtDnaProfile(c.sourceId);
      if (!prof) continue;
      if (totalW === 0) firstCit = prof.citationId;
      totalW += c.weight;
      for (const [sub, v] of Object.entries(prof.shares)) {
        acc.set(sub, (acc.get(sub) ?? 0) + c.weight * v);
      }
    }
    if (totalW > 0) {
      const out: Record<string, number> = {};
      for (const [k, v] of acc.entries()) out[k] = v / totalW;
      return { shares: out, citationId: firstCit };
    }
  }
  const direct = getCoreModernMtDnaProfile(pop.id);
  if (direct) return { shares: direct.shares, citationId: direct.citationId };
  const stratumRec = pop as {
    readonly isConstituentStratum?: boolean;
    readonly constituents?: readonly { readonly sourceId: string }[];
  };
  if (
    stratumRec.isConstituentStratum &&
    Array.isArray(stratumRec.constituents) &&
    stratumRec.constituents.length === 1
  ) {
    const stratumProf = getCoreModernMtDnaProfile(stratumRec.constituents[0].sourceId);
    if (stratumProf) return { shares: stratumProf.shares, citationId: stratumProf.citationId };
  }
  return null;
}

function sharesToSortedSlices(
  rawShares: Readonly<Record<string, number>>,
  granularity: HaplogroupGranularity,
): readonly MapPieSlice[] {
  const rolled =
    granularity === 'macro'
      ? rollupMtSubcladesToMacro(rawShares)
      : granularity === 'ancestral'
        ? rollupMtSubcladesToAncestral(rawShares)
        : (() => {
            const acc = new Map<string, number>();
            let sum = 0;
            for (const [k, v] of Object.entries(rawShares)) {
              if (!Number.isFinite(v) || v <= 0) continue;
              const canon = SUBCLADE_TO_MACRO_MAP.has(k) ? k : (normalizeMtDnaSubclade(k) ?? 'Other');
              acc.set(canon, (acc.get(canon) ?? 0) + v);
              sum += v;
            }
            const out: Record<string, number> = {};
            if (sum > 0) {
              for (const [k, v] of acc.entries()) out[k] = v / sum;
            }
            return out;
          })();

  const slices: MapPieSlice[] = [];
  for (const [key, share] of Object.entries(rolled)) {
    if (share >= 0.005) slices.push({ key, share });
  }
  slices.sort((a, b) => b.share - a.share || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return slices;
}

export interface MtDnaMapOptions {
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly includePost1492?: boolean;
  readonly populations?: readonly ModernPopulation[];
  readonly cohorts?: readonly AncientCohort[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
  readonly gridSize?: { readonly cols: number; readonly rows: number };
}

/**
 * Mode 1 & Mode 2 (Haplogroups & Subclades / Ancestral): Compute georeferenced maternal mtDNA
 * pie points across any of the 5 epochs and any MapRegionId using real AADR v66.p1 PASS ancient
 * burials and peer-reviewed modern frequency baselines (mirroring computeHaplogroupMapPoints).
 */
export function computeMtDnaMapPoints(
  epoch: MapEpoch,
  granularity: HaplogroupGranularity = 'macro',
  region: MapRegionId = 'europe',
  options: MtDnaMapOptions = {},
): readonly HaplogroupMapPoint[] {
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const padLon = (bounds.maxLon - bounds.minLon) * 0.14;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.14;
  const inBounds = (lon: number, lat: number): boolean =>
    safeRegion === 'world' ||
    (lon >= bounds.minLon - padLon &&
      lon <= bounds.maxLon + padLon &&
      lat >= bounds.minLat - padLat &&
      lat <= bounds.maxLat + padLat);

  const strictMenaOnly = options.worldScope === 'mena' && !options.includePeriphery;
  const pts: HaplogroupMapPoint[] = [];

  if (epoch === 'modern') {
    const baseMod = options.populations ?? MODERN_POPULATIONS;
    const rawMod =
      options.extraModern && options.extraModern.length > 0
        ? [...baseMod, ...options.extraModern]
        : baseMod;
    const filteredIndig = options.includePost1492 ? rawMod : filterIndigenousModernPopulations(rawMod);
    const scopedMod =
      options.worldScope && options.worldScope !== 'global'
        ? filterModernByScope(filteredIndig, options.worldScope, Boolean(options.includePeriphery))
        : filteredIndig;

    for (let i = 0; i < scopedMod.length; i++) {
      const m = scopedMod[i];
      if (!inBounds(m.lon, m.lat)) continue;
      if (strictMenaOnly && (isExcludedNonMenaCohort(m) || isEuropeanLandOutsideMena(m.lon, m.lat))) {
        continue;
      }
      const resolved = resolveModernMtShares(m);
      if (!resolved) continue;
      const slices = sharesToSortedSlices(resolved.shares, granularity);
      if (slices.length === 0) continue;
      pts.push({
        id: m.id,
        display: m.display,
        country: m.country,
        lat: m.lat,
        lon: m.lon,
        n: m.n ?? 40,
        groupLabel: m.macroGroup,
        dateRange: isAlternativeModernComposite(m)
          ? m.alternativeEra === 'modern_2026'
            ? '2026 CE'
            : '~1900 CE'
          : 'Modern',
        citationId: resolved.citationId,
        slices,
        dominantClade: slices[0].key,
        dominantShare: slices[0].share,
      });
    }
    return pts;
  }

  // Ancient epoch: merge compiled real AADR v66.p1 PASS sites plus any caller-supplied mtDNA-enriched cohorts
  const allowedScopes =
    options.worldScope && options.worldScope !== 'global'
      ? new Set<WorldScopeId>([
          options.worldScope,
          ...(options.includePeriphery ? getPeripheryScopes(options.worldScope) : []),
        ])
      : null;

  const aadrSites: readonly AncientMtDnaSiteRecord[] = getAadrAncientMtDnaSites();
  for (let i = 0; i < aadrSites.length; i++) {
    const s = aadrSites[i];
    if (s.epoch !== epoch) continue;
    if (allowedScopes && !allowedScopes.has(s.worldScope)) continue;
    if (!inBounds(s.lon, s.lat)) continue;
    if (strictMenaOnly && isEuropeanLandOutsideMena(s.lon, s.lat)) continue;
    const slices = sharesToSortedSlices(s.mtSubcladeShares, granularity);
    if (slices.length === 0) continue;
    pts.push({
      id: s.id,
      display: s.display,
      country: s.country,
      lat: s.lat,
      lon: s.lon,
      n: s.n,
      groupLabel: s.country,
      dateRange: s.dateRange,
      citationId: s.citationId,
      slices,
      dominantClade: slices[0].key,
      dominantShare: slices[0].share,
    });
  }

  const extraAnc = [...(options.cohorts ?? []), ...(options.extraAncient ?? [])];
  for (let i = 0; i < extraAnc.length; i++) {
    const c = extraAnc[i];
    if (c.epoch !== epoch || !c.mtSubcladeShares) continue;
    if (allowedScopes && c.worldScope && !allowedScopes.has(c.worldScope)) continue;
    if (!inBounds(c.lon, c.lat)) continue;
    if (strictMenaOnly && (isExcludedNonMenaCohort(c) || isEuropeanLandOutsideMena(c.lon, c.lat))) {
      continue;
    }
    const slices = sharesToSortedSlices(c.mtSubcladeShares, granularity);
    if (slices.length === 0) continue;
    pts.push({
      id: c.id,
      display: c.display,
      country: c.region,
      lat: c.lat,
      lon: c.lon,
      n: c.n,
      groupLabel: c.parentGroup,
      dateRange: c.dateRange,
      citationId: c.citationId,
      slices,
      dominantClade: slices[0].key,
      dominantShare: slices[0].share,
    });
  }

  return pts;
}

/**
 * Mode 1 & Mode 2 Spatial Frequency Heatmap: Compute single- or multi-clade union maternal mtDNA
 * Ordinary Kriging heatmap (0% to 100%) mirroring `computeMultiHaplogroupKriging`.
 */
export function computeMultiMtDnaKriging(
  cladeIds: readonly string[],
  epoch: MapEpoch,
  granularity: HaplogroupGranularity = 'macro',
  region: MapRegionId = 'europe',
  options: MtDnaMapOptions = {},
): HaplogroupKrigingResult {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const activeClades = resolveMtDnaCladeIdsForGranularity(cladeIds, granularity);
  const cladeSet = new Set<string>(activeClades);
  const label = activeClades.join(' + ');

  const baseSettlement = resolveSettlementEpoch(epoch, options.populations ?? MODERN_POPULATIONS);
  const settlementEpoch =
    baseSettlement === 'modern' && options.extraModern && options.extraModern.length > 0
      ? resolveSettlementEpoch(epoch, options.extraModern)
      : baseSettlement;
  const gridSize = resolveValidatedGridSize(
    options.gridSize,
    safeRegion === 'world' ? { cols: 320, rows: 160 } : { cols: 64, rows: 44 },
  );

  if (activeClades.length === 0) {
    const bounds = MAP_REGION_BOUNDS[safeRegion];
    const landMask = getCachedLandMaskForEpoch(
      safeRegion,
      gridSize.cols,
      gridSize.rows,
      bounds,
      settlementEpoch,
    ).slice();
    const values = new Float32Array(gridSize.cols * gridSize.rows);
    for (let i = 0; i < values.length; i++) {
      values[i] = landMask[i] ? 0 : Number.NaN;
    }
    return {
      cladeId: '',
      cladeIds: [],
      epoch,
      granularity,
      region: safeRegion,
      bounds,
      cols: gridSize.cols,
      rows: gridSize.rows,
      values,
      landMask,
      minFreq: 0,
      maxFreq: 0,
      points: [],
      contours: [],
      contourStep: 0.1,
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }

  const pts = computeMtDnaMapPoints(epoch, granularity, safeRegion, options);

  const scalarAnchors = pts.map(p => {
    let freq = 0;
    for (let j = 0; j < p.slices.length; j++) {
      if (cladeSet.has(p.slices[j].key)) freq += p.slices[j].share;
    }
    return {
      ...p,
      value: Math.max(0, Math.min(1, freq)),
    };
  });

  const screened =
    epoch === 'modern' ? filterModernSurfaceAnchors(scalarAnchors) : scalarAnchors;
  const collapsed = collapseCoLocatedAnchors(
    screened,
    a => a.value,
    'max',
    safeRegion === 'world' ? 0.9 : 0.45,
  );

  const solved = solveScalarKrigingGrid(
    collapsed.surfaceAnchors.map(a => ({
      lon: a.lon,
      lat: a.lat,
      value:
        typeof a.surfaceValue === 'number' && Number.isFinite(a.surfaceValue)
          ? a.surfaceValue
          : a.value,
      weight:
        typeof a.surfaceWeight === 'number' && Number.isFinite(a.surfaceWeight)
          ? a.surfaceWeight
          : Math.sqrt(Math.max(1, a.n ?? 1)),
    })),
    safeRegion,
    {
      maxScale: 1,
      clampMax: 1,
      gridSize,
      contourStepOverride: 0.1,
      worldScope: options.worldScope,
      epoch: settlementEpoch,
      atlanticBarrier: true,
    },
  );

  let minLand = Infinity;
  let maxLand = -Infinity;
  for (let i = 0; i < solved.values.length; i++) {
    if (solved.landMask[i]) {
      const val = Number.isFinite(solved.values[i]) ? Math.max(0, Math.min(1, solved.values[i])) : 0;
      solved.values[i] = val;
      if (val < minLand) minLand = val;
      if (val > maxLand) maxLand = val;
    } else {
      solved.values[i] = Number.NaN;
    }
  }

  return {
    cladeId: label,
    cladeIds: activeClades,
    epoch,
    granularity,
    region: safeRegion,
    bounds: solved.bounds,
    cols: solved.cols,
    rows: solved.rows,
    values: solved.values,
    landMask: solved.landMask,
    minFreq: Number.isFinite(minLand) ? minLand : 0,
    maxFreq: Number.isFinite(maxLand) ? maxLand : 0,
    points: collapsed.annotatedAnchors,
    contours: solved.contours,
    contourStep: solved.contourStep,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

/** Convenience single-clade maternal mtDNA Kriging heatmap mirroring `computeHaplogroupKriging`. */
export function computeMtDnaKriging(
  cladeId: string,
  epoch: MapEpoch,
  granularity: HaplogroupGranularity = 'macro',
  region: MapRegionId = 'europe',
  options: MtDnaMapOptions = {},
): HaplogroupKrigingResult {
  return computeMultiMtDnaKriging([cladeId], epoch, granularity, region, options);
}

export interface MtDnaDiversityIndex {
  /** Fixed-alphabet normalized Shannon diversity H in [0, 1] (`-sum(p_i ln p_i) / ln(K_tier)`). */
  readonly shannonH: number;
  /** Pielou evenness J in [0, 1] (`-sum(p_i ln p_i) / ln(k_observed)`). */
  readonly pielouEvenness: number;
  /** Nei / Simpson maternal gene diversity H in [0, 1] (`1 - sum(p_i^2)`). */
  readonly neiH: number;
  /** Inverse Simpson effective haplogroup count (`1 / sum(p_i^2)`). */
  readonly effectiveClades: number;
  /** Number of non-zero maternal clades observed at the site. */
  readonly cladeCount: number;
}

/**
 * Compute bounded maternal haplogroup diversity indices (`0 <= shannonH <= 1` and `0 <= neiH <= 1`),
 * normalizing Shannon entropy against a fixed tier alphabet size (`maxClades`, default 30 macro-clades)
 * so small-n 2-clade sites never outrank cosmopolitan multi-clade populations, with scale-invariant
 * weight normalization preventing extreme-float (`1e308`) overflow.
 */
export function computeMtDnaDiversityIndex(
  shares: Readonly<Record<string, number>> | readonly MapPieSlice[],
  maxClades: number = MTDNA_MACRO_KEY.length,
): MtDnaDiversityIndex {
  const weights: number[] = [];
  let maxWeight = 0;
  if (Array.isArray(shares)) {
    for (let i = 0; i < shares.length; i++) {
      const v = shares[i].share;
      if (Number.isFinite(v) && v > 0) {
        weights.push(v);
        if (v > maxWeight) maxWeight = v;
      }
    }
  } else {
    for (const v of Object.values(shares)) {
      if (Number.isFinite(v) && v > 0) {
        weights.push(v);
        if (v > maxWeight) maxWeight = v;
      }
    }
  }

  const k = weights.length;
  if (k === 0 || maxWeight <= 0) {
    return { shannonH: 0, pielouEvenness: 0, neiH: 0, effectiveClades: 0, cladeCount: 0 };
  }
  if (k === 1) {
    return { shannonH: 0, pielouEvenness: 0, neiH: 0, effectiveClades: 1, cladeCount: 1 };
  }

  let scaledSum = 0;
  for (let i = 0; i < k; i++) {
    scaledSum += weights[i] / maxWeight;
  }
  if (!Number.isFinite(scaledSum) || scaledSum <= 0) {
    return { shannonH: 0, pielouEvenness: 0, neiH: 0, effectiveClades: 0, cladeCount: k };
  }

  let shannon = 0;
  let sumSq = 0;
  for (let i = 0; i < k; i++) {
    const p = (weights[i] / maxWeight) / scaledSum;
    if (p > 0) {
      shannon -= p * Math.log(p);
      sumSq += p * p;
    }
  }
  const fixedAlphabet = Math.max(
    k,
    Number.isFinite(maxClades) && maxClades >= 2 ? Math.floor(maxClades) : MTDNA_MACRO_KEY.length,
  );
  const shannonH = Math.max(0, Math.min(1, shannon / Math.log(fixedAlphabet)));
  const pielouEvenness = Math.max(0, Math.min(1, shannon / Math.log(k)));
  const neiH = Math.max(0, Math.min(1, 1 - sumSq));
  const effectiveClades = sumSq > 0 ? Math.round((1 / sumSq) * 100) / 100 : 1;

  return {
    shannonH: Math.round(shannonH * 10_000) / 10_000,
    pielouEvenness: Math.round(pielouEvenness * 10_000) / 10_000,
    neiH: Math.round(neiH * 10_000) / 10_000,
    effectiveClades,
    cladeCount: k,
  };
}

export interface MtDnaDiversitySitePoint {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lon: number;
  readonly lat: number;
  readonly n: number;
  readonly shannonH: number;
  readonly neiH: number;
  readonly effectiveClades: number;
  readonly cladeCount: number;
  readonly citationId?: string;
}

export interface MtDnaDiversityMapResult {
  readonly epoch: MapEpoch;
  readonly granularity: HaplogroupGranularity;
  readonly metric: 'nei' | 'shannon';
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  /** Interpolated diversity H strictly bounded in [0, 1] on land and NaN on sea. */
  readonly values: Float32Array;
  readonly landMask: Uint8Array;
  readonly minValue: number;
  readonly maxValue: number;
  readonly meanDiversityH: number;
  readonly contours: readonly ContourSegment[];
  readonly points: readonly MtDnaDiversitySitePoint[];
  readonly caveat: string;
  readonly elapsedMs: number;
}

/**
 * Mode 3 (Diversity H): Compute spatial maternal haplogroup diversity (`0 <= H <= 1`) across
 * any epoch and region using Nei/Simpson (`nei`, default) or normalized Shannon (`shannon`) diversity.
 */
export function computeMtDnaDiversityMap(
  epoch: MapEpoch,
  region: MapRegionId = 'europe',
  options: MtDnaMapOptions & {
    readonly granularity?: HaplogroupGranularity;
    readonly metric?: 'nei' | 'shannon';
  } = {},
): MtDnaDiversityMapResult {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const granularity: HaplogroupGranularity = options.granularity ?? 'macro';
  const metric: 'nei' | 'shannon' = options.metric ?? 'nei';
  const pts = computeMtDnaMapPoints(epoch, granularity, safeRegion, options);

  const tierAlphabet =
    granularity === 'macro'
      ? MTDNA_MACRO_KEY.length
      : granularity === 'ancestral'
        ? MTDNA_ANCESTRAL_KEY.length
        : MTDNA_SUBCLADE_KEY.length;
  const divPoints: MtDnaDiversitySitePoint[] = pts.map(p => {
    const idx = computeMtDnaDiversityIndex(p.slices, tierAlphabet);
    return {
      id: p.id,
      display: p.display,
      country: p.country,
      lon: p.lon,
      lat: p.lat,
      n: p.n ?? 1,
      shannonH: idx.shannonH,
      neiH: idx.neiH,
      effectiveClades: idx.effectiveClades,
      cladeCount: idx.cladeCount,
      citationId: p.citationId,
    };
  });

  // Prefer well-sampled sites (n >= 5) when abundant so small-n burials do not bias Kriging diversity,
  // falling back to n >= 2 before including singletons.
  const strongSites = divPoints.filter(p => p.n >= 5);
  const multiIndiv = divPoints.filter(p => p.n >= 2);
  const krigingPool =
    strongSites.length >= 6 ? strongSites : multiIndiv.length >= 4 ? multiIndiv : divPoints;

  const collapsed = collapseCoLocatedAnchors(
    krigingPool.map(p => ({
      ...p,
      value: metric === 'shannon' ? p.shannonH : p.neiH,
    })),
    a => a.value,
    'mean',
    safeRegion === 'world' ? 1.0 : 0.5,
  );

  const gridSize = resolveValidatedGridSize(
    options.gridSize,
    safeRegion === 'world' ? { cols: 320, rows: 160 } : { cols: 64, rows: 44 },
  );
  const baseSettlement = resolveSettlementEpoch(epoch, options.populations ?? MODERN_POPULATIONS);
  const settlementEpoch =
    baseSettlement === 'modern' && options.extraModern && options.extraModern.length > 0
      ? resolveSettlementEpoch(epoch, options.extraModern)
      : baseSettlement;

  const solved = solveScalarKrigingGrid(
    collapsed.surfaceAnchors.map(a => ({
      lon: a.lon,
      lat: a.lat,
      value:
        typeof a.surfaceValue === 'number' && Number.isFinite(a.surfaceValue)
          ? a.surfaceValue
          : a.value,
      weight:
        typeof a.surfaceWeight === 'number' && Number.isFinite(a.surfaceWeight)
          ? a.surfaceWeight
          : Math.sqrt(Math.max(1, a.n ?? 1)),
    })),
    safeRegion,
    {
      maxScale: 1,
      clampMax: 1,
      gridSize,
      contourStepOverride: 0.15,
      worldScope: options.worldScope,
      epoch: settlementEpoch,
      atlanticBarrier: true,
    },
  );

  let sumLand = 0;
  let countLand = 0;
  let minLand = Infinity;
  let maxLand = -Infinity;
  for (let i = 0; i < solved.values.length; i++) {
    if (solved.landMask[i]) {
      const clamped = Number.isFinite(solved.values[i])
        ? Math.max(0, Math.min(1, solved.values[i]))
        : 0;
      solved.values[i] = clamped;
      sumLand += clamped;
      countLand++;
      if (clamped < minLand) minLand = clamped;
      if (clamped > maxLand) maxLand = clamped;
    } else {
      solved.values[i] = Number.NaN;
    }
  }

  return {
    epoch,
    granularity,
    metric,
    region: safeRegion,
    bounds: solved.bounds,
    cols: solved.cols,
    rows: solved.rows,
    values: solved.values,
    landMask: solved.landMask,
    minValue: countLand > 0 ? minLand : 0,
    maxValue: countLand > 0 ? maxLand : 0,
    meanDiversityH: countLand > 0 ? Math.round((sumLand / countLand) * 10_000) / 10_000 : 0,
    contours: solved.contours,
    points: divPoints,
    caveat: MTDNA_INTERPRETIVE_CAVEAT,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

export interface SexBiasedContrastResult {
  readonly fromEpoch: MapEpoch;
  readonly toEpoch: MapEpoch;
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly yCladeLabel: string;
  readonly mtCladeLabel: string;
  /** Positive values indicate stronger paternal Y-DNA turnover; negative values indicate stronger maternal mtDNA shift. */
  readonly sexBiasDelta: Float32Array;
  readonly landMask: Uint8Array;
  readonly meanSexBiasDelta: number;
  readonly maxMaleBias: number;
  readonly maxFemaleBias: number;
  readonly caveat: string;
  readonly elapsedMs: number;
}

/**
 * Compute spatial Sex-Biased Y-DNA vs mtDNA Turnover Contrast (`deltaZ_Y - deltaZ_mt`)
 * across Natural Earth 1:50m land cells between two chronological epochs.
 */
export function computeSexBiasedContrastMap(
  fromEpoch: MapEpoch,
  toEpoch: MapEpoch,
  target: {
    readonly yCladeIds: readonly string[];
    readonly mtCladeIds: readonly string[];
    readonly granularity?: HaplogroupGranularity;
  },
  region: MapRegionId = 'europe',
  options: MtDnaMapOptions = {},
): SexBiasedContrastResult {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const granularity: HaplogroupGranularity = target.granularity ?? 'macro';
  const gridSize = resolveValidatedGridSize(
    options.gridSize,
    safeRegion === 'world' ? { cols: 320, rows: 160 } : { cols: 56, rows: 38 },
  );

  const resolvedY = resolveHaplogroupCladeIds(target.yCladeIds, granularity);
  const resolvedMt = resolveMtDnaCladeIdsForGranularity(target.mtCladeIds, granularity);
  if (resolvedY.length === 0 || resolvedMt.length === 0) {
    const emptyTotal = gridSize.cols * gridSize.rows;
    const emptyDelta = new Float32Array(emptyTotal);
    emptyDelta.fill(Number.NaN);
    return {
      fromEpoch,
      toEpoch,
      region: safeRegion,
      bounds: MAP_REGION_BOUNDS[safeRegion],
      cols: gridSize.cols,
      rows: gridSize.rows,
      yCladeLabel: resolvedY.join(' + '),
      mtCladeLabel: resolvedMt.join(' + '),
      sexBiasDelta: emptyDelta,
      landMask: new Uint8Array(emptyTotal),
      meanSexBiasDelta: 0,
      maxMaleBias: 0,
      maxFemaleBias: 0,
      caveat: MTDNA_INTERPRETIVE_CAVEAT,
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }

  const yOpts = {
    gridSize,
    worldScope: options.worldScope,
    includePeriphery: options.includePeriphery,
    cohorts: options.cohorts,
    populations: options.populations,
    extraAncient: options.extraAncient,
    extraModern: options.extraModern,
  };
  const yFromRes = computeMultiHaplogroupKriging(
    resolvedY,
    fromEpoch,
    granularity,
    safeRegion,
    yOpts,
  );
  const yToRes = computeMultiHaplogroupKriging(
    resolvedY,
    toEpoch,
    granularity,
    safeRegion,
    yOpts,
  );
  const mtFrom = computeMultiMtDnaKriging(resolvedMt, fromEpoch, granularity, safeRegion, {
    ...options,
    gridSize,
  });
  const mtTo = computeMultiMtDnaKriging(resolvedMt, toEpoch, granularity, safeRegion, {
    ...options,
    gridSize,
  });

  const total = mtTo.cols * mtTo.rows;
  const sexBiasDelta = new Float32Array(total);
  const outLandMask = new Uint8Array(total);
  if (
    yFromRes.points.length === 0 ||
    yToRes.points.length === 0 ||
    mtFrom.points.length === 0 ||
    mtTo.points.length === 0
  ) {
    sexBiasDelta.fill(Number.NaN);
    return {
      fromEpoch,
      toEpoch,
      region: safeRegion,
      bounds: mtTo.bounds,
      cols: mtTo.cols,
      rows: mtTo.rows,
      yCladeLabel: resolvedY.join(' + '),
      mtCladeLabel: resolvedMt.join(' + '),
      sexBiasDelta,
      landMask: outLandMask,
      meanSexBiasDelta: 0,
      maxMaleBias: 0,
      maxFemaleBias: 0,
      caveat: MTDNA_INTERPRETIVE_CAVEAT,
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }
  const yFrom = yFromRes.values;
  const yTo = yToRes.values;
  let sum = 0;
  let cnt = 0;
  let maxMaleBias = -Infinity;
  let maxFemaleBias = Infinity;

  for (let i = 0; i < total; i++) {
    if (
      !mtTo.landMask[i] ||
      !Number.isFinite(yTo[i]) ||
      !Number.isFinite(yFrom[i]) ||
      !Number.isFinite(mtTo.values[i]) ||
      !Number.isFinite(mtFrom.values[i])
    ) {
      sexBiasDelta[i] = Number.NaN;
      continue;
    }
    const dY = yTo[i] - yFrom[i];
    const dMt = mtTo.values[i] - mtFrom.values[i];
    const contrast = Math.max(-2, Math.min(2, dY - dMt));
    outLandMask[i] = 1;
    sexBiasDelta[i] = contrast;
    sum += contrast;
    cnt++;
    if (contrast > maxMaleBias) maxMaleBias = contrast;
    if (contrast < maxFemaleBias) maxFemaleBias = contrast;
  }

  return {
    fromEpoch,
    toEpoch,
    region: safeRegion,
    bounds: mtTo.bounds,
    cols: mtTo.cols,
    rows: mtTo.rows,
    yCladeLabel: resolvedY.join(' + '),
    mtCladeLabel: resolvedMt.join(' + '),
    sexBiasDelta,
    landMask: outLandMask,
    meanSexBiasDelta: cnt > 0 ? Math.round((sum / cnt) * 10_000) / 10_000 : 0,
    maxMaleBias: cnt > 0 ? Math.round(maxMaleBias * 10_000) / 10_000 : 0,
    maxFemaleBias: cnt > 0 ? Math.round(maxFemaleBias * 10_000) / 10_000 : 0,
    caveat: MTDNA_INTERPRETIVE_CAVEAT,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

export {
  getAadrAncientMtDnaSites,
  getCoreModernMtDnaProfile,
  getCoreModernMtSubcladeShares,
  isMtDnaBaselinesLoaded,
  loadMtDnaBaselines,
  MTDNA_CORPUS_COUNTS,
  registerMtDnaBaselines,
  type AncientMtDnaSiteRecord,
  type ModernMtDnaProfileEntry,
  type MtDnaBaselinesProvider,
};
