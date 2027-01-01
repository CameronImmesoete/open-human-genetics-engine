#!/usr/bin/env node
/**
 * Deterministic M89 site-stratum pool compiler CLI (`--dry-run` or `--projections ... --write-shards`).
 *
 * - `--dry-run`: decodes live `shards/m89/` `.ohge v2` shards, compiles clean Tier-1 `n >= 3`
 *   site-stratum anchors via `dist/siteStratumPool.js`, and prints per-(epoch x worldScope)
 *   diagnostics without mutating committed shards.
 * - `--projections <jsonl> --basis-meta <json> --write-shards`: upgrades archive-matched ancient
 *   burials and modern reference groups to native Sovereign Apache-2.0 `OpenPCA-25` (`basisCode = 3`,
 *   `open_pane_25d`), compiles clean `n >= 3` named-burial-backed site-stratum anchors
 *   (`excludeFromKde = false`, Empirical Bayes `effectiveN / (effectiveN + 5.0)`), and emits
 *   rebuilt `shards/m89/` `.ohge v2` shards + `src/m89Manifest.ts` (`<= 2,600,000 B`).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { AADR_DESCRIPTOR_DOI, canonicalId, namesBurial, peopleNamedTwice, readLedger, reconcileWithLedger } from './m89-archive-reconcile.mjs';
import { epochOf, isInventedDate, isMisdated } from './m89-dates.mjs';
import {
  baseGroupWithoutSample,
  collapseDupTail,
  extractSampleIdTokens,
  extractTrailingSampleToken,
  hasSampleSuffix,
  isPlaceholderSite,
  isPrefixSupersededN1,
  isSameOrPlaceholderSite,
  normBasePrefix,
  normSiteBase,
  stripC14BinAndSubTags,
  stripLibAndProcSuffixes,
} from './m89-dedup-helpers.mjs';
import { placeFromLabel, placeProblems, readBorders, readLabelPlaces, readLocalities, siteNameFromLabel } from './m89-place-check.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const EPOCH_ORDER = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern'];
const ANCIENT_EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];
const REGIONAL_SCOPES = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
const VALID_AADR_ASSESS = new Set(['', '..', 'n/a', 'pass', 'provisional_pass', 'merge_pass']);
const ARCHIVE_PRIORITY = new Map([
  ['minotaur-archive', 3],
  ['community-archive', 2],
  ['poseidon-2026-pr', 2],
  ['ena-bam-v411', 2],
  ['edmond-v411-cc0', 2],
  ['edmond-v411-ccby', 2],
  ['ena-bam-v410', 2],
  ['zenodo-v490', 2],
  ['ena-bam-v490', 2],
  ['ena-bam-v481', 2],
  ['ena-bam-v480', 2],
  ['figshare-v470-ccby', 2],
  ['zenodo-v470-ccby', 2],
  ['zenodo-v450-ccby', 2],
  ['zenodo-v440-ccby', 2],
  ['github-v440-ccby', 2],
  ['github-v440-mit', 2],
  ['dryad-v440-cc0', 2],
  ['zenodo-v440-cc0', 2],
  ['aadr-archive', 1],
  ['aadr-ho-modern', 1],
  ['metu-zenodo-2026', 1],
]);
const V440_EXTERNAL_ARCHIVES = new Set([
  'ena-bam-v411',
  'edmond-v411-cc0',
  'edmond-v411-ccby',
  'ena-bam-v410',
  'zenodo-v490',
  'ena-bam-v490',
  'ena-bam-v481',
  'ena-bam-v480',
  'figshare-v470-ccby',
  'zenodo-v470-ccby',
  'zenodo-v450-ccby',
  'zenodo-v440-ccby',
  'github-v440-ccby',
  'github-v440-mit',
  'dryad-v440-cc0',
  'zenodo-v440-cc0',
]);
const PACKAGE_VERIFIED_DOI = new Map([
  ['StMarysCity2026_CurrBiol', '10.1016/j.cub.2026.04.046'],
  ['BulgariaGothic2026_FrontGen', '10.3389/fgene.2026.1864752'],
  ['edmond_siberia_gbe_2024', '10.1093/gbe/evae063'],
  ['edmond_nepal_ammd_2022', '10.1038/s41467-022-28827-2'],
  ['edmond_jomon_hpgg_2023', '10.47248/hpgg2303040008'],
  ['edmond_central_mongolia_2025', '10.1038/s41467-025-63789-1'],
  ['2021_Delser_ShotgunGenomes', '10.1038/s41597-021-00980-1'],
  ['LowerAustriaEBA2025_NatComm', '10.1038/s41467-025-67906-y'],
  ['Ladakh2026_India_SciAdv', '10.1126/sciadv.aeb3636'],
  ['SouthKorea2026_ImdangJoyeong_SciAdv', '10.1126/sciadv.ady8614'],
  ['MedievalIbiza2026_NatComm', '10.1038/s41467-026-70615-9'],
  ['PiastPoland2026_NatComm', '10.1038/s41467-026-71457-1'],
  ['GoldenHorde2026_PNAS', '10.1073/pnas.2531003123'],
  ['LowerAustria2025_NatComm', '10.1038/s41467-025-67906-y'],
  ['MedievalBelgium2025_GenomeBio', '10.1186/s13059-025-03580-z'],
  ['Palau2026_Cell', '10.1016/j.cell.2026.02.011'],
  ['2026_OSullivan_EarlyMedievalSWFinland', '10.1186/s13059-026-04277-7'],
  ['2026_BakrAwa_Iraq', '10.1186/s13059-026-04145-4'],
  ['2025_Guizhou_HmongMien', '10.1186/s12915-025-02287-8'],
  ['2026_Golubinski_Maslomecz', '10.1186/s13059-026-03969-4'],
  ['Salem2025_Takarkori_ENA', '10.1038/s41586-025-08793-7'],
  ['Brielle2023_SwahiliCoast_ENA', '10.1038/s41586-023-05754-w'],
  ['Iran2025_SciRep_ENA', '10.1038/s41598-025-99743-w'],
  ['BakrAwa2026_Iraq_ENA', '10.1186/s13059-026-04145-4'],
  ['SWBritain2026_SciRep_ENA', '10.1038/s41598-026-66094-z'],
  ['BulgariaGothic2026_ENA', '10.3389/fgene.2026.1864752'],
  ['Barquera2024_ChichenItza_ENA', '10.1038/s41586-024-07509-7'],
  ['Wang2021_EastAsia_ENA', '10.1038/s41586-021-03336-2'],
  ['LeprosyMedieval2025_ENA', '10.1186/s13059-025-03925-8'],
  ['EqualInDeath2026_ENA', '10.1126/sciadv.aeb8588'],
  ['Stolarek2023_Poland_ENA', '10.1186/s13059-023-03013-9'],
  ['Patterson2022_BritainBA_ENA', '10.1038/s41586-021-04287-4'],
  ['portugal_roca_rada_2025', '10.1186/s13059-025-03707-2'],
  ['cerny_france_2026', '10.1002/ajpa.70351'],
  ['coorg_india_2025', '10.1038/s42003-025-08073-0'],
  ['armenians_ajhg_2025', '10.1016/j.ajhg.2024.10.022'],
  ['2026_Aydogan_ChalcolithicAnatolia', '10.1016/j.cell.2026.10.041'],
  ['2026_Blocher_RomanFrontier', '10.1038/s41586-026-10437-3'],
  ['2026_Feldman_Oceania', '10.1016/j.cell.2026.07.044'],
  ['2026_Ghalichi_IAEliteNomads', '10.1126/sciadv.aef0108'],
  ['2026_Moroni_Amiternum', '10.1016/j.isci.2026.117783'],
  ['2026_Orfanou_LBACentralEurope', '10.1038/s41467-026-69895-y'],
  ['2026_Sirak_Colombia', '10.1016/j.cell.2026.10.010'],
  ['2025_Amjadi_NorthernIran', '10.1038/s41598-025-99743-w'],
  ['2025_GnecchiRuscone_CarpathianBasinHunPeriod', '10.1073/pnas.2418485122'],
  ['2025_Gretzinger_SlavicPeriod', '10.1038/s41586-025-09437-6'],
  ['2025_Lazaridis_IndoEuropeans', '10.1038/s41586-024-08531-5'],
  ['2025_Naegele_PapuaNewGuinea', '10.1038/s41559-025-02710-x'],
  ['2025_Nordfors_MedievalFinland', '10.1016/j.isci.2025.113086'],
  ['2025_Saag_NorthPontic', '10.1126/sciadv.adr0695'],
  ['2025_Schuetz_Sarmatians', '10.1016/j.cell.2025.05.009'],
  ['2025_SkourtaniotiJia_SCaucasus', '10.1016/j.cell.2025.07.013'],
  ['2025_Yuncu_Catalhoyuk', '10.1126/science.adr2915'],
  ['2025_Zeng_UralicYeniseian', '10.1038/s41586-025-09189-3'],
  ['2025_daSilva_NeolithicHLA', '10.1186/s13059-025-03509-6'],
  ['2024_Allentoft_PostGlacial_WestEurasia', '10.1038/s41586-023-06865-0'],
  ['2024_Antonio_HighMobility', '10.7554/elife.79714'],
  ['2024_Barquera_ChichenItza', '10.1038/s41586-024-07509-7'],
  ['2024_Ghalichi_Caucasus', '10.1038/s41586-024-08113-5'],
  ['2024_GnecchiRuscone_CarpathianBasinAvarPedigrees', '10.1038/s41586-024-07312-4'],
  ['2024_Gretzinger_EarlyCelts', '10.1038/s41562-024-01888-7'],
  ['2024_Ravasini_Picene', '10.1186/s13059-024-03430-4'],
  ['2024_Sasso_PNAS', '10.1073/pnas.2406734121'],
  ['2024_Simoes_AtlanticFrance', '10.1073/pnas.2310545121'],
  ['2024_Wang_ViennaBasinAvarPeriod', '10.1038/s41586-024-08418-5'],
  ['2023_Ferraz_NatureEcologyEvolution', '10.1038/s41559-023-02114-9'],
  ['2023_Nakatsuka_CaliMexico', '10.1038/s41586-023-06771-5'],
  ['2023_OlaldeCarrion_Roman', '10.1016/j.cell.2023.10.018'],
  ['2023_Peltola_VolgaOka', '10.1016/j.cub.2022.11.036'],
  ['2023_Rivollat_ExtensivePedigrees', '10.1038/s41586-023-06350-8'],
  ['2023_Salazar_MachuPicchu', '10.1126/sciadv.adg3377'],
  ['2023_Skourtanioti_Aegean', '10.1038/s41559-022-01952-3'],
  ['2023_VillaIslas_Science', '10.1126/science.add6142'],
  ['2023_VillaIslas_preHispanicMexico', '10.1126/science.add6142'],
  ['2022_Altinisik_UpperMesopotamia', '10.1126/sciadv.abo3609'],
  ['2022_Gretzinger_AngloSaxons', '10.1038/s41586-022-05247-2'],
  ['2022_Kennett_Belize', '10.1038/s41467-022-29158-y'],
  ['2022_Kumar_Xinjiang', '10.1126/science.abk1534'],
  ['2022_Liu_Micronesia', '10.1126/science.abm6536'],
  ['2021_GnecchiRuscone_KazakhSteppe', '10.1126/sciadv.abe4414'],
  ['2021_Papac_CentralEurope', '10.1126/sciadv.abi6941'],
  ['2021_PattersonNature', '10.1038/s41586-021-04287-4'],
  ['2021_Posth_Etruscans', '10.1126/sciadv.abi7673'],
  ['2021_Saag_EastEuropean', '10.1126/sciadv.abd6535'],
  ['2021_SaupeCurrBiol', '10.1016/j.cub.2021.04.022'],
  ['2021_Wang_EastAsia', '10.1038/s41586-021-03336-2'],
  ['2021_Yaka_Anatolia', '10.1016/j.cub.2021.03.050'],
  ['2020_AgranatTamir_LevantBA', '10.1016/j.cell.2020.04.024'],
  ['2020_Cassidy_IrishDynastic', '10.1038/s41586-020-2378-6'],
  ['2020_Fernandes_westernMediterranean', '10.1038/s41559-020-1102-0'],
  ['2020_Marcus_Sardinia', '10.1038/s41467-020-14523-6'],
  ['2020_Nagele_Caribbean', '10.1126/science.aba8697'],
  ['2020_Ning_China', '10.1038/s41467-020-16557-2'],
  ['2019_Antonio_AncientRome', '10.1126/science.aay6826'],
  ['2019_Flegontov_PalaeoEskimo', '10.1038/s41586-019-1251-y'],
  ['2019_Malmstrom_Scandinavia', '10.1098/rspb.2019.1528'],
  ['2019_Mittnik_BAEurope', '10.1126/science.aax6219'],
  ['2019_Narasimhan_centralSouthAsia', '10.1126/science.aat7487'],
  ['2019_Olalde_Iberia', '10.1126/science.aav4040'],
  ['2019_Wang_Caucasus', '10.1038/s41467-018-08220-8'],
  ['2018_AmorimNatureCommunications', '10.1038/s41467-018-06024-4'],
  ['2018_LindoScienceAdvances', '10.1126/sciadv.aau4921'],
  ['2018_MathiesonNature', '10.1038/nature25778'],
  ['2018_OlaldeNature', '10.1038/nature25738'],
  ['2018_PosthNatureEcologyEvolution', '10.1038/s41559-018-0498-2'],
  ['2017_GonzalesFortesCurrentBiology', '10.1016/j.cub.2017.05.008'],
  ['2017_LipsonNature', '10.1038/nature24476'],
  ['2016_JeongPNAS', '10.1073/pnas.1520844113'],
  ['2015_MathiesonNature', '10.1038/nature16152'],
]);
const PREPRINT_TO_PUBLISHED_DOI = new Map([
  ['10.1101/2025.11.03.686206', '10.1038/s41598-026-62891-8'],
  ['10.1101/2025.02.28.640770', '10.1038/s41586-026-11198-9'],
]);
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.31234\/|10\.2139\/ssrn|10\.20944\/)/i;
const VALID_DOI_RE_M89 = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
export function normalizeAndCheckDoi(raw, embargoedDois) {
  let s = String(raw ?? '').trim();
  if (!s) return { doi: '', embargoed: false, preprint: false, blocked: false };
  try {
    s = decodeURIComponent(s);
  } catch {
    return { doi: '', embargoed: false, preprint: false, blocked: true };
  }
  if (s.includes('%')) {
    return { doi: '', embargoed: false, preprint: false, blocked: true };
  }
  let stripped = s.trim();
  for (let i = 0; i < 4; i++) {
    const next = stripped.replace(/^(?:doi:[ \t]*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '').trim();
    if (next === stripped) break;
    stripped = next;
  }
  stripped = stripped.toLowerCase();
  const baseNoFragQuery = stripped.split(/[?#]/)[0].replace(/[.,;:/]+$/, '');
  const mapped = PREPRINT_TO_PUBLISHED_DOI.get(baseNoFragQuery) ?? PREPRINT_TO_PUBLISHED_DOI.get(stripped) ?? baseNoFragQuery;
  if (!mapped) return { doi: '', embargoed: false, preprint: false, blocked: true };
  let isEmbargoed = false;
  if (embargoedDois instanceof Set) {
    for (const emb of embargoedDois) {
      if (
        mapped === emb ||
        baseNoFragQuery === emb ||
        stripped === emb ||
        baseNoFragQuery.startsWith(`${emb}/`) ||
        stripped.startsWith(`${emb}/`) ||
        stripped.startsWith(`${emb}?`) ||
        stripped.startsWith(`${emb}#`)
      ) {
        isEmbargoed = true;
        break;
      }
    }
  }
  const hasQueryOrFrag = /[?#]/.test(stripped);
  const invalidSyntax = hasQueryOrFrag || !VALID_DOI_RE_M89.test(mapped);
  const isPreprint = PREPRINT_DOI_RE.test(mapped);
  return {
    doi: mapped,
    embargoed: isEmbargoed,
    preprint: isPreprint,
    blocked: isEmbargoed || isPreprint || invalidSyntax,
  };
}
export function archiveSpdx(archive) {
  if (archive === 'github-v440-mit') return 'MIT';
  if (
    archive === 'edmond-v411-cc0' ||
    archive === 'dryad-v440-cc0' ||
    archive === 'zenodo-v440-cc0' ||
    archive === 'aadr-archive' ||
    archive === 'aadr-ho-modern'
  ) {
    return 'CC0-1.0';
  }
  return 'CC-BY-4.0';
}
export function strictestSpdx(...spdxList) {
  const valid = spdxList.filter(Boolean);
  if (valid.includes('CC-BY-4.0')) return 'CC-BY-4.0';
  if (valid.includes('MIT')) return 'MIT';
  return valid[0] ?? 'CC0-1.0';
}
export function isValidOpenPca25Coords(coords) {
  return Array.isArray(coords) && coords.length === 25 && coords.every(v => Number.isFinite(v) && Math.abs(v) <= 0.80);
}
export function expandMergedSampleIds(rawId) {
  const out = new Set();
  const s = String(rawId ?? '').trim();
  if (!s) return out;
  const base = canonicalId(s);
  if (base) out.add(base);
  const cleaned = s.replace(/\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA|CP|UDG|half)\b.*$/i, '');
  const m = cleaned.match(/^([A-Za-z]{2,4})(\d{3})[_-](\d{3})[._-]mer(?:ged)?$/i);
  if (m) {
    const [, pfx, a, b] = m;
    for (const v of [`${pfx}${a}`, `${pfx}${b}`, `${pfx}${a}_${b}_mer`, `${pfx}${a}_${b}_merged`, `${pfx}${a}${b}merged`]) {
      const c = canonicalId(v);
      if (c) out.add(c);
    }
  }
  return out;
}
const MAX_TOTAL_BYTES_V450 = 3_200_000;
const MAX_RMSE_V450 = 0.00015;
const GENUINE_OUTLIER_LABEL_RE =
  /(?:(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])|_outlier(?:$|[^A-Za-z])|Roopkund[_-]?[BC](?:$|[^A-Za-z]))/;
const ROOPKUND_SITE_RE = /(?:^|[^a-z])roopkund(?:$|[^a-z])/i;
const GENUINE_MIGRANT_LABEL_RE = /(?:migrant|traveler|traveller)(?:$|[^a-z])/i;
const DIASPORA_ENCLAVE_LABEL_RE =
  /(?:^|[^A-Za-z])(?:ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|jewish|romani|sinti|kalderash|parsi|christianorjewish|pogrom)(?:$|[^A-Za-z])/i;
const PORTUGUESE_TOPONYM_O_RE = /Montemor[_-]o[_-](?:Velho|Novo)/gi;
const stripPortugueseToponymO = s => String(s ?? '').replace(PORTUGUESE_TOPONYM_O_RE, 'Montemor_Velho');
const isGenuineOutlierLabel = (groupId, display, site = '', epoch = '', dateMeanCe = 0) => {
  const gClean = stripPortugueseToponymO(groupId);
  const dClean = stripPortugueseToponymO(display);
  return (
    GENUINE_OUTLIER_LABEL_RE.test(gClean) ||
    GENUINE_OUTLIER_LABEL_RE.test(dClean) ||
    GENUINE_MIGRANT_LABEL_RE.test(gClean) ||
    GENUINE_MIGRANT_LABEL_RE.test(dClean) ||
    ((epoch === 'early_modern' || dateMeanCe >= 1500) &&
      (ROOPKUND_SITE_RE.test(site) || ROOPKUND_SITE_RE.test(gClean) || ROOPKUND_SITE_RE.test(dClean)))
  );
};
const V460_POOL_OPTIONS = Object.freeze({
  enableThreeTier: true,
  maxSiteRadiusKm: 1.0,
  maxTemporalSpanYears: 200,
  subStratumSpanYears: 100,
  allowTier3SubStratumSplit: true,
  allowPooledLowCoverageTier1: true,
  mixedCemeteryCut25d: 0.075,
  tier2MinSnps: 30_000,
  tier3MinSnps: 30_000,
  tier2MaxPairwiseDistance25d: 0.065,
  maxNonPrehistoricC14SpanYears: 1000,
  tier23MaxNonPrehistoricC14SpanYears: 1000,
  allowLegacyTrackATier3: true,
  tier3MinGapKm: 0,
  tier3LocalCorroborationD25: 0.065,
  allowSparseCrossEpochReference: true,
  allowDistinctTemporalStrataAtSameSite: true,
  useP001MahalanobisForTier23: true,
  calibrateDeepDivergenceScopes: true,
  allowTier2CoverageInTier1Pools: true,
  allowTier2CoverageInTier2Pairs: true,
  allowTier2CoverageInTier3GapFill: true,
  localCorroborationMaxKm: 1200,
});
const V450_POOL_OPTIONS = V460_POOL_OPTIONS;
const V440_POOL_OPTIONS = V460_POOL_OPTIONS;

/** Crossref HTTP-200 live-verified peer-reviewed journal DOIs available for v4.5.0 external & archive harvests (emitted only when cited -> zero orphans). */
const EXTRA_VERIFIED_CITATIONS = Object.freeze([
  ['10.1093/gbe/evae063', 'Gill et al.', 2024, 'Reconstructing the Genetic Relationship between Ancient and Present-Day Siberian Populations', 'Genome Biology and Evolution'],
  ['10.47248/hpgg2303040008', 'Jeong et al.', 2023, 'An ancient genome perspective on the dynamic history of the prehistoric Jomon people in and around the Japanese archipelago', 'Human Population Genetics and Genomics'],
  ['10.1038/s41597-021-00980-1', 'Maisano Delser et al.', 2021, 'A curated dataset of modern and ancient high-coverage shotgun human genomes', 'Scientific Data'],
  ['10.1016/j.cub.2026.04.046', 'Harney et al.', 2026, "The genetic legacy of the 17th-century colonial capital of St. Mary's City", 'Current Biology'],
  ['10.1186/s12915-025-02287-8', 'Yang et al.', 2025, 'Refining the genetic structure and admixture history of Hmong-Mien populations', 'BMC Biology'],
  ['10.1126/sciadv.aeb3636', 'Patterson et al.', 2026, 'Ancient genomes from Ladakh reveal 2800-year-old admixture between Tibetans and South Asians', 'Science Advances'],
  ['10.1038/s41467-026-70615-9', 'Rodríguez-Varela et al.', 2026, 'Analysis of medieval burials from Ibiza reveals genetic and pathogenic diversity during the Islamic period', 'Nature Communications'],
  ['10.1038/s41467-026-71457-1', 'Zenczak et al.', 2026, 'Genetic genealogy of the Piast dynasty and related European royal families', 'Nature Communications'],
  ['10.1073/pnas.2531003123', 'Askapuli et al.', 2026, 'Genomes of the Golden Horde elites and their implications for the rulers of the Mongol Empire', 'Proceedings of the National Academy of Sciences'],
  ['10.1038/s41467-025-67906-y', 'Furtwängler et al.', 2025, 'Tracing social mechanisms and interregional connections in Early Bronze Age Societies in Lower Austria', 'Nature Communications'],
  ['10.1016/j.cell.2026.02.011', 'Liu et al.', 2026, 'Papuan admixture predated the settlement of Palau', 'Cell'],
  ['10.1186/s13059-025-03580-z', 'Beneker et al.', 2025, 'Urbanization and genetic homogenization in the medieval Low Countries revealed through a ten-century paleogenomic study of the city of Sint-Truiden', 'Genome Biology'],
  ['10.1186/s13059-026-03969-4', 'Golubiński et al.', 2026, 'Cosmopolitanism in the depths of Barbaricum evidenced by archaeogenomic data from the Late Iron Age Goth community of the Masłomęcz group', 'Genome Biology'],
  ['10.1038/s41586-025-09195-5', 'Morez Jacobs et al.', 2025, 'Whole-genome ancestry of an Old Kingdom Egyptian', 'Nature'],
  ['10.1038/s41559-024-02532-3', 'Gretzinger et al.', 2024, '9,000 years of genetic continuity in southernmost Africa demonstrated at Oakhurst rockshelter', 'Nature Ecology & Evolution'],
  ['10.1016/j.xgen.2024.100507', 'Martiniano et al.', 2024, 'Ancient genomes illuminate Eastern Arabian population history and adaptation against malaria', 'Cell Genomics'],
  ['10.1038/s41598-026-66094-z', 'Vuković et al.', 2026, 'Diachronic reuse of Neolithic burial monuments by Bronze Age newcomers in Southwestern Britain', 'Scientific Reports'],
  ['10.1038/s41586-025-08793-7', 'Salem et al.', 2025, 'Ancient DNA from the Green Sahara reveals ancestral North African lineage', 'Nature'],
  ['10.1186/s13059-025-03707-2', 'Roca-Rada et al.', 2025, 'The genetic history of Portugal over the past 5,000 years', 'Genome Biology'],
  ['10.1002/ajpa.70351', 'Sauvage et al.', 2026, 'Ancient DNA Reveals Limited Hunter-Gatherer Ancestry in the Cerny Culture (Middle Neolithic, France) Despite Hunting-Associated Practices', 'American Journal of Biological Anthropology'],
  ['10.1038/s42003-025-08073-0', 'Mukhopadhyay et al.', 2025, 'Unique demographic history and population substructure among the Coorgs of Southern India', 'Communications Biology'],
  ['10.1016/j.ajhg.2024.10.022', 'Hovhannisyan et al.', 2025, 'Demographic history and genetic variation of the Armenian population', 'The American Journal of Human Genetics'],
  ['10.1016/j.isci.2025.113086', 'Nordfors et al.', 2025, 'Archaeogenetics reveals fine-scale genetic continuity and patterns of kinship and health in medieval Finland', 'iScience'],
  ['10.1038/s41467-026-69895-y', 'Orfanou et al.', 2026, 'Reconstruction of the lifeways of Central European Late Bronze Age communities using ancient DNA, isotope and osteoarchaeological analyses', 'Nature Communications'],
  ['10.1038/s41586-025-09811-4', 'Jakobsson et al.', 2025, 'Homo sapiens-specific evolution unveiled by ancient southern African genomes', 'Nature'],
  ['10.1038/s41586-025-09064-1', 'McColl et al.', 2026, 'Tracing the spread of Germanic languages using ancient genomics', 'Nature'],
  ['10.1038/s41586-026-11198-9', 'McColl et al.', 2026, 'Tracing the spread of Celtic languages using ancient genomics', 'Nature'],
  ['10.1073/pnas.2418485122', 'Gnecchi-Ruscone et al.', 2025, 'Ancient genomes reveal trans-Eurasian connections between the European Huns and the Xiongnu Empire', 'Proceedings of the National Academy of Sciences'],
  ['10.1126/sciadv.adu9625', 'Bandyopadhyay et al.', 2025, 'Dynamic human admixture histories over the past ~1300 years at the northern Himalayan frontier', 'Science Advances'],
  ['10.1016/j.cell.2025.07.013', 'Skourtanioti et al.', 2025, 'The genetic history of the Southern Caucasus from the Bronze Age to the Early Middle Ages: 5,000 years of genetic continuity despite high mobility', 'Cell'],
  ['10.1016/j.cell.2025.05.009', 'Schütz et al.', 2025, 'Unveiling the origins and genetic makeup of the "forgotten people": A study of the Sarmatian-period population in the Carpathian Basin', 'Cell'],
  ['10.1016/j.cell.2026.10.010', 'Sirak et al.', 2026, 'Subsistence transition preceded population turnover in the eastern Colombian Andes', 'Cell'],
  ['10.1186/s13059-026-03968-5', 'Psonis et al.', 2026, 'Genetic affinities between the ancient Greek colony of Amvrakia and its metropolis', 'Genome Biology'],
  ['10.1186/s13059-026-04277-7', "O'Sullivan et al.", 2026, 'Population genomics, demography, and circum-Baltic connectivity of Early Medieval southwestern Finland', 'Genome Biology'],
  ['10.1186/s13059-026-04145-4', 'Williams et al.', 2026, 'Mesopotamian ancient DNA reveals Iron Age integration of heterogeneous Bronze Age genetic ancestries following resettlement', 'Genome Biology'],
  ['10.1126/sciadv.ady8614', 'Moon et al.', 2026, 'Ancient genomes reveal an extensive kinship network and endogamy in a Three-Kingdoms period society in Korea', 'Science Advances'],
  ['10.1038/s41467-025-63789-1', 'Lee et al.', 2025, 'Slab Grave expansion disrupted long co-existence of distinct Bronze Age herders in central Mongolia', 'Nature Communications'],
  ['10.1126/sciadv.adw8219', 'Gill et al.', 2025, 'Ancient genomes from eastern Kazakhstan reveal dynamic genetic legacy of Inner Eurasian hunter-gatherers', 'Science Advances'],
  ['10.1186/s13059-026-03943-0', 'Zhao et al.', 2026, 'Tracing bronze to iron age population dynamics in Northwest Xinjiang using ancient time-series genomic data', 'Genome Biology'],
  ['10.1371/journal.pgen.1006976', 'Hollfelder et al.', 2017, 'Northeast African genomic variation shaped by the continuity of indigenous groups and Eurasian migrations', 'PLOS Genetics'],
  ['10.1038/s41586-026-10437-3', 'Blöcher et al.', 2026, 'Demography and life histories across the Roman frontier in Germany 400-700 CE', 'Nature'],
  ['10.1016/j.cell.2026.10.041', 'Aydoğan et al.', 2026, 'Paleogenomics illuminates mobility and changing lifeways in Chalcolithic Anatolia', 'Cell'],
  ['10.1016/j.isci.2026.117783', 'Moroni et al.', 2026, 'Reconstructing the genetic ancestry of the archaeological site in Amiternum: From Roman Imperial to early medieval times in Central Italy', 'iScience'],
  ['10.1038/s41586-024-08531-5', 'Lazaridis et al.', 2025, 'The genetic origin of the Indo-Europeans', 'Nature'],
  ['10.1038/s41598-025-99743-w', 'Amjadi et al.', 2025, 'Ancient DNA indicates 3,000 years of genetic continuity in the Northern Iranian Plateau', 'Scientific Reports'],
  ['10.1126/science.adr2915', 'Yüncü et al.', 2025, 'Female lineages and changing kinship patterns in Neolithic Çatalhöyük', 'Science'],
  ['10.1038/s41586-025-08913-3', 'Ringbauer et al.', 2025, 'Punic people were genetically diverse with almost no Levantine ancestors', 'Nature'],
  ['10.1186/s13059-024-03430-4', 'Ravasini et al.', 2024, 'The genomic portrait of the Picene culture provides new insights into the Italic Iron Age and the legacy of the Roman expansion in Central Italy', 'Genome Biology'],
  ['10.1038/s41586-024-08372-2', 'Nikitin et al.', 2025, 'A genomic history of the North Pontic Region from the Neolithic to the Bronze Age', 'Nature'],
  ['10.1126/sciadv.abo3609', 'Altınışık et al.', 2022, 'A genomic snapshot of demographic and cultural dynamism in Upper Mesopotamia during the Neolithic Transition', 'Science Advances'],
  ['10.1038/s42003-023-05131-3', 'Mattila et al.', 2023, 'Genetic continuity, isolation, and gene flow in Stone Age Central and Eastern Europe', 'Communications Biology'],
  ['10.1016/j.cub.2021.03.050', 'Yaka et al.', 2021, 'Variable kinship patterns in Neolithic Anatolia revealed by ancient genomes', 'Current Biology'],
  ['10.1038/s41586-023-06618-z', 'Barrie et al.', 2024, 'Elevated genetic risk for multiple sclerosis emerged in steppe pastoralist populations', 'Nature'],
  ['10.1126/science.adr3326', 'Koptekin et al.', 2025, 'Out-of-Anatolia: Cultural and genetic interactions during the Neolithic expansion in the Aegean', 'Science'],
  ['10.1038/s41598-026-62891-8', 'Rymbekova et al.', 2026, 'Genomic insights into the Iron Age Saka of Boz-Barmak, Kyrgyzstan', 'Scientific Reports'],
  ['10.1126/science.abi8264', 'Wohns et al.', 2022, 'A unified genealogy of modern and ancient genomes', 'Science'],
  ['10.1038/s41598-019-51045-8', 'Översti et al.', 2019, 'Human mitochondrial DNA lineages in Iron-Age Fennoscandia suggest incipient admixture and eastern introduction of farming-related maternal ancestry', 'Scientific Reports'],
  ['10.1002/ggn2.10051', 'Margaryan et al.', 2021, 'The genomic origin of Zana of Abkhazia', 'Advanced Genetics'],
  ['10.1038/nature14317', 'Haak et al.', 2015, 'Massive migration from the steppe was a source for Indo-European languages in Europe', 'Nature'],
  ['10.1126/science.aaa0114', 'Seguin-Orlando et al.', 2014, 'Genomic structure in Europeans dating back at least 36,200 years', 'Science'],
  ['10.1038/nature12960', 'Olalde et al.', 2014, 'Derived immune and ancestral pigmentation alleles in a 7,000-year-old Mesolithic European', 'Nature'],
  ['10.1038/s41598-024-83870-x', 'Weber et al.', 2025, 'The cranium from the Octagon in Ephesos', 'Scientific Reports'],
  ['10.1073/pnas.1620410114', 'Lindo et al.', 2017, 'Ancient individuals from the North American Northwest Coast reveal 10,000 years of regional genetic continuity', 'Proceedings of the National Academy of Sciences'],
  ['10.1038/ncomms1701', 'Keller et al.', 2012, "New insights into the Tyrolean Iceman's origin and phenotype as inferred by whole-genome sequencing", 'Nature Communications'],
  ['10.1038/s41586-023-06035-2', 'Essel et al.', 2023, 'Ancient human DNA recovered from a Palaeolithic pendant', 'Nature'],
  ['10.1126/sciadv.1601877', 'Siska et al.', 2017, 'Genome-wide data from two early Neolithic East Asian individuals dating to 7700 years ago', 'Science Advances'],
  ['10.1038/s41598-022-25384-y', 'Wang et al.', 2022, '4000-year-old hair from the Middle Nile highlights unusual ancient DNA degradation pattern and a potential source of early eastern Africa pastoralists', 'Scientific Reports'],
  ['10.1016/j.cub.2022.06.016', 'Zhang et al.', 2022, 'A Late Pleistocene human genome from Southwest China', 'Current Biology'],
  ['10.1038/s41559-023-01987-0', 'Villalba-Mouco et al.', 2023, 'A 23,000-year-old southern Iberian individual links human groups that lived in Western Europe before and after the Last Glacial Maximum', 'Nature Ecology & Evolution'],
  ['10.1038/s41559-021-01443-x', 'Prüfer et al.', 2021, 'A genome sequence from a modern human skull over 45,000 years old from Zlatý kůň in Czechia', 'Nature Ecology & Evolution'],
]);

/**
 * Exact published archaeological site coordinates for AADR v66.p1 / Poseidon records whose
 * `.janno` Latitude/Longitude columns were left blank. Every coordinate is verified from the
 * primary peer-reviewed publication and checked against `scripts/country-borders.json`.
 */
export const RECOVERED_VERIFIED_SITES = Object.freeze([
  [/balatonkereszt[uú]r/i, { country: 'Hungary', site: 'Balatonkeresztúr-Réti-dűlő', lat: 46.699, lon: 17.372, worldScope: 'europe' }],
  [/xingfulindai/i, { country: 'China', site: "Xingfulindai (Xi'an, Shaanxi)", lat: 34.2655, lon: 109.02, worldScope: 'east_asia' }],
  [/boz-?barmak/i, { country: 'Kyrgyzstan', site: 'Boz-Barmak (Issyk-Kul)', lat: 42.428, lon: 76.224, worldScope: 'east_asia' }],
  [/\bcop[aá]n\b/i, { country: 'Honduras', site: 'Copán', lat: 14.84, lon: -89.1411, worldScope: 'americas' }],
  [/\bkibber\b/i, { country: 'India', site: 'Kibber (Himachal Pradesh)', lat: 32.332, lon: 78.008, worldScope: 'south_asia' }],
  [/\bsanglung\b/i, { country: 'India', site: 'Sanglung (Himachal Pradesh)', lat: 32.25, lon: 78.05, worldScope: 'south_asia' }],
  [/\btashigang\b/i, { country: 'India', site: 'Tashigang (Himachal Pradesh)', lat: 32.3, lon: 78.04, worldScope: 'south_asia' }],
  [/\bkanam\b/i, { country: 'India', site: 'Kanam (Himachal Pradesh)', lat: 31.6739, lon: 78.4481, worldScope: 'south_asia', requireCountry: true }],
  [/\blippa\b/i, { country: 'India', site: 'Lippa (Himachal Pradesh)', lat: 31.6589, lon: 78.3822, worldScope: 'south_asia', requireCountry: true }],
  [/\bsamdzong\b/i, { country: 'Nepal', site: 'Samdzong (Upper Mustang)', lat: 29.217, lon: 83.983, worldScope: 'south_asia' }],
  [/\bnuwayrat\b/i, { country: 'Egypt', site: 'Nuwayrat (Beni Hasan, Minya)', lat: 27.93, lon: 30.88, worldScope: 'mena' }],
  [/\bdigomi\b/i, { country: 'Georgia', site: 'Digomi (Treli)', lat: 41.773, lon: 44.765, worldScope: 'mena' }],
  [/\btkhina\b/i, { country: 'Georgia', site: 'Tkhina (Abkhazia)', lat: 42.841, lon: 41.484, worldScope: 'mena' }],
  [/murzikha/i, { country: 'Russia', site: 'Murzikha-2 (Tatarstan)', lat: 55.317, lon: 49.948, worldScope: 'europe' }],
  [/bolshoy\s+oleniy|russia_bolshoy/i, { country: 'Russia', site: 'Bolshoy Oleniy Ostrov (Murmansk)', lat: 69.222, lon: 33.485, worldScope: 'europe' }],
  [/chalmny[-_\s]?varre/i, { country: 'Russia', site: 'Chalmny-Varre (Murmansk)', lat: 67.141, lon: 37.432, worldScope: 'europe' }],
  [/bugyi-?kisv[aá]nypuszta/i, { country: 'Hungary', site: 'Bugyi-Kisványpuszta (Pest)', lat: 47.224, lon: 19.152, worldScope: 'europe' }],
  [/\bfossvellir\b/i, { country: 'Iceland', site: 'Fossvellir (Vopnafjörður)', lat: 65.724, lon: -14.906, worldScope: 'europe' }],
  [/\bskeljastadir\b/i, { country: 'Iceland', site: 'Skeljastadir (Þjórsárdalur)', lat: 64.119, lon: -19.811, worldScope: 'europe' }],
  [/\bsilastadir\b/i, { country: 'Iceland', site: 'Sílastaðir (Eyjafjörður)', lat: 65.722, lon: -18.141, worldScope: 'europe' }],
  [/\bardu,\s*harju\b/i, { country: 'Estonia', site: 'Ardu (Harju)', lat: 59.106, lon: 25.357, worldScope: 'europe' }],
  [/stora\s+f[oö]rvar/i, { country: 'Sweden', site: 'Stora Förvar (Gotland)', lat: 57.285, lon: 17.971, worldScope: 'europe' }],
  [/stora\s+bjers/i, { country: 'Sweden', site: 'Stora Bjers (Gotland)', lat: 57.792, lon: 18.538, worldScope: 'europe' }],
  [/pha\s+faen/i, { country: 'Laos', site: 'Pha Faen (Bolikhamsay)', lat: 18.183, lon: 104.267, worldScope: 'southeast_asia' }],
  [/\bbergsgraven\b/i, { country: 'Sweden', site: 'Bergsgraven (Linköping)', lat: 58.411, lon: 15.622, worldScope: 'europe' }],
  [/cueva\s+de\s+chaves/i, { country: 'Spain', site: 'Cueva de Chaves (Huesca)', lat: 42.241, lon: -0.172, worldScope: 'europe' }],
  [/cova\s+de\s+els\s+trocs/i, { country: 'Spain', site: 'Cova de Els Trocs (Huesca)', lat: 42.444, lon: 0.525, worldScope: 'europe' }],
  [/cueva\s*(?:de\s*los\s*)?esqueletos/i, { country: 'Cuba', site: 'Cueva de los Esqueletos (Camagüey)', lat: 21.562, lon: -77.844, worldScope: 'americas' }],
  [/long long rak/i, { country: 'Thailand', site: 'Long Long Rak (Mae Hong Son)', lat: 19.517, lon: 98.242, worldScope: 'southeast_asia' }],
  [/octagon[^,\n]{0,40}ephesos|ephesos[^,\n]{0,40}octagon/i, { country: 'Turkey', site: 'Ephesos (Octagon)', lat: 37.939, lon: 27.341, worldScope: 'mena' }],
  [/punta azul/i, { country: 'Spain', site: 'Punta Azul (El Hierro)', lat: 27.785, lon: -17.905, worldScope: 'mena' }],
  [/guayadeque/i, { country: 'Spain', site: 'Guayadeque (Gran Canaria)', lat: 27.9325, lon: -15.4833, worldScope: 'mena' }],
  [/el agujero/i, { country: 'Spain', site: 'El Agujero (Gran Canaria)', lat: 28.151, lon: -15.656, worldScope: 'mena' }],
  [/salto casimiro/i, { country: 'Spain', site: 'Salto Casimiro (La Palma)', lat: 28.765, lon: -17.895, worldScope: 'mena' }],
  [/monta[nñ]a mina/i, { country: 'Spain', site: 'Montaña Mina (Lanzarote)', lat: 28.995, lon: -13.6, worldScope: 'mena' }],
  [/\b(?:cascajo|salitre)\b/i, { country: 'Spain', site: 'Tenerife (Canary Islands)', lat: 28.35, lon: -16.55, worldScope: 'mena' }],
  // v4.5.0 Track 4 verified primary-source published site coordinate recovery
  [/ballito\s+bay/i, { country: 'South Africa', site: 'Ballito Bay (KwaZulu-Natal)', lat: -29.539, lon: 31.214, worldScope: 'sub_saharan_africa' }],
  [/champagne\s+castle/i, { country: 'South Africa', site: 'Champagne Castle (KwaZulu-Natal)', lat: -29.093, lon: 29.333, worldScope: 'sub_saharan_africa' }],
  [/eland\s+cave/i, { country: 'South Africa', site: 'Eland Cave (KwaZulu-Natal)', lat: -28.933, lon: 29.183, worldScope: 'sub_saharan_africa' }],
  [/\bmfongosi\b/i, { country: 'South Africa', site: 'Mfongosi (KwaZulu-Natal)', lat: -28.717, lon: 30.8, worldScope: 'sub_saharan_africa' }],
  [/\bnewcastle\b/i, { country: 'South Africa', site: 'Newcastle (KwaZulu-Natal)', lat: -27.758, lon: 29.932, worldScope: 'sub_saharan_africa', requireCountry: true }],
  [/\bmebrak\b/i, { country: 'Nepal', site: 'Mebrak (Upper Mustang)', lat: 28.817, lon: 83.783, worldScope: 'south_asia' }],
  [/\bchokhopani\b/i, { country: 'Nepal', site: 'Chokhopani (Mustang)', lat: 28.767, lon: 83.7, worldScope: 'south_asia' }],
  [/nui\s+nap/i, { country: 'Vietnam', site: 'Nui Nap (Thanh Hoa)', lat: 19.776, lon: 105.714, worldScope: 'southeast_asia' }],
  [/mai\s+da\s+dieu/i, { country: 'Vietnam', site: 'Mai Da Dieu (Thanh Hoa)', lat: 20.34, lon: 105.22, worldScope: 'southeast_asia' }],
  [/\bhon\s+hai\s+co\s+tien\b/i, { country: 'Vietnam', site: 'Hon Hai Co Tien (Quang Ninh)', lat: 20.95, lon: 107.08, worldScope: 'southeast_asia' }],
  [/nam\s+tun/i, { country: 'Vietnam', site: 'Nam Tun (Lai Chau)', lat: 22.39, lon: 103.32, worldScope: 'southeast_asia' }],
  [/tam\s+hang/i, { country: 'Laos', site: 'Tam Hang (Huaphan)', lat: 20.433, lon: 103.983, worldScope: 'southeast_asia' }],
  [/tam\s+pa\s+ping/i, { country: 'Laos', site: 'Tam Pa Ping (Huaphan)', lat: 20.205, lon: 103.406, worldScope: 'southeast_asia' }],
  [/loyang\s+ujung/i, { country: 'Indonesia', site: 'Loyang Ujung Cave (Aceh)', lat: 4.64, lon: 96.84, worldScope: 'southeast_asia' }],
  [/gua\s+cha/i, { country: 'Malaysia', site: 'Gua Cha Cave (Kelantan)', lat: 4.956, lon: 101.797, worldScope: 'southeast_asia' }],
  [/supu\s+hujung/i, { country: 'Malaysia', site: 'Supu Hujung (Sabah)', lat: 5.442, lon: 117.953, worldScope: 'southeast_asia' }],
  [/kinabatan?gan/i, { country: 'Malaysia', site: 'Kinabatangan (Sabah)', lat: 5.57, lon: 118.23, worldScope: 'southeast_asia' }],
  [/southcoast[^,\n]{0,40}chincha|peru_chincha/i, { country: 'Peru', site: 'Chincha Valley (South Coast)', lat: -13.41, lon: -76.132, worldScope: 'americas' }],
  [/upward\s+sun\s+river/i, { country: 'United States', site: 'Upward Sun River (Alaska)', lat: 64.324, lon: -146.97, worldScope: 'americas' }],
  [/\bbotocudo\b/i, { country: 'Brazil', site: 'Minas Gerais (Botocudo)', lat: -18.85, lon: -41.95, worldScope: 'americas' }],
  [/straubing[-_\s]*bajuwaren/i, { country: 'Germany', site: 'Straubing-Bajuwarenstraße (Bavaria)', lat: 48.877, lon: 12.573, worldScope: 'europe' }],
  [/altenerding[-_\s]*klettham/i, { country: 'Germany', site: 'Altenerding-Klettham (Bavaria)', lat: 48.293, lon: 11.908, worldScope: 'europe' }],
  [/bavaria,\s*altheim/i, { country: 'Germany', site: 'Altheim (Bavaria)', lat: 48.598, lon: 12.198, worldScope: 'europe' }],
  [/barbing[-_\s]*irlmauth/i, { country: 'Germany', site: 'Barbing-Irlmauth (Bavaria)', lat: 49.004, lon: 12.197, worldScope: 'europe' }],
  [/burgweinting/i, { country: 'Germany', site: 'Burgweinting (Regensburg)', lat: 48.983, lon: 12.142, worldScope: 'europe' }],
  [/alteglofsheim/i, { country: 'Germany', site: 'Alteglofsheim (Bavaria)', lat: 48.918, lon: 12.203, worldScope: 'europe' }],
  [/freiham[-_\s]*nord/i, { country: 'Germany', site: 'Munich Freiham-Nord (Bavaria)', lat: 48.146, lon: 11.404, worldScope: 'europe' }],
  [/levanluhta/i, { country: 'Finland', site: 'Levanluhta (Isokyrö)', lat: 62.948, lon: 22.416, worldScope: 'europe' }],
  [/\b[oö]ll(?:sj|js)[oö]\b/i, { country: 'Sweden', site: 'Öllsjö (Skåne)', lat: 55.998, lon: 14.072, worldScope: 'europe' }],
  [/\br[oö]ssberga\b/i, { country: 'Sweden', site: 'Rössberga (Västergötland)', lat: 58.133, lon: 13.55, worldScope: 'europe' }],
  [/\bajvide\b/i, { country: 'Sweden', site: 'Ajvide (Gotland)', lat: 57.272, lon: 18.145, worldScope: 'europe' }],
  [/hummervikholmen/i, { country: 'Norway', site: 'Hummervikholmen (Vest-Agder)', lat: 58.067, lon: 7.775, worldScope: 'europe' }],
  [/\bsteigen\b/i, { country: 'Norway', site: 'Steigen (Nordland)', lat: 67.798, lon: 15.02, worldScope: 'europe', requireCountry: true }],
  [/viminacium/i, { country: 'Serbia', site: 'Viminacium (Kostolac)', lat: 44.734, lon: 21.224, worldScope: 'europe' }],
  [/pantikapaion/i, { country: 'Ukraine', site: 'Pantikapaion (Kerch, Crimea)', lat: 45.353, lon: 36.47, worldScope: 'europe' }],
  [/pokrovka\s+cemetery/i, { country: 'Russia', site: 'Pokrovka (Orenburg)', lat: 51.017, lon: 54.517, worldScope: 'europe' }],
  [/\bkarlova\b/i, { country: 'Estonia', site: 'Karlova (Tartu)', lat: 58.37, lon: 26.733, worldScope: 'europe', requireCountry: true }],
  [/oblaczkowo/i, { country: 'Poland', site: 'Obłaczkowo (Wielkopolska)', lat: 52.275, lon: 17.56, worldScope: 'europe' }],
  [/tel\s+shadud/i, { country: 'Israel', site: 'Tel Shadud (Jezreel Valley)', lat: 32.66, lon: 35.225, worldScope: 'mena' }],
  [/\bikawazu\b/i, { country: 'Japan', site: 'Ikawazu (Aichi, Honshu)', lat: 34.658, lon: 137.136, worldScope: 'east_asia' }],
  // v4.6.0 verified primary-source published site coordinate recovery
  [/\bbaq['’`]?ah\b/i, { country: 'Jordan', site: "Baq'ah Valley", lat: 32.094, lon: 35.844, worldScope: 'mena' }],
  [/kivutkalns/i, { country: 'Latvia', site: 'Kivutkalns (Dole Island)', lat: 56.879, lon: 24.228, worldScope: 'europe' }],
  [/kazburun\s*1/i, { country: 'Russia', site: 'Kazburun 1 (Bashkortostan)', lat: 53.68, lon: 54.96, worldScope: 'europe' }],
  [/muradym\s*8/i, { country: 'Russia', site: 'Muradym 8 (Bashkortostan)', lat: 52.57, lon: 56.86, worldScope: 'europe' }],
  [/lugar\s+do\s+canto/i, { country: 'Portugal', site: 'Lugar do Canto (Santarém)', lat: 39.467, lon: -8.833, worldScope: 'europe' }],
  [/turloji[sš]k[eė]/i, { country: 'Lithuania', site: 'Turlojiškė (Marijampolė)', lat: 54.417, lon: 23.35, worldScope: 'europe' }],
  [/kretuonas\s*1b/i, { country: 'Lithuania', site: 'Kretuonas 1B (Švenčionys)', lat: 55.25, lon: 26.067, worldScope: 'europe' }],
  [/torre\s+velha\s*3/i, { country: 'Portugal', site: 'Torre Velha 3 (Serpa, Beja)', lat: 37.944, lon: -7.597, worldScope: 'europe' }],
  [/\bkursi,\s*j[oõ]geva\b/i, { country: 'Estonia', site: 'Kursi (Jõgeva)', lat: 58.59, lon: 26.35, worldScope: 'europe' }],
  [/kudruk[uü]la/i, { country: 'Estonia', site: 'Kudruküla (Ida-Viru)', lat: 59.41, lon: 28.08, worldScope: 'europe' }],
  [/\btamula\b/i, { country: 'Estonia', site: 'Tamula (Võru)', lat: 57.835, lon: 26.985, worldScope: 'europe', requireCountry: true }],
  [/piedra\s+gorda/i, { country: 'Mexico', site: 'Piedra Gorda (Baja California Sur)', lat: 23.167, lon: -109.683, worldScope: 'americas', requireCountry: true }],
  [/kargadur/i, { country: 'Croatia', site: 'Kargadur (Ližnjan, Istria)', lat: 44.832, lon: 13.972, worldScope: 'europe' }],
  [/donkalnis/i, { country: 'Lithuania', site: 'Donkalnis (Telšiai)', lat: 55.783, lon: 22.367, worldScope: 'europe' }],
  [/plinkaigalis/i, { country: 'Lithuania', site: 'Plinkaigalis (Kėdainiai)', lat: 55.417, lon: 23.667, worldScope: 'europe' }],
  [/wiltshire,\s*wilsford/i, { country: 'United Kingdom', site: 'Wilsford (Wiltshire)', lat: 51.17, lon: -1.83, worldScope: 'europe' }],
  [/canas\/collores\/monserrate/i, { country: 'Puerto Rico', site: 'Canas-Collores (Ponce)', lat: 18.011, lon: -66.614, worldScope: 'americas' }],
  [/cabe[cç]o\s+da\s+arruda/i, { country: 'Portugal', site: 'Cabeço da Arruda (Torres Vedras)', lat: 39.106, lon: -9.258, worldScope: 'europe' }],
  [/dolmen\s+de\s+ansi[aã]o/i, { country: 'Portugal', site: 'Dolmen de Ansião (Leiria)', lat: 39.912, lon: -8.435, worldScope: 'europe' }],
  [/monte\s+canelas/i, { country: 'Portugal', site: 'Monte Canelas 1 (Alcalar)', lat: 37.196, lon: -8.587, worldScope: 'europe' }],
  [/monte\s+do\s+gato\s+de\s+cima/i, { country: 'Portugal', site: 'Monte do Gato de Cima 3 (Alentejo)', lat: 38.059, lon: -8.116, worldScope: 'europe' }],
  [/monte\s+do\s+vale\s+do\s+ouro/i, { country: 'Portugal', site: 'Monte do Vale do Ouro 2 (Alentejo)', lat: 38.05, lon: -8.11, worldScope: 'europe' }],
  [/sanganji\s+shell\s+mound/i, { country: 'Japan', site: 'Sanganji Shell Mound (Fukushima)', lat: 37.878, lon: 140.916, worldScope: 'east_asia' }],
  [/on\s+your\s+knees\s+cave/i, { country: 'United States', site: 'On Your Knees Cave (Alaska)', lat: 56.25, lon: -133.55, worldScope: 'americas' }],
  [/\bsurtsstadir\b/i, { country: 'Iceland', site: 'Surtsstaðir (Jökuldalur)', lat: 65.174, lon: -15.32, worldScope: 'europe' }],
  [/\bnagsabaran\b/i, { country: 'Philippines', site: 'Nagsabaran (Cagayan, Luzon)', lat: 18.183, lon: 121.667, worldScope: 'southeast_asia' }],
  [/\bweichering\b/i, { country: 'Germany', site: 'Weichering (Bavaria)', lat: 48.716, lon: 11.317, worldScope: 'europe', requireCountry: true }],
  [/zaman\s+baba/i, { country: 'Uzbekistan', site: 'Zaman Baba (Bukhara)', lat: 39.67, lon: 63.75, worldScope: 'mena' }],
  [/\bvendsyssel\b/i, { country: 'Denmark', site: 'Vendsyssel (North Jutland)', lat: 57.45, lon: 10.0, worldScope: 'europe', requireCountry: true }],
  [/el\s+hormiguero/i, { country: 'Spain', site: 'El Hormiguero (Gran Canaria)', lat: 28.083, lon: -15.55, worldScope: 'mena', requireCountry: true }],
  [/la\s+fortaleza/i, { country: 'Spain', site: 'La Fortaleza (Gran Canaria)', lat: 27.887, lon: -15.537, worldScope: 'mena', requireCountry: true }],
  [/\bantoncojo\b/i, { country: 'Spain', site: 'Antoncojo (La Gomera)', lat: 28.067, lon: -17.2, worldScope: 'mena' }],
  [/\bgeri[aá]n\b/i, { country: 'Spain', site: 'Gerián (La Gomera)', lat: 28.117, lon: -17.3, worldScope: 'mena', requireCountry: true }],
  [/huerto\s+de\s+los\s+morales/i, { country: 'Spain', site: 'Huerto de los Morales (La Palma)', lat: 28.65, lon: -17.85, worldScope: 'mena' }],
]);

const COUNTRY_NAME_FIX = new Map([
  ['USA', 'United States'],
  ['Great Britain', 'United Kingdom'],
  ['United Kingdom of Great Britain and Northern Ireland', 'United Kingdom'],
  ['Russian Federation', 'Russia'],
  ['Crimea', 'Ukraine'],
  ['Czech Republic', 'Czechia'],
  ['Republic of Korea', 'South Korea'],
  ['Canary Islands', 'Spain'],
  ['St.Lucia', 'Saint Lucia'],
  ['Bosnia-Herzegovina', 'Bosnia and Herzegovina'],
  ['Kyrgyzystan', 'Kyrgyzstan'],
  ['Kazakhistan', 'Kazakhstan'],
]);

const VALID_MT_CLADE_RE =
  /^(?:L[0-6](?:[a-z0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|(?:HV|JT|CZ|pre-?HV|pre-?JT)(?:[0-9+\-*@'(_][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|[A-KM-Z](?:[0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,25})?)$/;
const BANNED_MT_TOKEN_RE =
  /^(?:rCRS|Hindet|H-?indet|indet|undetermined|unknown|other|na|n\/a|none|female|male|low|fail|pass)$/i;

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function align4KiB(bytes, factor = 1.25) {
  return Math.ceil((bytes * factor) / 4096) * 4096;
}

function compressSmallest(buf) {
  const tries = [6, 7, 8, 9].flatMap(level => [2, 3, 4, 5, 6, 8].map(memLevel => deflateRawSync(buf, { level, memLevel })));
  return new Uint8Array(tries.reduce((best, t) => (t.length < best.length ? t : best)));
}

function normPopKey(s) {
  return String(s ?? '')
    .replace(/\.(?:DG|SDG|SG|HO|AG|TW|WGA)$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function safeSlug(s, maxLen = 24) {
  const clean = String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/, '');
  return clean || 'Site';
}

function formatDateLabel(yr) {
  const r = Math.round(yr);
  return r < 0 ? `${Math.abs(r)} BCE` : `${r} CE`;
}

function aggregateShareMaps(members, field, yNorm, opts) {
  const acc = new Map();
  let total = 0;
  for (const m of members) {
    const sh = m[field];
    if (!sh) continue;
    for (const [k, v] of Object.entries(sh)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        acc.set(k, (acc.get(k) ?? 0) + v);
        total += v;
      }
    }
  }
  if (acc.size === 0 || total <= 0) return undefined;
  const raw = {};
  for (const [k, v] of [...acc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    raw[k] = v / total;
  }
  if (field === 'ySubcladeShares') {
    return yNorm.normalizeYSubcladeShares(raw, opts);
  }
  const out = {};
  let sum = 0;
  for (const [k, v] of Object.entries(raw)) {
    const q = Math.round(v * 10_000) / 10_000;
    if (q > 0) {
      out[k] = q;
      sum += q;
    }
  }
  if (Object.keys(out).length === 0 || sum <= 0) return undefined;
  if (sum > 1.004) {
    for (const k of Object.keys(out)) out[k] = Math.round((out[k] / sum) * 10_000) / 10_000;
  }
  return out;
}

function hasProjectionDate(r) {
  return (
    (String(r.dateMedian ?? '').trim() !== '' && Number.isFinite(Number(r.dateMedian))) ||
    (String(r.dateStart ?? '').trim() !== '' &&
      String(r.dateStop ?? '').trim() !== '' &&
      Number.isFinite(Number(r.dateStart)) &&
      Number.isFinite(Number(r.dateStop)))
  );
}

const NON_CRITICAL_AADR_ASSESS = new Set([
  ...VALID_AADR_ASSESS,
  'questionable',
  'provisional_questionable',
  'merge_questionable',
]);
// OpenPCA-25 spans 250,856 LD-pruned SNPs out of 1,150,639 1240K sites (~21.8% theoretical overlap;
// AADR v66.p1 observed min = 0.1949). Unassessed community archives with strand-flipped/mismatched
// allele tables exhibit basisSnpCount/snpCount < 0.16 (0.02..0.157) and attenuated 25D coordinates.
const MIN_HEALTHY_BASIS_OVERLAP_RATIO = 0.16;

function hasHealthyBasisRatio(r) {
  const snp = Number(r.snpCount ?? 0);
  const basis = Number(r.basisSnpCount);
  if (!Number.isFinite(basis) || basis <= 0 || snp < 30_000) return true;
  return basis / snp >= MIN_HEALTHY_BASIS_OVERLAP_RATIO;
}

export function projectionAssessRank(r) {
  return VALID_AADR_ASSESS.has(String(r.assessment ?? '').trim().toLowerCase()) ? 1 : 0;
}

export function projectionNonCriticalRank(r) {
  const a = String(r.assessment ?? '').trim().toLowerCase();
  if (!NON_CRITICAL_AADR_ASSESS.has(a)) return 0;
  if (VALID_AADR_ASSESS.has(a) && hasHealthyBasisRatio(r)) return 2;
  return 1;
}

export function projectionCuratedRank(r) {
  const isRawBam = /^ena-bam-/i.test(String(r.archive ?? ''));
  const ge30k = Number(r.snpCount ?? 0) >= 30_000;
  if (!isRawBam && ge30k) return 2;
  if (ge30k) return 1;
  return 0;
}

export function isHigherSnpProjection(cand, cur) {
  if (!cur) return true;
  if (cand.snpCount !== cur.snpCount) return cand.snpCount > cur.snpCount;
  const cd = hasProjectionDate(cand) ? 1 : 0;
  const cud = hasProjectionDate(cur) ? 1 : 0;
  if (cd !== cud) return cd > cud;
  const pa = ARCHIVE_PRIORITY.get(cand.archive) ?? 0;
  const pu = ARCHIVE_PRIORITY.get(cur.archive) ?? 0;
  if (pa !== pu) return pa > pu;
  return String(cand.sampleId ?? '') < String(cur.sampleId ?? '');
}

export function isHigherCuratedSnpProjection(cand, cur) {
  if (!cur) return true;
  // Strict total preorder (100% transitive and permutation-invariant):
  // 1) Fail-closed 3-level non-critical rank (2: healthy VALID_AADR_ASSESS with basisSnpCount/snpCount >= 0.16;
  //    1: Questionable or strand-depleted non-critical; 0: CRITICAL/CONTAMINATED/FAIL/IGNORE/unknown)
  // 2) Curated published >=30k genotype matrices > raw ENA BAM >=30k pileups > <30k rows
  const cn = projectionNonCriticalRank(cand);
  const un = projectionNonCriticalRank(cur);
  if (cn !== un) return cn > un;
  const cc = projectionCuratedRank(cand);
  const uc = projectionCuratedRank(cur);
  if (cc !== uc) return cc > uc;
  return isHigherSnpProjection(cand, cur);
}

export function isBetterProjection(cand, cur) {
  if (!cur) return true;
  // Strict total preorder (100% transitive and permutation-invariant):
  // 1) VALID_AADR_ASSESS (explicit PASS/PROVISIONAL_PASS/MERGE_PASS or unassessed Poseidon) > non-PASS
  // 2) Curated published >=30k genotype matrices > raw ENA BAM >=30k pileups > <30k rows
  const ca = projectionAssessRank(cand);
  const cu = projectionAssessRank(cur);
  if (ca !== cu) return ca > cu;
  const cc = projectionCuratedRank(cand);
  const uc = projectionCuratedRank(cur);
  if (cc !== uc) return cc > uc;
  return isHigherSnpProjection(cand, cur);
}

/**
 * Pure burial groupId formatter ensuring every named burial terminates with its lowercase
 * sample code (even when the site/sample name already appears in TitleCase mid-label, e.g.
 * `India_Kibber_Modern` + `Kibber` -> `India_Kibber_Modern_kibber`) so `namesBurial()` and
 * `carriesPersonCode()` never silently reject valid archive burials.
 */
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ASCII_CTRL_RE = /[\u0000-\u001f\u007f]/;
const TWO_CHAR_NON_SAMPLE_RE = /^(?:[optv]\d|w5)$/i;

export function formatBurialGroupId(baseGroup, sampleCode) {
  if (typeof baseGroup !== 'string' || ASCII_CTRL_RE.test(baseGroup)) return '';
  const bg = baseGroup.trim();
  if (!bg || FORBIDDEN_PROTO_KEYS.has(bg.toLowerCase())) return '';
  if (typeof sampleCode !== 'string' || ASCII_CTRL_RE.test(sampleCode)) return bg;
  const sc = sampleCode.trim().toLowerCase();
  if (!sc || FORBIDDEN_PROTO_KEYS.has(sc)) return bg;
  // Apply case-insensitive trailing-ID deduplication only for digit-bearing sample codes
  // (e.g., I15286, I40929, L1); digitless alpha-only codes require an exact lowercase
  // _<sampleCode> tail so namesBurial() and candidateCidTiersForBurial() stay in parity.
  const bgLower = bg.toLowerCase();
  if (/\d/.test(sc)) {
    if (bgLower.endsWith(`_${sc}`) || bgLower === sc) return bg;
  } else {
    if (bg.endsWith(`_${sc}`) || bgLower === sc) return bg;
  }
  const formatted = `${bg}_${sc}`;
  return FORBIDDEN_PROTO_KEYS.has(formatted.toLowerCase()) ? '' : formatted;
}

/**
 * Validate normalized archaeological burial sample codes.
 * Rejects non-strings, ASCII control characters, and prototype property names.
 * Accepts >= 3-character alphanumeric/underscore codes containing at least one alphanumeric
 * character (no leading/trailing underscores) or 2-character letter+digit burial IDs
 * (e.g., L1, L2, U2, C3, S8, F9) while excluding non-sample suffixes (oN/pN/tN/vN/w5)
 * in parity with namesBurial() and NON_SAMPLE_SUFFIX_RE.
 */
export function isValidBurialSampleCode(sampleCode) {
  if (typeof sampleCode !== 'string' || ASCII_CTRL_RE.test(sampleCode)) return false;
  const s = sampleCode.trim();
  if (!s || FORBIDDEN_PROTO_KEYS.has(s.toLowerCase())) return false;
  if (s.length >= 3) return /^[A-Za-z0-9](?:[A-Za-z0-9_]*[A-Za-z0-9])?$/.test(s);
  return /^[A-Za-z]\d$/.test(s) && !TWO_CHAR_NON_SAMPLE_RE.test(s);
}

/**
 * Validate normalized country labels (length >= 3 so canonical 3-letter names
 * such as 'USA' and 'UAE' are accepted while control chars, prototype keys,
 * non-alphabetic strings, and placeholder tokens are rejected fail-closed).
 */
export function isValidCountryName(country) {
  if (typeof country !== 'string' || ASCII_CTRL_RE.test(country)) return false;
  const c = country.trim();
  if (c.length < 3 || FORBIDDEN_PROTO_KEYS.has(c.toLowerCase())) return false;
  if (!/\p{L}/u.test(c)) return false;
  return !/^(?:unknown|n\/a|none|null|nd)$/i.test(c);
}

function parseStrictFiniteNumber(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return Number.NaN;
  if (typeof raw === 'string' && raw.trim() === '') return Number.NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Pure burial date-window resolver. Prefers finite archive-ledger `person.date` (`[lo, hi]`),
 * and when `person.date` is absent/non-finite (`NaN`/null/blank), universally falls back to finite
 * `bestProj.dateMedian` or the midpoint `Math.round(0.5 * (dateStart + dateStop))` whenever
 * `0 <= dateStop - dateStart <= maxSpanYears` (default 1000 yr). Fails closed on reversed spans.
 */
export function resolveBurialDateWindow(person, bestProj, maxSpanYears = 1000) {
  const pDate = parseStrictFiniteNumber(person?.date);
  if (Number.isFinite(pDate)) {
    const dateMeanCe = Math.round(pDate);
    const pLo = parseStrictFiniteNumber(person?.lo);
    const pHi = parseStrictFiniteNumber(person?.hi);
    const cal14cMinCe = Number.isFinite(pLo) ? Math.round(Math.min(pLo, dateMeanCe)) : dateMeanCe;
    const cal14cMaxCe = Number.isFinite(pHi) ? Math.round(Math.max(pHi, dateMeanCe)) : dateMeanCe;
    return { dateMeanCe, cal14cMinCe, cal14cMaxCe, source: 'ledger' };
  }
  if (!bestProj) return null;
  const ds = parseStrictFiniteNumber(bestProj.dateStart);
  const de = parseStrictFiniteNumber(bestProj.dateStop);
  const dm = parseStrictFiniteNumber(bestProj.dateMedian);
  if (Number.isFinite(ds) && Number.isFinite(de) && de < ds) return null;
  const hasSpan = Number.isFinite(ds) && Number.isFinite(de);
  if (Number.isFinite(dm)) {
    const dateMeanCe = Math.round(dm);
    const cal14cMinCe = hasSpan ? Math.round(Math.min(ds, dateMeanCe)) : dateMeanCe;
    const cal14cMaxCe = hasSpan ? Math.round(Math.max(de, dateMeanCe)) : dateMeanCe;
    if (dateMeanCe >= -3000 && cal14cMaxCe - cal14cMinCe > maxSpanYears) return null;
    return { dateMeanCe, cal14cMinCe, cal14cMaxCe, source: 'projection_median' };
  }
  if (hasSpan && de - ds <= maxSpanYears) {
    const dateMeanCe = Math.round(0.5 * (ds + de));
    return { dateMeanCe, cal14cMinCe: Math.round(ds), cal14cMaxCe: Math.round(de), source: 'projection_midpoint' };
  }
  return null;
}

/**
 * Pure pre-flight coordinate-relocation guard for external projection harmonization.
 * Rejects any relocation > 250 km, outside valid borders (placeProblems), or contradicting
 * verified label-to-site pin geometry (placeFromLabel).
 */
export function resolveGuardedRelocation(cleanRow, bestProj, { borders, labelPlaces, localities, haversineDistanceKm }) {
  const fallback = { lat: cleanRow.lat, lon: cleanRow.lon, site: cleanRow.site, relocated: false };
  if (!bestProj || !String(bestProj.lat ?? '').trim() || !String(bestProj.lon ?? '').trim()) return fallback;
  const pLat = Number(bestProj.lat);
  const pLon = Number(bestProj.lon);
  if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || (pLat === 0 && pLon === 0)) return fallback;
  if (haversineDistanceKm(cleanRow.lat, cleanRow.lon, pLat, pLon) > 250) return fallback;
  const candLat = Number(pLat.toFixed(4));
  const candLon = Number(pLon.toFixed(4));
  const pSite = cleanTextField(String(bestProj.site ?? '').split('(')[0]).replace(/_+$/, '').slice(0, 72);
  const candSite = pSite.length > 3 && !/^(?:unknown|na|n\/a|\.\.)$/i.test(pSite) ? pSite : cleanRow.site;
  // Never downgrade a specific verified archaeological locality to a coarse country/regional placeholder
  // (e.g., Aquae Calidae -> Northern Bulgaria).
  if (!isPlaceholderSite(cleanRow) && isPlaceholderSite({ site: candSite, country: cleanRow.country, groupId: cleanRow.groupId })) {
    return fallback;
  }
  const relocProbe = { ...cleanRow, lat: candLat, lon: candLon, site: candSite };
  if (placeProblems(relocProbe, borders).length > 0 || placeFromLabel(relocProbe, labelPlaces, localities, borders)) {
    return fallback;
  }
  return { lat: candLat, lon: candLon, site: candSite, relocated: true };
}

/**
 * Pure multi-ethnic modern Track B admission & deduplication selector.
 * Preserves all distinct ethnic populations published under the same (country, DOI)
 * while deduplicating exact (country, groupId) keys and preventing duplicate re-ingestion
 * of pre-existing Track B (country, DOI) cohorts.
 */
export function selectAdmittedModernGeoGroups(
  modernGeoGroups,
  { existingModernKeys, existingModernTrackBCountryDois, knownCitations, embargoedDois, existingByCountry, borders, dedupeLeadingCountryPrefix },
) {
  const stripModCountry = c => normPopKey(normalizeCountryName(c).replace(/\s*\([^)]*\)/g, ''));
  const seenKeys = new Set(existingModernKeys);
  const admitted = [];
  let seq = 0;
  for (const mg of modernGeoGroups) {
    if (!mg.primaryDoi || !knownCitations.has(mg.primaryDoi) || mg.primaryDoi === AADR_DESCRIPTOR_DOI) continue;
    if (embargoedDois.has(mg.primaryDoi) || PREPRINT_DOI_RE.test(mg.primaryDoi)) continue;
    if (!isValidOpenPca25Coords(mg.coords)) continue;
    const country = normalizeCountryName(mg.country);
    const ck = stripModCountry(country);
    if (!country || !ck) continue;
    if (/(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])/.test(mg.groupName) || /outlier|\.WGA$/i.test(mg.groupName)) continue;
    const groupId = cleanTextField(mg.groupName).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 56);
    const gk = normPopKey(groupId);
    if (!groupId || !gk) continue;
    if (seenKeys.has(`${ck}|${gk}`)) continue;
    const modDois = (mg.dois?.length ? mg.dois : [mg.primaryDoi]).filter(
      d => knownCitations.has(d) && !embargoedDois.has(d) && !PREPRINT_DOI_RE.test(d),
    );
    if (modDois.length === 0) continue;
    if (modDois.some(d => existingModernTrackBCountryDois.has(`${ck}|${d}`))) continue;
    const worldScope = inferWorldScope(country, mg.lat, mg.lon, existingByCountry);
    if (!worldScope || !REGIONAL_SCOPES.includes(worldScope)) continue;
    const rawSiteClean = cleanTextField(String(mg.site ?? '').split('(')[0]).replace(/_+$/, '').slice(0, 72);
    const site = rawSiteClean && !/^(?:\.\.|n\/a|na|unknown|none|\?)$/i.test(rawSiteClean) ? rawSiteClean : country;
    const display = dedupeLeadingCountryPrefix(`${country} ${groupId} (Modern, n=${mg.n})`, country);
    const modRow = {
      id: `v4_mod_${String(++seq).padStart(4, '0')}`,
      display,
      epoch: 'modern',
      worldScope,
      country,
      site,
      groupId,
      lat: Number(mg.lat.toFixed(4)),
      lon: Number(mg.lon.toFixed(4)),
      n: mg.n,
      effectiveN: mg.n,
      dateMeanCe: 2020,
      cal14cMinCe: 2000,
      cal14cMaxCe: 2026,
      isOutlier: false,
      excludeFromKde: false,
      isMinorityDiasporaEnclave: false,
      primaryDoi: mg.primaryDoi,
      dois: [...new Set([mg.primaryDoi, ...modDois])].sort(),
      spdx: mg.spdx,
      m26Horizon: null,
      m68Subgroup: null,
      coords: mg.coords,
    };
    if (placeProblems(modRow, borders).length > 0) continue;
    seenKeys.add(`${ck}|${gk}`);
    admitted.push(modRow);
  }
  return admitted;
}

export function loadProjections(projectionsPaths, embargoedDois, blockedCids = new Set(), blockedSampleIds = new Set()) {
  if (!(embargoedDois instanceof Set) || embargoedDois.size === 0) {
    throw new TypeError('loadProjections requires a non-empty embargoedDois Set (EMBARGOED_DOI_SET)');
  }
  const pathList = Array.isArray(projectionsPaths) ? projectionsPaths.filter(Boolean) : [projectionsPaths].filter(Boolean);
  const byCid = new Map();
  const byCidAll = new Map();
  const seenOutlierByCid = new Set();
  const seenOutlierByCidCtry = new Set();
  const bestModernByCid = new Map();
  const rawLines = pathList.flatMap(p => (existsSync(p) ? readFileSync(p, 'utf8').split(/\r?\n/) : []));
  let totalRecords = 0;
  let ancientRecords = 0;
  let modernRecords = 0;
  const isBetter = isBetterProjection;

  for (const line of rawLines) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    totalRecords += 1;
    const { blocked: recDoiBlocked } = normalizeAndCheckDoi(rec.primaryDoi, embargoedDois);
    if (recDoiBlocked) {
      continue;
    }
    const rawSidLow = String(rec.sampleId ?? '').trim().toLowerCase();
    if (
      blockedSampleIds.size > 0 &&
      rec.archive === 'aadr-archive' &&
      rawSidLow &&
      blockedSampleIds.has(rawSidLow)
    ) {
      continue;
    }
    const recCids = new Set(rec.canonicalIds ?? []);
    for (const c of expandMergedSampleIds(rec.sampleId)) recCids.add(c);
    if (blockedCids.size > 0 && [...recCids].some(c => blockedCids.has(c))) {
      continue;
    }
    const dt = String(rec.dateType ?? '').toLowerCase();
    if (dt === 'modern') {
      modernRecords += 1;
      const assess = String(rec.assessment ?? '').trim().toLowerCase();
      if (
        VALID_AADR_ASSESS.has(assess) &&
        Number.isFinite(rec.snpCount) &&
        rec.snpCount >= 30_000 &&
        Number.isFinite(rec.alphaLsq) &&
        rec.alphaLsq >= 0.985 &&
        isValidOpenPca25Coords(rec.coords)
      ) {
        const mcId = canonicalId(rec.sampleId);
        const prevMod = mcId ? bestModernByCid.get(mcId) : undefined;
        if (
          mcId &&
          (!prevMod ||
            rec.snpCount > prevMod.snpCount ||
            (rec.snpCount === prevMod.snpCount &&
              ((ARCHIVE_PRIORITY.get(rec.archive) ?? 0) > (ARCHIVE_PRIORITY.get(prevMod.archive) ?? 0) ||
                ((ARCHIVE_PRIORITY.get(rec.archive) ?? 0) === (ARCHIVE_PRIORITY.get(prevMod.archive) ?? 0) &&
                  String(rec.sampleId ?? '') < String(prevMod.sampleId ?? '')))))
        ) {
          bestModernByCid.set(mcId, rec);
        }
      }
      continue;
    }

    ancientRecords += 1;
    if (!isValidOpenPca25Coords(rec.coords)) continue;
    const recCtryKey = normalizeCountryName(rec.country).toLowerCase() || '_';
    const cids = new Set(rec.canonicalIds ?? []);
    for (const c of expandMergedSampleIds(rec.sampleId)) cids.add(c);
    for (const cid of cids) {
      let cMap = byCidAll.get(cid);
      if (!cMap) {
        cMap = new Map();
        byCidAll.set(cid, cMap);
      }
      const prevC = cMap.get(recCtryKey);
      const recIsOut = Boolean(rec.isOutlier) || isGenuineOutlierLabel(String(rec.groupName ?? ''), '');
      if (recIsOut) {
        seenOutlierByCid.add(cid);
        seenOutlierByCidCtry.add(`${cid}|${recCtryKey}`);
      }
      if (isBetter(rec, prevC)) {
        const mergedEdgesC = prevC ? [...(prevC.kinshipEdges ?? []), ...(rec.kinshipEdges ?? [])] : [...(rec.kinshipEdges ?? [])];
        const mtCC =
          prevC?.mtContaminationPct != null && rec.mtContaminationPct != null
            ? Math.max(prevC.mtContaminationPct, rec.mtContaminationPct)
            : (rec.mtContaminationPct ?? prevC?.mtContaminationPct ?? null);
        const xCC =
          prevC?.chrXContaminationPct != null && rec.chrXContaminationPct != null
            ? Math.max(prevC.chrXContaminationPct, rec.chrXContaminationPct)
            : (rec.chrXContaminationPct ?? prevC?.chrXContaminationPct ?? null);
        cMap.set(recCtryKey, { ...rec, kinshipEdges: mergedEdgesC, mtContaminationPct: mtCC, chrXContaminationPct: xCC });
      } else if (prevC) {
        if (rec.kinshipEdges?.length) prevC.kinshipEdges = [...(prevC.kinshipEdges ?? []), ...rec.kinshipEdges];
        if (rec.mtContaminationPct != null) {
          prevC.mtContaminationPct =
            prevC.mtContaminationPct == null ? rec.mtContaminationPct : Math.max(prevC.mtContaminationPct, rec.mtContaminationPct);
        }
        if (rec.chrXContaminationPct != null) {
          prevC.chrXContaminationPct =
            prevC.chrXContaminationPct == null ? rec.chrXContaminationPct : Math.max(prevC.chrXContaminationPct, rec.chrXContaminationPct);
        }
      }

      const prev = byCid.get(cid);
      if (isBetter(rec, prev)) {
        const mergedEdges = prev ? [...(prev.kinshipEdges ?? []), ...(rec.kinshipEdges ?? [])] : [...(rec.kinshipEdges ?? [])];
        const mtC =
          prev?.mtContaminationPct != null && rec.mtContaminationPct != null
            ? Math.max(prev.mtContaminationPct, rec.mtContaminationPct)
            : (rec.mtContaminationPct ?? prev?.mtContaminationPct ?? null);
        const xC =
          prev?.chrXContaminationPct != null && rec.chrXContaminationPct != null
            ? Math.max(prev.chrXContaminationPct, rec.chrXContaminationPct)
            : (rec.chrXContaminationPct ?? prev?.chrXContaminationPct ?? null);
        byCid.set(cid, { ...rec, kinshipEdges: mergedEdges, mtContaminationPct: mtC, chrXContaminationPct: xC });
      } else if (prev) {
        if (rec.kinshipEdges?.length) prev.kinshipEdges = [...(prev.kinshipEdges ?? []), ...rec.kinshipEdges];
        if (rec.mtContaminationPct != null) {
          prev.mtContaminationPct =
            prev.mtContaminationPct == null ? rec.mtContaminationPct : Math.max(prev.mtContaminationPct, rec.mtContaminationPct);
        }
        if (rec.chrXContaminationPct != null) {
          prev.chrXContaminationPct =
            prev.chrXContaminationPct == null ? rec.chrXContaminationPct : Math.max(prev.chrXContaminationPct, rec.chrXContaminationPct);
        }
      }
    }
  }

  // Associative, permutation-invariant post-fold outlier preservation for raw ENA BAM winners
  for (const [cid, cMap] of byCidAll.entries()) {
    for (const [ctryKey, win] of cMap.entries()) {
      if (/^ena-bam-/i.test(String(win.archive ?? '')) && seenOutlierByCidCtry.has(`${cid}|${ctryKey}`)) {
        win.isOutlier = true;
      }
    }
  }
  for (const [cid, win] of byCid.entries()) {
    if (/^ena-bam-/i.test(String(win.archive ?? '')) && seenOutlierByCid.has(cid)) {
      win.isOutlier = true;
    }
  }

  const stripParenCountry = c => normPopKey(normalizeCountryName(c).replace(/\s*\([^)]*\)/g, ''));
  const modernAccum = new Map();
  const modernGeoAccum = new Map();
  const sortedModernRecs = [...bestModernByCid.values()].sort((a, b) =>
    a.sampleId < b.sampleId ? -1 : a.sampleId > b.sampleId ? 1 : 0,
  );
  for (const rec of sortedModernRecs) {
    if (/^(?:Ignore|GenomeAsia)(?:_|$)/i.test(String(rec.groupName ?? ''))) continue;
    const gk = normPopKey(rec.groupName);
    const ck = stripParenCountry(rec.country);
    const keys = new Set();
    if (ck && gk) {
      keys.add(`c:${ck}|${gk}`);
      if (!gk.startsWith(`${ck}_`)) keys.add(`c:${ck}|${ck}_${gk}`);
      else keys.add(`c:${ck}|${gk.slice(ck.length + 1)}`);
    }
    const rawLa = String(rec.lat ?? '').trim();
    const rawLo = String(rec.lon ?? '').trim();
    const la = Number(rawLa);
    const lo = Number(rawLo);
    const hasGeo = rawLa && rawLo && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0);
    if (gk && hasGeo) {
      const normC = normalizeCountryName(rec.country);
      const scHint =
        /^(?:Turkey|Georgia|Armenia|Azerbaijan|Iraq|Syria|Lebanon|Jordan|Israel|Palestine|Egypt|Iran|Saudi Arabia|Yemen|Oman|Kuwait|Bahrain|Qatar|United Arab Emirates|Morocco|Algeria|Tunisia|Libya)\b/i.test(normC)
          ? 'mena'
          : /^(?:India|Pakistan|Sri Lanka|Nepal|Bhutan|Bangladesh|Maldives)\b/i.test(normC)
            ? 'south_asia'
            : /^(?:Myanmar|Thailand|Laos|Cambodia|Vietnam|Malaysia|Indonesia|Philippines|Singapore|Brunei|Timor-Leste|Papua New Guinea|Vanuatu|Fiji|Tonga|Samoa|Micronesia|Guam|Solomon Islands|French Polynesia|New Zealand|Australia)\b/i.test(normC)
              ? 'southeast_asia'
              : /^(?:China|Japan|South Korea|North Korea|Mongolia|Taiwan|Kazakhstan|Kyrgyzstan)\b/i.test(normC)
                ? 'east_asia'
                : lo < -28
                  ? 'americas'
                  : la <= 22.5 && lo >= -20 && lo <= 55
                    ? 'sub_saharan_africa'
                    : la >= 34 && lo >= -26 && lo <= 60
                      ? 'europe'
                      : '';
      if (scHint) keys.add(`s:${scHint}|${gk}`);
    }
    for (const k of keys) {
      let entry = modernAccum.get(k);
      if (!entry) {
        entry = { sum: new Float64Array(25), count: 0, extCounts: new Map(), spdxSet: new Set() };
        modernAccum.set(k, entry);
      }
      for (let d = 0; d < 25; d++) entry.sum[d] += rec.coords[d];
      entry.count += 1;
      entry.spdxSet.add(archiveSpdx(rec.archive));
      if (V440_EXTERNAL_ARCHIVES.has(rec.archive) && rec.primaryDoi) {
        const rawEk = String(rec.primaryDoi).trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
        const ek = PREPRINT_TO_PUBLISHED_DOI.get(rawEk) ?? rawEk;
        if (ek) entry.extCounts.set(ek, (entry.extCounts.get(ek) ?? 0) + 1);
      }
    }
    if (gk && ck && hasGeo) {
      const mk = `${ck}|${gk}`;
      let ge = modernGeoAccum.get(mk);
      const rawSite = String(rec.site ?? '').trim();
      const validSite = rawSite && !/^(?:\.\.|n\/a|na|unknown|none|\?)$/i.test(rawSite) ? rawSite : '';
      if (!ge) {
        ge = {
          sum: new Float64Array(25),
          latSum: 0,
          sinLonSum: 0,
          cosLonSum: 0,
          firstLon: lo,
          count: 0,
          country: normalizeCountryName(rec.country),
          site: validSite,
          groupName: String(rec.groupName ?? '').trim(),
          spdxSet: new Set(),
          doiCounts: new Map(),
        };
        modernGeoAccum.set(mk, ge);
      } else if (!ge.site && validSite) {
        ge.site = validSite;
      }
      for (let d = 0; d < 25; d++) ge.sum[d] += rec.coords[d];
      ge.latSum += la;
      const rad = (lo * Math.PI) / 180;
      ge.sinLonSum += Math.sin(rad);
      ge.cosLonSum += Math.cos(rad);
      ge.count += 1;
      ge.spdxSet.add(archiveSpdx(rec.archive));
      const rawRDoi = String(rec.primaryDoi ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
      const rDoi = (rawRDoi ? (PREPRINT_TO_PUBLISHED_DOI.get(rawRDoi) ?? rawRDoi) : '') || PACKAGE_VERIFIED_DOI.get(rec.package) || '';
      if (rDoi && !embargoedDois.has(rDoi) && !PREPRINT_DOI_RE.test(rDoi)) {
        ge.doiCounts.set(rDoi, (ge.doiCounts.get(rDoi) ?? 0) + 1);
      }
    }
  }

  const modernCentroids = new Map();
  const modernCentroidMeta = new Map();
  for (const [k, v] of modernAccum.entries()) {
    if (v.count > 0) {
      modernCentroids.set(
        k,
        Array.from(v.sum, s => Number((s / v.count).toFixed(6))),
      );
      const unionSpdx = v.spdxSet.has('CC-BY-4.0') ? 'CC-BY-4.0' : v.spdxSet.has('MIT') ? 'MIT' : 'CC0-1.0';
      let primaryDoi = '';
      if (v.extCounts.size > 0) {
        const top = [...v.extCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        if (top[1] * 2 >= v.count) primaryDoi = top[0];
      }
      modernCentroidMeta.set(k, { primaryDoi, spdx: unionSpdx });
    }
  }
  const modernGeoGroups = [];
  for (const ge of modernGeoAccum.values()) {
    if (ge.count >= 3) {
      const meanLon =
        Math.hypot(ge.sinLonSum, ge.cosLonSum) < 1e-12
          ? ge.firstLon
          : (Math.atan2(ge.sinLonSum, ge.cosLonSum) * 180) / Math.PI;
      const unionSpdx = ge.spdxSet.has('CC-BY-4.0') ? 'CC-BY-4.0' : ge.spdxSet.has('MIT') ? 'MIT' : 'CC0-1.0';
      const primaryDoi =
        ge.doiCounts.size > 0
          ? [...ge.doiCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
          : '';
      const dois = [...ge.doiCounts.keys()].sort();
      modernGeoGroups.push({
        country: ge.country,
        site: ge.site,
        groupName: ge.groupName,
        n: ge.count,
        lat: Number((ge.latSum / ge.count).toFixed(4)),
        lon: Number(meanLon.toFixed(4)),
        primaryDoi,
        dois,
        spdx: unionSpdx,
        coords: Array.from(ge.sum, s => Number((s / ge.count).toFixed(6))),
      });
    }
  }
  modernGeoGroups.sort((a, b) => `${a.country}|${a.groupName}`.localeCompare(`${b.country}|${b.groupName}`));
  return { byCid, byCidAll, modernCentroids, modernCentroidMeta, modernGeoGroups, totalRecords, ancientRecords, modernRecords };
}

const COUNTRY_COMPAT_GROUPS = [
  new Set(['levant', 'israel', 'palestine', 'jordan', 'lebanon', 'syria']),
  new Set(['usa', 'united states', 'united states of america', 'guam', 'northern mariana islands', 'puerto rico']),
  new Set(['united kingdom', 'uk', 'united kingdom of great britain and northern ireland', 'isle of man', 'england', 'scotland', 'wales', 'channel islands']),
  new Set(['north macedonia', 'macedonia']),
  new Set(['czechia', 'czech republic']),
  new Set(['turkey', 'türkiye']),
  new Set(['russia', 'russian federation']),
  new Set(['south korea', 'korea']),
];
function countriesCompatible(a, b) {
  if (!a || !b || a === b) return true;
  for (const g of COUNTRY_COMPAT_GROUPS) {
    if (g.has(a) && g.has(b)) return true;
  }
  return false;
}

const KINSHIP_LABEL_ANNOT_RE =
  /(?:^|[._-])(?:[123]d(?:\.or\.[123]d)?\.)?(?:rel|brother|sister|father|mother|son|daughter|parent|sibling|twin|child)\.[A-Za-z0-9]+/gi;
const ALPHA_TAIL_STOP_RE =
  /^(?:modern|medieval|ancient|neolithic|mesolithic|paleolithic|bronze|iron|copper|roman|greek|published|merged|shotgun|outlier|contam|lowcov|unknown|none|period|profile|sample|burial|grave|tomb|cave|site|north|south|east|west|central|early|middle|late|final|upper|lower|high|post|pre)$/i;

function stripKinshipLabelAnnotations(row) {
  const safeStr = v => (typeof v === 'string' && !ASCII_CTRL_RE.test(v) ? v : '');
  const rawGid = safeStr(row.groupId);
  const rawDisp = safeStr(row.display);
  const cleanGid = rawGid.replace(KINSHIP_LABEL_ANNOT_RE, '');
  const cleanDisp = rawDisp.replace(KINSHIP_LABEL_ANNOT_RE, '');
  return {
    ...row,
    id: safeStr(row.id),
    site: safeStr(row.site),
    country: safeStr(row.country),
    n: typeof row.n === 'number' && Number.isFinite(row.n) ? row.n : 0,
    groupId: cleanGid,
    display: cleanDisp,
  };
}

export function candidateCidTiersForBurial(row, ledgerPerson) {
  if (!row || typeof row !== 'object') {
    return { authoritative: [], fallback: [] };
  }
  const authoritative = new Set();
  const fallback = new Set();
  const addSafe = (target, c) => {
    if (typeof c === 'string' && c.length > 0 && !ASCII_CTRL_RE.test(c) && !FORBIDDEN_PROTO_KEYS.has(c.toLowerCase())) {
      target.add(c);
    }
  };
  const hasLedgerIds = Array.isArray(ledgerPerson?.ids) && ledgerPerson.ids.length > 0;
  if (hasLedgerIds) {
    for (const id of ledgerPerson.ids) {
      if (typeof id !== 'string' || ASCII_CTRL_RE.test(id) || FORBIDDEN_PROTO_KEYS.has(id.trim().toLowerCase())) continue;
      for (const c of expandMergedSampleIds(id)) addSafe(authoritative, c);
    }
  }
  const cleanRow = stripKinshipLabelAnnotations(row);
  if (!cleanRow.groupId && !cleanRow.display) {
    return { authoritative: [...authoritative], fallback: [] };
  }
  for (const tok of extractSampleIdTokens(cleanRow)) {
    const bare = tok.includes(':') ? tok.slice(tok.indexOf(':') + 1) : tok;
    for (const c of expandMergedSampleIds(bare)) {
      if (hasLedgerIds) {
        if (!authoritative.has(c)) addSafe(fallback, c);
      } else {
        addSafe(authoritative, c);
      }
    }
  }
  const tr = extractTrailingSampleToken(cleanRow.groupId);
  if (tr && !/^(?:a\d{4}|ad\d+|bc\d+|p\d+)$/i.test(tr)) {
    for (const c of expandMergedSampleIds(tr)) {
      if (!authoritative.has(c)) addSafe(fallback, c);
    }
  }
  const tail = cleanRow.groupId.split('_').at(-1);
  if (tail && tail.length >= 3 && /\d/.test(tail) && /[A-Za-z]/.test(tail) && !/^(?:a\d{4}|ad\d+|bc\d+|p\d+)$/i.test(tail)) {
    for (const c of expandMergedSampleIds(tail)) {
      if (!authoritative.has(c)) addSafe(fallback, c);
    }
  }
  // Preserve validated trailing 2-character alphanumeric sample codes (e.g., _l1, _L1, _u2, _c3, _S8, _f9)
  // AFTER stripping AADR library/extract suffixes (_y1_e2_t2, _e1_l1, _v2), excluding non-sample markers
  // (oN/pN/tN/vN/w5) and guarding against rows whose stripped stem already carries a distinct >= 4-char accession.
  if (cleanRow.groupId) {
    const strippedForTwoChar = stripLibAndProcSuffixes(cleanRow.groupId);
    const parts2 = strippedForTwoChar.split('_').filter(Boolean);
    const cleanTail = parts2.at(-1);
    const hasExplicitPriorAccession = parts2
      .slice(0, -1)
      .some(p => p.length >= 4 && /\d/.test(p) && /[A-Za-z]/.test(p) && !/^(?:p\d+(?:bce|ce)|\d+(?:bce|ce|bp)|ad\d+|bc\d+)$/i.test(p));
    if (!hasExplicitPriorAccession && cleanTail && /^[A-Za-z]\d$/.test(cleanTail) && !TWO_CHAR_NON_SAMPLE_RE.test(cleanTail)) {
      for (const c of expandMergedSampleIds(cleanTail)) {
        if (!authoritative.has(c)) addSafe(fallback, c);
      }
    }
  }
  // Preserve validated trailing lowercase alpha-only sample codes emitted by formatBurialGroupId()
  // (e.g., _kibber, _tashigang, _tenpellhellenisticeroman) so rebuilds remain 100% idempotent.
  if (tail && /^[a-z]{4,}$/.test(tail) && !ALPHA_TAIL_STOP_RE.test(tail)) {
    for (const c of expandMergedSampleIds(tail)) {
      if (!authoritative.has(c)) addSafe(fallback, c);
    }
  }
  const strippedLib = cleanRow.groupId.replace(/_(?:a\d{4}(?:_[a-z])?|ss|udg|half|sg|dg|ag|wga)$/i, '');
  const mergedTail = strippedLib.match(/(?:^|_)([A-Za-z]{2,4}\d{3}[_-]\d{3}[._-]mer(?:ged)?)$/i);
  if (mergedTail) {
    for (const c of expandMergedSampleIds(mergedTail[1])) {
      if (!authoritative.has(c)) addSafe(fallback, c);
    }
  }
  const libTail = strippedLib.split('_').at(-1);
  if (libTail && libTail.length >= 4 && /\d/.test(libTail) && /[A-Za-z]/.test(libTail) && !/^(?:a\d{4}|ad\d+|bc\d+|p\d+)$/i.test(libTail)) {
    for (const c of expandMergedSampleIds(libTail)) {
      if (!authoritative.has(c)) addSafe(fallback, c);
    }
  }
  if (ledgerPerson) {
    const strippedDate = cleanRow.groupId.replace(/_(?:bc|ad|bce|ce)_\d+(?:_[a-z])?$/i, '');
    const stTail = strippedDate.split('_').at(-1);
    if (stTail && stTail.length >= 3 && /\d/.test(stTail) && /[A-Za-z]/.test(stTail)) {
      for (const c of expandMergedSampleIds(stTail)) {
        if (!authoritative.has(c)) addSafe(fallback, c);
      }
    }
  }
  const GENERIC_MULTI_TAIL_RE =
    /^(?:a\d{4}|ad\d+|bc\d+|bce\d+|ce\d+|p\d+|[eyl]\d+[elt]\d+|y\d+e\d+t\d+|(?:arch|hel|rom|cl|lba|eba|mba|ia|ba|ne|en|mn|ln|crowd)\d+)$/i;
  let strippedMulti = cleanRow.groupId;
  for (let pass = 0; pass < 3; pass++) {
    const next = strippedMulti
      .replace(/_(?:bc|ad|bce|ce)_\d+(?:_[a-z])?$/i, '')
      .replace(/_(?:ss|udg|half|sg|dg|ag|wga|tw|enhance|alt|v2|[bc])$/i, '');
    if (next === strippedMulti) break;
    strippedMulti = next;
  }
  const multiParts = strippedMulti.split('_').filter(Boolean);
  for (const k of [2, 3, 4]) {
    if (multiParts.length >= k) {
      const lastPart = multiParts[multiParts.length - 1];
      const firstPart = multiParts[multiParts.length - k];
      if (
        !/\d/.test(lastPart) ||
        /^(?:p\d+(?:bce|ce)|\d{2,4}(?:bce|ce|bp)|bc|ad|bce|ce)$/i.test(lastPart) ||
        /^(?:p\d+(?:bce|ce)|\d{2,4}(?:bce|ce|bp)|bc|ad|bce|ce)$/i.test(firstPart)
      ) {
        continue;
      }
      const joined = multiParts.slice(-k).join('');
      if (joined.length >= 4 && /\d/.test(joined) && /[A-Za-z]/.test(joined) && !GENERIC_MULTI_TAIL_RE.test(joined)) {
        for (const c of expandMergedSampleIds(joined)) {
          if (!authoritative.has(c)) addSafe(fallback, c);
        }
      }
    }
  }
  return { authoritative: [...authoritative], fallback: [...fallback] };
}

export function candidateCidsForBurial(row, ledgerPerson) {
  const { authoritative, fallback } = candidateCidTiersForBurial(row, ledgerPerson);
  return [...authoritative, ...fallback];
}

/**
 * Bound direct-edge kinship components to `max_component_size <= 50` and
 * `max_countries_per_root <= 2` before invoking `compileSiteStratumPools`.
 * Genuine single-cemetery mega-pedigrees (>50 connected relatives) are greedily
 * pruned by max-SNP MIS so relatives remain clickable pins without triggering
 * false hub-chain rejections.
 */
function sanitizeKinshipGraph(burials) {
  const byId = new Map(burials.map(b => [b.id, b]));
  const adj = new Map();
  const addEdge = (a, b, deg) => {
    if (a === b || !byId.has(a) || !byId.has(b) || deg > 2.5) return;
    const ca = byId.get(a).country.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    const cb = byId.get(b).country.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    if (ca !== cb) return; // direct 1st/2nd-deg relatives within site pooling are same-country
    let ma = adj.get(a);
    if (!ma) { ma = new Map(); adj.set(a, ma); }
    ma.set(b, Math.min(ma.get(b) ?? 99, deg));
    let mb = adj.get(b);
    if (!mb) { mb = new Map(); adj.set(b, mb); }
    mb.set(a, Math.min(mb.get(a) ?? 99, deg));
  };

  for (const b of burials) {
    for (const e of b.kinshipEdges ?? []) addEdge(b.id, e.targetId, e.degree);
  }

  // Find components > 50 (real mega-pedigrees like Avar Mödling) and pre-prune via max-SNP MIS
  const visited = new Set();
  const megaPrunedIds = new Set();
  for (const id of adj.keys()) {
    if (visited.has(id)) continue;
    const comp = [];
    const stack = [id];
    visited.add(id);
    while (stack.length > 0) {
      const cur = stack.pop();
      comp.push(cur);
      const nbs = adj.get(cur);
      if (nbs) {
        for (const nb of nbs.keys()) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
    }
    if (comp.length > 50) {
      const ordered = comp.slice().sort((a, b) => {
        const sa = byId.get(a).snpCount ?? -1;
        const sb = byId.get(b).snpCount ?? -1;
        if (sb !== sa) return sb - sa;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      const compSet = new Set(comp);
      const pruned = new Set();
      for (const cur of ordered) {
        if (pruned.has(cur)) continue;
        const nbs = adj.get(cur);
        if (nbs) {
          for (const nb of nbs.keys()) {
            if (compSet.has(nb)) pruned.add(nb);
          }
        }
      }
      for (const p of pruned) megaPrunedIds.add(p);
      // Clear edges inside mega-component since MIS is already exact
      for (const cur of comp) adj.delete(cur);
    }
  }

  return {
    megaPrunedIds,
    edgesFor: id => {
      const m = adj.get(id);
      if (!m) return [];
      return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([targetId, degree]) => ({ targetId, degree }));
    },
  };
}

function emitM89ManifestTs(manifestObj) {
  const buf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
  const cap = align4KiB(buf.length, 1.25);
  const b64 = deflateRawSync(buf, { level: 9 }).toString('base64');
  return [
    "import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';",
    "import type { OhgeV2BasisKind, OhgeV2Epoch } from './ohgeV2.js';",
    "import type { RegionalWorldScopeId } from './types.js';",
    '',
    '/** Tight 4 KiB-aligned fail-closed output ceiling guarding M89 manifest raw-DEFLATE decoding. */',
    `export const M89_MANIFEST_MAX_INFLATED_BYTES = ${cap} as const;`,
    '',
    "export type M89Epoch = Exclude<OhgeV2Epoch, 'multi_epoch'>;",
    '',
    'export interface M89OpenPca25BasisSummary {',
    "  readonly paneReferencePanelId: 'openpca25_1kgp_hgdp_sgdp_v1';",
    "  readonly paneScaleMode: 'unit_sum_rms_normalized';",
    '  readonly paneBasisSha256: string;',
    '  readonly paneSampleCount: number;',
    '  readonly snpCount: number;',
    '  readonly dimensions: 25;',
    '  readonly orthonormalityMaxErr: number;',
    '  readonly alpha50kEmpirical: number;',
    '}',
    '',
    'export interface M89SharedDictIntegrity {',
    "  readonly shardPath: 'shared-dict.ohge';",
    "  readonly subpath: './m89-shards/shared-dict.ohge';",
    '  readonly dictHash32: number;',
    '  readonly ohgeFileBytes: number;',
    '  readonly inflatedBytes: number;',
    '  readonly crc32Compressed: string;',
    '  readonly sha256Inflated: string;',
    '  readonly sha256File: string;',
    '}',
    '',
    'export interface M89ShardManifestEntry {',
    '  readonly shardPath: string;',
    '  readonly subpath: string;',
    "  readonly track: 'track_a' | 'track_b';",
    "  readonly granularity: 'pooled';",
    '  readonly formatVersion: 2;',
    '  readonly epoch: M89Epoch;',
    '  readonly worldScope: RegionalWorldScopeId;',
    '  readonly basisKind: OhgeV2BasisKind;',
    '  readonly vectorDims: number;',
    '  readonly vectorScale: number;',
    '  readonly rows: number;',
    '  readonly individuals: number;',
    '  readonly effectiveN: number;',
    '  readonly kdeQuarantinedRows: number;',
    '  readonly diasporaRows: number;',
    '  readonly inflatedBytes: number;',
    '  readonly ohgeFileBytes: number;',
    '  readonly compressedBodyBytes: number;',
    '  readonly maxOutputLengthCap: number;',
    '  readonly crc32Compressed: string;',
    '  readonly sha256Inflated: string;',
    '  readonly sha256File: string;',
    '  readonly uniqueDoiCount: number;',
    '}',
    '',
    'export interface M89TrackSummary {',
    '  readonly shardCount: number;',
    '  readonly totalRows: number;',
    '  readonly totalIndividuals: number;',
    '  readonly totalEffectiveN: number;',
    '  readonly totalOhgeBytes: number;',
    '  readonly totalInflatedBytes: number;',
    '  readonly uniqueDois: number;',
    '}',
    '',
    'export interface M89ShardManifest {',
    '  readonly schemaVersion: string;',
    '  readonly version: string;',
    '  readonly formatVersion: 2;',
    "  readonly deliveryTier: 'wave3a_ohge_v2_pooled' | 'wave3b_ohge_v2_pooled' | 'wave3c_ohge_v2_pooled' | 'wave3d_openpca25_ohge_v2' | 'wave4_openpca25_3tier_ohge_v2';",
    '  readonly totalShards: number;',
    '  readonly totalUniqueCohorts: number;',
    '  readonly totalUniqueIndividuals: number;',
    '  readonly totalOhgeBytes: number;',
    '  readonly sharedDictBytes: number;',
    '  readonly combinedUniqueDois: number;',
    '  readonly vectorRmse25d: number;',
    '  readonly openPca25Basis?: M89OpenPca25BasisSummary;',
    '  readonly projectedAncientBurials?: number;',
    '  readonly ingestedNetNewBurials?: number;',
    '  readonly recoveredGeocodedBurials?: number;',
    '  readonly strandedArchiveMatchedBurials?: number;',
    '  readonly lowSnpWithheldArchiveBurials?: number;',
    '  readonly activeSiteAnchors?: number;',
    '  readonly tier1SiteAnchors?: number;',
    '  readonly tier2SiteAnchors?: number;',
    '  readonly tier3SiteAnchors?: number;',
    '  readonly openPca25SiteAnchors?: number;',
    '  readonly legacyG25SiteAnchors?: number;',
    '  readonly activeSiteAnchorsByEpoch?: Readonly<Record<Exclude<M89Epoch, \'modern\'>, number>>;',
    '  readonly activeSiteAnchorsByScope?: Readonly<Record<RegionalWorldScopeId, number>>;',
    '  readonly sharedDict: M89SharedDictIntegrity;',
    '  readonly byEpoch: Readonly<Record<M89Epoch, number>>;',
    '  readonly byScope?: Readonly<Record<RegionalWorldScopeId, number>>;',
    '  readonly trackA: M89TrackSummary;',
    '  readonly trackB: M89TrackSummary;',
    '  readonly shards: readonly M89ShardManifestEntry[];',
    '}',
    '',
    'export interface M89ShardIntegrityEntry {',
    '  readonly sha256File: string;',
    '  readonly sha256Inflated: string;',
    '  readonly crc32Compressed: string;',
    '  readonly ohgeFileBytes: number;',
    '  readonly inflatedBytes: number;',
    '  readonly maxOutputLengthCap: number;',
    '}',
    '',
    `const M89_MANIFEST_Z64 = '${b64}';`,
    '',
    'function decodeM89Manifest(z64: string): M89ShardManifest {',
    '  const raw = JSON.parse(',
    '    decodeUtf8Bytes(inflateRawBase64(z64, M89_MANIFEST_MAX_INFLATED_BYTES)),',
    '  ) as M89ShardManifest;',
    '  Object.freeze(raw.sharedDict);',
    '  if (raw.openPca25Basis) Object.freeze(raw.openPca25Basis);',
    '  if (raw.activeSiteAnchorsByEpoch) Object.freeze(raw.activeSiteAnchorsByEpoch);',
    '  if (raw.activeSiteAnchorsByScope) Object.freeze(raw.activeSiteAnchorsByScope);',
    '  Object.freeze(raw.byEpoch);',
    '  if (raw.byScope) Object.freeze(raw.byScope);',
    '  Object.freeze(raw.trackA);',
    '  Object.freeze(raw.trackB);',
    '  for (let i = 0; i < raw.shards.length; i++) Object.freeze(raw.shards[i]);',
    '  Object.freeze(raw.shards);',
    '  return Object.freeze(raw);',
    '}',
    '',
    `/** Complete M89 OpenPCA-25 \`.ohge v2\` manifest across all ${manifestObj.totalShards} shards + shared dictionary (strictly lazy). */`,
    'export const M89_SHARD_MANIFEST: M89ShardManifest = decodeM89Manifest(M89_MANIFEST_Z64);',
    '',
    '/** Authoritative SRI metadata for `shards/m89/shared-dict.ohge`. */',
    'export const M89_SHARED_DICT_INTEGRITY: M89SharedDictIntegrity = M89_SHARD_MANIFEST.sharedDict;',
    '',
    '/** Authoritative SHA-256 SRI and DEFLATE-cap integrity map keyed by canonical `shardPath`. */',
    'export const M89_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, M89ShardIntegrityEntry>> = (() => {',
    '  const rec = Object.create(null) as Record<string, M89ShardIntegrityEntry>;',
    '  for (let i = 0; i < M89_SHARD_MANIFEST.shards.length; i++) {',
    '    const s = M89_SHARD_MANIFEST.shards[i];',
    '    rec[s.shardPath] = Object.freeze({',
    '      sha256File: s.sha256File,',
    '      sha256Inflated: s.sha256Inflated,',
    '      crc32Compressed: s.crc32Compressed,',
    '      ohgeFileBytes: s.ohgeFileBytes,',
    '      inflatedBytes: s.inflatedBytes,',
    '      maxOutputLengthCap: s.maxOutputLengthCap,',
    '    });',
    '  }',
    '  return Object.freeze(rec);',
    '})();',
    '',
    'const ENTRY_BY_KEY = new Map<string, M89ShardManifestEntry>(',
    '  M89_SHARD_MANIFEST.shards.map(s => [`${s.track}|${s.epoch}|${s.worldScope}`, s]),',
    ');',
    '',
    '/** Look up the manifest entry for a specific `(track, epoch, worldScope)` M89 `.ohge v2` shard. */',
    'export function getM89ShardEntry(',
    "  track: 'track_a' | 'track_b',",
    '  epoch: M89Epoch,',
    '  worldScope: RegionalWorldScopeId,',
    '): M89ShardManifestEntry | undefined {',
    '  return ENTRY_BY_KEY.get(`${track}|${epoch}|${worldScope}`);',
    '}',
    '',
  ].join('\n');
}

function emitM89CitationsTs(citRows) {
  const sorted = [...citRows].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const buf = Buffer.from(JSON.stringify(sorted), 'utf8');
  const cap = align4KiB(buf.length, 1.25);
  const b64 = deflateRawSync(buf, { level: 9 }).toString('base64');
  return [
    "import type { CitationRecord } from './types.js';",
    "import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';",
    '',
    '/** Tight 4 KiB-aligned fail-closed output ceiling guarding M89 citations raw-DEFLATE decoding. */',
    `export const M89_CITATIONS_MAX_INFLATED_BYTES = ${cap} as const;`,
    '',
    '/** Total canonical lowercase-deduped primary DOIs (journal papers plus the AADR dataset) across M89 `.ohge v2` shards. */',
    `export const M89_CITATION_COUNT = ${sorted.length} as const;`,
    '',
    'type CompactM89CitRow = readonly [doi: string, authors: string, year: number, title: string, journal: string];',
    '',
    `const M89_CITATIONS_Z64 = '${b64}';`,
    '',
    "const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);",
    '',
    '/** Decode a raw-DEFLATE Base64 M89 primary DOI registry under a strict fail-closed byte cap. */',
    'export function decodeM89CitationsPayload(',
    '  payloadZ64: string,',
    '  maxOutputBytes: number = M89_CITATIONS_MAX_INFLATED_BYTES,',
    '): Readonly<Record<string, CitationRecord>> {',
    '  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M89_CITATIONS_MAX_INFLATED_BYTES) {',
    '    throw new RangeError(`Invalid M89 citations maxOutputBytes ${String(maxOutputBytes)}`);',
    '  }',
    '  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));',
    "  if (!Array.isArray(parsed)) throw new RangeError('Invalid M89 citations JSON payload');",
    '  const out = Object.create(null) as Record<string, CitationRecord>;',
    '  for (let i = 0; i < parsed.length; i++) {',
    '    const raw: unknown = parsed[i];',
    '    if (!Array.isArray(raw) || raw.length !== 5) throw new RangeError(`Malformed M89 citation row ${i}`);',
    '    const r = raw as unknown as CompactM89CitRow;',
    '    const doi = r[0];',
    "    if (typeof doi !== 'string' || doi.length === 0 || FORBIDDEN_KEYS.has(doi)) {",
    '      throw new RangeError(`Invalid M89 citation DOI at index ${i}`);',
    '    }',
    '    if (',
    "      typeof r[1] !== 'string' || r[1].length === 0 ||",
    "      typeof r[2] !== 'number' || !Number.isInteger(r[2]) || r[2] < 1800 || r[2] > 2100 ||",
    "      typeof r[3] !== 'string' || r[3].length === 0 ||",
    "      typeof r[4] !== 'string' || r[4].length === 0",
    '    ) {',
    '      throw new RangeError(`Invalid M89 citation fields at index ${i}`);',
    '    }',
    '    out[doi] = Object.freeze({',
    '      id: doi,',
    '      authors: r[1],',
    '      year: r[2],',
    '      title: r[3],',
    '      journal: r[4],',
    '      doi,',
    '      url: `https://doi.org/${doi}`,',
    '    });',
    '  }',
    '  return Object.freeze(out);',
    '}',
    '',
    `/** Null-prototype registry of all ${sorted.length} canonical DOIs backing M89 shards (strictly lazy). */`,
    'export const M89_CITATIONS: Readonly<Record<string, CitationRecord>> = decodeM89CitationsPayload(M89_CITATIONS_Z64);',
    '',
    '/** Look up an M89 primary citation by exact or case-insensitive DOI. */',
    'export function resolveM89CitationByDoi(doi: string): CitationRecord | undefined {',
    "  if (typeof doi !== 'string' || doi.length === 0) return undefined;",
    '  const lower = doi.trim().toLowerCase();',
    '  if (Object.hasOwn(M89_CITATIONS, lower)) return M89_CITATIONS[lower];',
    '  return undefined;',
    '}',
    '',
  ].join('\n');
}

export async function runM89SiteAveragesDryRun() {
  const m89Manifest = await imp('m89Manifest.js');
  const m89Loader = await imp('m89Loader.js');
  const pool = await imp('siteStratumPool.js');

  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  const openBurials = [];
  const legacyTrackABurials = [];
  const allAncientWithPlaceholderCoords = [];
  const cellMeta = new Map();
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      cellMeta.set(`${ep}|${sc}`, { epoch: ep, worldScope: sc, namedBurials: 0, trackABurials: 0, trackBBurials: 0 });
    }
  }

  const zeroVec25 = Array(25).fill(0);
  let namedAncientBurials = 0;
  let trackACount = 0;
  let trackBCount = 0;

  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const meta = cellMeta.get(`${entry.epoch}|${entry.worldScope}`);

    for (const row of dec.pooledRows) {
      if (row.groupId.startsWith('SitePool_')) continue; // skip already-compiled site-stratum anchors in dry-run burial summary
      namedAncientBurials += 1;
      const hasCoords = Array.isArray(row.coords) && row.coords.length === 25;
      if (hasCoords) trackACount += 1;
      else trackBCount += 1;
      if (meta) {
        meta.namedBurials += 1;
        if (hasCoords) meta.trackABurials += 1;
        else meta.trackBBurials += 1;
      }

      const cultureTag = row.m68Subgroup ?? row.m26Horizon ?? null;
      const baseInput = {
        id: row.id,
        display: row.display,
        epoch: entry.epoch,
        worldScope: entry.worldScope,
        country: row.country,
        site: row.site,
        groupId: row.groupId,
        lat: row.lat,
        lon: row.lon,
        dateMeanCe: row.dateMeanCe,
        cal14cMinCe: row.cal14cMinCe,
        cal14cMaxCe: row.cal14cMaxCe,
        coords: hasCoords ? row.coords : null,
        snpCount: null,
        isLegacyTrackA: hasCoords,
        cultureTag,
        isOutlier: row.isOutlier,
        isMinorityDiasporaEnclave: row.isMinorityDiasporaEnclave,
        primaryDoi: row.primaryDoi,
        dois: row.dois,
      };
      if (entry.track === 'track_b') openBurials.push(baseInput);
      else legacyTrackABurials.push(baseInput);
      allAncientWithPlaceholderCoords.push({
        ...baseInput,
        coords: zeroVec25,
        isLegacyTrackA: true,
      });
    }
  }

  // Strictly segregate basisCode=3 (OpenPCA-25) and basisCode=1 (Legacy G25)
  const compiledOpen = pool.compileSiteStratumPools(openBurials, V440_POOL_OPTIONS);
  const compiledLegacy = pool.compileSiteStratumPools(legacyTrackABurials, V440_POOL_OPTIONS);
  const compiledPotential = pool.compileSiteStratumPools(allAncientWithPlaceholderCoords, V440_POOL_OPTIONS);

  const openByCell = new Map(compiledOpen.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));
  const legByCell = new Map(compiledLegacy.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));
  const potByCell = new Map(compiledPotential.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));

  const cells = [];
  let totalPotentialAB = 0;
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const key = `${ep}|${sc}`;
      const m = cellMeta.get(key);
      const ob = openByCell.get(key);
      const lg = legByCell.get(key);
      const pot = potByCell.get(key);
      const activeTotal = (ob?.activeSiteAnchors ?? 0) + (lg?.activeSiteAnchors ?? 0);
      const potActive = Math.max(activeTotal, pot?.activeSiteAnchors ?? 0);
      totalPotentialAB += potActive;
      cells.push({
        epoch: ep,
        worldScope: sc,
        namedBurials: m.namedBurials,
        trackABurials: m.trackABurials,
        trackBBurials: m.trackBBurials,
        tier1EligibleTrackA: (ob?.tier1EligibleBurials ?? 0) + (lg?.tier1EligibleBurials ?? 0),
        trackAActiveSiteAnchors: activeTotal,
        trackAActiveIndividuals: (ob?.activeIndividuals ?? 0) + (lg?.activeIndividuals ?? 0),
        trackARegionalQuarantined: (ob?.regionalQuarantinedAnchors ?? 0) + (lg?.regionalQuarantinedAnchors ?? 0),
        potentialTrackABSiteAnchors: potActive,
      });
    }
  }

  return {
    dryRun: true,
    mutatedShards: false,
    totals: {
      namedAncientBurials,
      trackABurials: trackACount,
      trackBBurials: trackBCount,
      tier1EligibleTrackA: compiledOpen.stats.tier1EligibleBurials + compiledLegacy.stats.tier1EligibleBurials,
      trackAActiveSiteAnchors: compiledOpen.stats.activeSiteAnchors + compiledLegacy.stats.activeSiteAnchors,
      trackAActiveIndividuals: compiledOpen.stats.activeIndividuals + compiledLegacy.stats.activeIndividuals,
      trackARegionalQuarantined:
        compiledOpen.stats.regionalQuarantinedAnchors + compiledLegacy.stats.regionalQuarantinedAnchors,
      potentialTrackABSiteAnchors: totalPotentialAB,
    },
    cells,
  };
}

const CONTAM_TAG_RE = /_cont(?:am(?:inated)?)?(?:$|[._\s])/i;
const LOWERCASE_LC_TAG_RE = /_lc(?:$|[._\s])/;
const NON_MODERN_HUMAN_OR_IGNORE_RE = /^(?:Ignore(?:_|$)|GenomeAsia_)|Neanderthal|Denisova|Vindija/i;

export function hasContamOrLowCovTag(...fields) {
  for (const raw of fields) {
    const s = String(raw ?? '');
    if (!s) continue;
    if (CONTAM_TAG_RE.test(s) || LOWERCASE_LC_TAG_RE.test(s)) return true;
  }
  return false;
}

export function collectPublishedExternalCids(projectionsPaths, knownCitations, embargoedDois) {
  if (!(embargoedDois instanceof Set) || embargoedDois.size === 0) {
    throw new TypeError('collectPublishedExternalCids requires a non-empty embargoedDois Set');
  }
  const pathList = Array.isArray(projectionsPaths) ? projectionsPaths.filter(Boolean) : [projectionsPaths].filter(Boolean);
  const cids = new Set();
  let hasAadrArchiveRecords = false;
  for (const pp of pathList) {
    if (!existsSync(pp)) continue;
    for (const ln of readFileSync(pp, 'utf8').split(/\r?\n/)) {
      if (!ln.trim()) continue;
      const r = JSON.parse(ln);
      if (r.archive === 'aadr-archive') {
        hasAadrArchiveRecords = true;
        continue;
      }
      if (r.archive === 'aadr-ho-modern') continue;
      const { doi: normDoi, blocked: normBlocked } = normalizeAndCheckDoi(r.primaryDoi, embargoedDois);
      if (normBlocked) continue;
      const mappedDoi = normDoi || PACKAGE_VERIFIED_DOI.get(r.package) || '';
      if (
        !mappedDoi ||
        mappedDoi === AADR_DESCRIPTOR_DOI ||
        embargoedDois.has(mappedDoi) ||
        PREPRINT_DOI_RE.test(mappedDoi) ||
        !knownCitations.has(mappedDoi)
      ) {
        continue;
      }
      if (typeof r.sampleId === 'string') {
        for (const c of expandMergedSampleIds(r.sampleId)) {
          if (c.length >= 5) cids.add(c);
        }
      }
      if (Array.isArray(r.canonicalIds)) {
        for (const rawC of r.canonicalIds) {
          if (typeof rawC !== 'string') continue;
          for (const c of expandMergedSampleIds(rawC)) {
            if (c.length >= 5) cids.add(c);
          }
        }
      }
    }
  }
  return { cids, hasAadrArchiveRecords };
}

export function loadAadrDoiMap(aadrJannoPath, knownCitations, embargoedDois, publishedExternalCids = new Set()) {
  const doiMap = new Map();
  const blockedCids = new Set();
  const blockedSampleIds = new Set();
  if (!aadrJannoPath) return { doiMap, blockedCids, blockedSampleIds };
  if (!/\.janno$/i.test(aadrJannoPath)) {
    throw new RangeError(`loadAadrDoiMap requires a .janno path (got "${aadrJannoPath}")`);
  }
  if (!existsSync(aadrJannoPath)) {
    throw new RangeError(`loadAadrDoiMap path does not exist: "${aadrJannoPath}"`);
  }
  const bibPath = aadrJannoPath.replace(/\.janno$/i, '.bib');
  if (bibPath === aadrJannoPath || !existsSync(bibPath)) {
    throw new RangeError(`loadAadrDoiMap requires sibling .bib file for "${aadrJannoPath}"`);
  }
  const bib = new Map();
  const embargoedBibKeys = new Set();
  const preprintBibKeys = new Set();
  for (const entry of readFileSync(bibPath, 'utf8').split(/\n(?=\s*@)/)) {
    const k = /@\w+\s*\{\s*([^,\s]+)/.exec(entry)?.[1];
    const rawDoi = /\bdoi\s*=\s*[{"']\s*([^}"'\s]+)/i.exec(entry)?.[1];
    if (!k || !rawDoi) continue;
    const { doi, embargoed, preprint, blocked } = normalizeAndCheckDoi(rawDoi, embargoedDois);
    if (blocked) {
      if (embargoed) embargoedBibKeys.add(k);
      else if (preprint) preprintBibKeys.add(k);
      continue;
    }
    if (knownCitations.has(doi)) bib.set(k, doi);
  }
  const lines = readFileSync(aadrJannoPath, 'utf8').split(/\r?\n/);
  if (lines.length < 2) return { doiMap, blockedCids, blockedSampleIds };
  const hdr = lines[0].replace(/^\ufeff/, '').split('\t');
  const iPid = hdr.indexOf('Poseidon_ID');
  const iInd = hdr.indexOf('AADR_Individual_ID');
  const iGen = hdr.indexOf('AADR_Genetic_ID');
  const iPub = hdr.indexOf('Publication');
  if (iPub < 0) return { doiMap, blockedCids, blockedSampleIds };
  const primaryIdCols = [iPid, iInd, iGen].filter(idx => idx >= 0);
  const extractPrimaryCids = cols => {
    const out = new Set();
    for (const idx of primaryIdCols) {
      const raw = cols[idx];
      if (!raw || raw === 'n/a' || raw === '..') continue;
      for (const c of expandMergedSampleIds(raw.trim())) {
        if (c.length >= 5) out.add(c);
      }
    }
    return out;
  };
  // Pass 1: collect canonical IDs that ALREADY have a clean non-embargoed published library
  // (either in AADR or in an independent pre-embargo published Poseidon/external archive).
  const publishedCleanCids = new Set(publishedExternalCids);
  const parsedRows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = lines[i].split('\t');
    const pubKeys = (cols[iPub] ?? '').split(';').map(s => s.trim()).filter(Boolean);
    const hasEmbargoed = pubKeys.some(k => embargoedBibKeys.has(k));
    const hasPreprint = pubKeys.some(k => preprintBibKeys.has(k));
    const publishedNonDescriptor = pubKeys.map(k => bib.get(k)).find(d => d && d !== AADR_DESCRIPTOR_DOI);
    const doi = publishedNonDescriptor ?? pubKeys.map(k => bib.get(k)).find(Boolean);
    const isBlockedRow = hasEmbargoed || (hasPreprint && !publishedNonDescriptor);
    parsedRows.push({ cols, doi, isBlockedRow, hasEmbargoed });
    if (!isBlockedRow && publishedNonDescriptor) {
      for (const cid of extractPrimaryCids(cols)) publishedCleanCids.add(cid);
    }
  }
  // Pass 2: always block exact embargoed/preprint AADR library sampleIds (zero embargoed AADR
  // genotypes ever enter byCid, while independent 2014-2025 Poseidon archive libraries stay intact),
  // and block canonical IDs that exist ONLY on embargoed rows (not publishedCleanCids).
  for (const { cols, doi, isBlockedRow, hasEmbargoed } of parsedRows) {
    if (isBlockedRow) {
      for (const idx of [iPid, iGen]) {
        const raw = idx >= 0 ? String(cols[idx] ?? '').trim().toLowerCase() : '';
        if (raw && raw !== 'n/a' && raw !== '..') blockedSampleIds.add(raw);
      }
      if (hasEmbargoed) {
        for (const cid of extractPrimaryCids(cols)) {
          if (!publishedCleanCids.has(cid)) blockedCids.add(cid);
        }
      }
      continue;
    }
    if (!doi) continue;
    for (const idx of [iPid, iInd]) {
      if (idx < 0 || !cols[idx]) continue;
      const cid = canonicalId(cols[idx]);
      if (cid && !doiMap.has(cid)) doiMap.set(cid, doi);
    }
  }
  return { doiMap, blockedCids, blockedSampleIds };
}

function loadAadrSnpMap(aadrJannoPath) {
  const map = new Map();
  if (!aadrJannoPath || !existsSync(aadrJannoPath)) return map;
  const lines = readFileSync(aadrJannoPath, 'utf8').split(/\r?\n/);
  if (lines.length < 2) return map;
  const hdr = lines[0].replace(/^\ufeff/, '').split('\t');
  const iPid = hdr.indexOf('Poseidon_ID');
  const iInd = hdr.indexOf('AADR_Individual_ID');
  const iSnp = hdr.indexOf('AADR_SNPs_1240k');
  if (iSnp < 0) return map;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = lines[i].split('\t');
    const snps = Number(cols[iSnp]) || 0;
    for (const idx of [iPid, iInd]) {
      if (idx < 0 || !cols[idx]) continue;
      const cid = canonicalId(cols[idx]);
      if (cid) map.set(cid, Math.max(map.get(cid) ?? -1, snps));
    }
  }
  return map;
}

function cleanTextField(v) {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveVerifiedSiteRecovery(rawCountry, rawSite, rawGroup) {
  const nc = normalizeCountryName(rawCountry).toLowerCase();
  const hay = `${rawCountry ?? ''} ${rawSite ?? ''} ${rawGroup ?? ''}`;
  for (const [re, spec] of RECOVERED_VERIFIED_SITES) {
    if (!re.test(hay)) continue;
    const specCountryLow = spec.country.toLowerCase();
    if (nc) {
      if (!countriesCompatible(nc, specCountryLow)) continue;
    } else if (spec.requireCountry) {
      const countryToken = specCountryLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_]*');
      if (!new RegExp(`(?:^|[^a-z])${countryToken}(?:$|[^a-z])`, 'i').test(hay)) continue;
    }
    return spec;
  }
  return null;
}

function normalizeCountryName(rawCountry) {
  const c = cleanTextField(rawCountry);
  return COUNTRY_NAME_FIX.get(c) ?? c;
}

function inferWorldScope(country, lat, lon, existingByCountry) {
  if (/^Kyrgyzstan\b/i.test(country)) return 'east_asia';
  if (/^(?:Turkey|Georgia|Armenia|Azerbaijan|Iraq|Syria|Lebanon|Jordan|Israel|Palestine|Egypt|Iran|Saudi Arabia|Yemen|Oman|Kuwait|Bahrain|Qatar|United Arab Emirates|Morocco|Algeria|Tunisia|Libya)\b/i.test(country)) {
    return 'mena';
  }
  if (/^(?:India|Pakistan|Sri Lanka|Nepal|Bhutan|Bangladesh|Maldives)\b/i.test(country)) return 'south_asia';
  if (/^(?:Myanmar|Thailand|Laos|Cambodia|Vietnam|Malaysia|Indonesia|Philippines|Singapore|Brunei|Timor-Leste|Papua New Guinea|Vanuatu|Fiji|Tonga|Samoa|Micronesia|Guam|Solomon Islands|French Polynesia|New Zealand|Australia)\b/i.test(country)) {
    return 'southeast_asia';
  }
  if (/^(?:China|Japan|South Korea|North Korea|Mongolia|Taiwan|Kazakhstan)\b/i.test(country)) return 'east_asia';
  if (lon < -28) return 'americas';
  const sameCountry = existingByCountry.get(country);
  if (sameCountry && sameCountry.length > 0) {
    let best = sameCountry[0];
    let bestD = Infinity;
    for (const r of sameCountry) {
      const d = Math.hypot(r.lat - lat, r.lon - lon);
      if (d < bestD) { bestD = d; best = r; }
    }
    if (best.worldScope === 'sub_saharan_africa' && lat > 22.5) return 'mena';
    return best.worldScope;
  }
  if (lat <= 22.5 && lon >= -20 && lon <= 55) return 'sub_saharan_africa';
  if (lat >= 34 && lon >= -26 && lon <= 60) return 'europe';
  return null;
}

export function prunePostUpgradeDuplicates({
  trackARows,
  trackBRows,
  rawOpenPca25Burials,
  legacyTrackABurials,
  burialById,
  cidToBurialId,
  ledger,
}) {
  let droppedOpenPca25 = 0;
  let droppedNetNew = 0;
  let droppedRecoveredGeo = 0;
  const allDroppedIds = new Set();
  for (let pass = 0; pass < 12; pass += 1) {
    const ancientNow = [...trackARows, ...trackBRows].filter(r => r.epoch !== 'modern');
    const postRec = reconcileWithLedger(ancientNow, ledger);
    const dropIds = new Set(
      postRec.changes
        .filter(c => (c.reason === 'second-name-series' && c.row.coords === null) || c.reason === 'same-person')
        .map(c => c.row.id),
    );
    if (dropIds.size === 0) break;
    for (const id of dropIds) {
      allDroppedIds.add(id);
      burialById?.delete(id);
    }
    for (const list of [trackARows, trackBRows]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (!dropIds.has(list[i].id)) continue;
        const row = list[i];
        if (list === trackBRows && row.coords !== null && row.epoch !== 'modern') {
          droppedOpenPca25 += 1;
          if (/^v4_(?:new|geo|ext)_/.test(row.id)) droppedNetNew += 1;
          if (/^v4_geo_/.test(row.id)) droppedRecoveredGeo += 1;
        }
        list.splice(i, 1);
      }
    }
    for (let i = rawOpenPca25Burials.length - 1; i >= 0; i--) {
      if (dropIds.has(rawOpenPca25Burials[i].id)) rawOpenPca25Burials.splice(i, 1);
    }
    for (let i = legacyTrackABurials.length - 1; i >= 0; i--) {
      if (dropIds.has(legacyTrackABurials[i].id)) legacyTrackABurials.splice(i, 1);
    }
  }
  if (allDroppedIds.size > 0 && cidToBurialId) {
    for (const [cid, bid] of [...cidToBurialId.entries()]) {
      if (allDroppedIds.has(bid)) cidToBurialId.delete(cid);
    }
    for (const r of trackBRows) {
      if (r.epoch === 'modern' || r.coords === null) continue;
      for (const cid of candidateCidsForBurial(r, null)) {
        if (!cidToBurialId.has(cid)) cidToBurialId.set(cid, r.id);
      }
    }
  }
  return { droppedIds: allDroppedIds, droppedOpenPca25, droppedNetNew, droppedRecoveredGeo };
}

export async function buildOpenPca25M89Shards({
  projectionsPath,
  extraProjectionPaths = [],
  basisMetaPath,
  aadrJannoPath = '',
  writeShards = false,
}) {
  const v2 = await imp('ohgeV2.js');
  const ohgeDecode = await imp('ohgeDecode.js');
  const embargoedDois = ohgeDecode.EMBARGOED_DOI_SET;
  const m89Manifest = await imp('m89Manifest.js');
  const m89Citations = await imp('m89Citations.js');
  const m89Loader = await imp('m89Loader.js');
  const yNorm = await imp('yCladeNormalizer.js');
  const pool = await imp('siteStratumPool.js');

  const knownCitations = new Map();
  for (const [doi, rec] of Object.entries(m89Citations.M89_CITATIONS)) {
    knownCitations.set(doi.toLowerCase(), [doi.toLowerCase(), rec.authors, rec.year, rec.title, rec.journal]);
  }
  for (const row of EXTRA_VERIFIED_CITATIONS) {
    const d = row[0].toLowerCase();
    if (!knownCitations.has(d)) knownCitations.set(d, [d, row[1], row[2], row[3], row[4]]);
  }

  const basisMeta = JSON.parse(readFileSync(basisMetaPath, 'utf8'));
  const allProjPaths = [projectionsPath, ...extraProjectionPaths].filter(Boolean);
  const { cids: publishedExternalCids, hasAadrArchiveRecords } = collectPublishedExternalCids(
    allProjPaths,
    knownCitations,
    embargoedDois,
  );
  if (hasAadrArchiveRecords) {
    const isJannoPath = Boolean(aadrJannoPath) && /\.janno$/i.test(aadrJannoPath);
    const aadrBibPath = isJannoPath ? aadrJannoPath.replace(/\.janno$/i, '.bib') : '';
    if (!isJannoPath || !existsSync(aadrJannoPath) || !aadrBibPath || aadrBibPath === aadrJannoPath || !existsSync(aadrBibPath)) {
      throw new RangeError(
        'Fail-closed embargo guard: aadr-archive projections require existing --aadr-janno (.janno) and sibling .bib files',
      );
    }
  }
  const aadrSnpMap = loadAadrSnpMap(aadrJannoPath);
  const { doiMap: aadrDoiMap, blockedCids, blockedSampleIds } = loadAadrDoiMap(
    aadrJannoPath,
    knownCitations,
    embargoedDois,
    publishedExternalCids,
  );
  const borders = readBorders();
  const labelPlaces = readLabelPlaces();
  const paneMeta = {
    paneScaleMode: basisMeta.paneScaleMode,
    paneBasisSha256: basisMeta.paneBasisSha256,
    paneReferencePanelId: basisMeta.paneReferencePanelId,
    paneSampleCount: basisMeta.paneSampleCount,
    basisLabel: 'open_pane_25d',
  };

  console.log(`[v4.7.0] Loading OpenPCA-25 projections from ${allProjPaths.join(', ')} ...`);
  const { byCid, byCidAll, modernCentroids, modernCentroidMeta, modernGeoGroups, totalRecords, ancientRecords, modernRecords } =
    loadProjections(allProjPaths, embargoedDois, blockedCids, blockedSampleIds);
  console.log(
    `[v4.7.0] Loaded ${totalRecords} projections (${ancientRecords} ancient, ${modernRecords} modern, ${byCid.size} canonical IDs, ${modernCentroids.size} modern pop centroids, ${modernGeoGroups.length} geocoded n>=3 modern groups)`,
  );

  // Decode existing M89 rows (filtering out any previous SitePool_ rows so rebuilds are idempotent)
  const prevDict = m89Loader.decodeM89SharedDictBytes(
    new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
  );
  const existingRows = [];
  const existingByCountry = new Map();
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, prevDict);
    for (const row of dec.pooledRows) {
      if (entry.epoch !== 'modern' && row.groupId.startsWith('SitePool_')) continue;
      if (entry.epoch !== 'modern' && hasContamOrLowCovTag(row.groupId, row.display)) {
        continue;
      }
      existingRows.push({ ...row, origTrack: entry.track });
      if (entry.epoch !== 'modern') {
        let arr = existingByCountry.get(row.country);
        if (!arr) { arr = []; existingByCountry.set(row.country, arr); }
        arr.push(row);
      }
    }
  }

  const ledger = readLedger();
  const localities = readLocalities(ledger);
  const initTwice = peopleNamedTwice(existingRows.filter(r => r.epoch !== 'modern'), ledger);
  if (initTwice.length > 0) {
    const dropDupIds = new Set();
    for (const hit of initTwice) {
      const sorted = hit.rows.slice().sort((a, b) => {
        const aNew = /^v4_(?:new|geo|ext)_/.test(a.id) ? 1 : 0;
        const bNew = /^v4_(?:new|geo|ext)_/.test(b.id) ? 1 : 0;
        return aNew - bNew || a.id.localeCompare(b.id);
      });
      for (let i = 1; i < sorted.length; i++) dropDupIds.add(sorted[i].id);
    }
    for (let i = existingRows.length - 1; i >= 0; i--) {
      if (dropDupIds.has(existingRows[i].id)) existingRows.splice(i, 1);
    }
  }
  const reconciled = reconcileWithLedger(existingRows, ledger);

  const trackARows = [];
  const trackBRows = [];
  const burialById = new Map();
  const cidToBurialId = new Map();
  const rawOpenPca25Burials = [];
  const legacyTrackABurials = [];
  const usedSampleTokens = new Set();
  const usedTrailingTokens = new Set();
  const usedTriples = new Set();
  let matchedAncientCount = 0;
  let archiveMatchedCount = 0;
  let unmatchedArchiveLowSnp = 0;
  let strandedAadrEligibleCount = 0;
  let unmatchedArchiveNonAadr = 0;
  let matchedModernCount = 0;
  let ingestedNetNewBurials = 0;
  let recoveredGeocodedBurials = 0;

  const registerRowTokens = r => {
    for (const tok of extractSampleIdTokens(r)) usedSampleTokens.add(tok);
    const tr = extractTrailingSampleToken(r.groupId);
    if (tr) {
      usedTrailingTokens.add(tr);
      usedTrailingTokens.add(`${r.country.toLowerCase()}:${tr}`);
    }
    usedTriples.add(`${r.country.toLowerCase()}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`);
  };

  const seenExistingModern = new Set();
  const seenUpgradedProjIds = new Map();
  // Process existing track_b rows before legacy track_a rows so already-native OpenPCA-25 burials
  // always retain ownership when a legacy Track A duplicate resolves to the same projection.
  const orderedExistingRows = existingRows.slice().sort((a, b) => {
    const ta = a.origTrack === 'track_b' ? 0 : 1;
    const tb = b.origTrack === 'track_b' ? 0 : 1;
    return ta - tb;
  });
  for (const row of orderedExistingRows) {
    const { origTrack, ...cleanRow } = row;
    if (cleanRow.epoch === 'modern') {
      const mDupKey = `${normPopKey(cleanRow.country)}|${normPopKey(cleanRow.groupId)}|${cleanRow.site.toLowerCase()}|${cleanRow.lat}|${cleanRow.lon}|${cleanRow.n}|${cleanRow.primaryDoi}`;
      if (seenExistingModern.has(mDupKey)) continue;
      seenExistingModern.add(mDupKey);
      const ck = normPopKey(normalizeCountryName(cleanRow.country).replace(/\s*\([^)]*\)/g, ''));
      const k1 = normPopKey(cleanRow.groupId);
      const siteBase = normPopKey(String(cleanRow.site ?? '').split('(')[0]);
      // Strict country- or same-worldScope exact groupId matching (never strips _o/-o outliers, never uses bare kSite)
      const isOutlierModern = /(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])/.test(cleanRow.groupId);
      const candidateModernKeys = [];
      if (ck && k1) candidateModernKeys.push(`c:${ck}|${k1}`);
      if (!isOutlierModern && ck && k1 && siteBase && siteBase !== ck && !k1.endsWith(`_${siteBase}`)) {
        candidateModernKeys.push(`c:${ck}|${k1}_${siteBase}`);
      }
      if (k1) candidateModernKeys.push(`s:${cleanRow.worldScope}|${k1}`);
      let matchedModernKey = '';
      let mc = null;
      for (const mk of candidateModernKeys) {
        const hit = modernCentroids.get(mk);
        if (hit) {
          matchedModernKey = mk;
          mc = hit;
          break;
        }
      }
      if (!mc && !isOutlierModern && origTrack === 'track_b' && cleanRow.coords !== null) {
        mc = cleanRow.coords;
      }
      if (mc) {
        matchedModernCount += 1;
        const mMeta = matchedModernKey ? modernCentroidMeta.get(matchedModernKey) : undefined;
        const mDoi = mMeta?.primaryDoi && knownCitations.has(mMeta.primaryDoi) ? mMeta.primaryDoi : cleanRow.primaryDoi;
        const mDois = mMeta?.primaryDoi && knownCitations.has(mMeta.primaryDoi)
          ? [...new Set([mDoi, ...(cleanRow.dois ?? [])])].sort()
          : cleanRow.dois;
        // Strictest-license union across averaged projection constituents and retained cleanRow provenance (CC-BY-4.0 > MIT > CC0-1.0)
        const spdxCandidates = [cleanRow.spdx, mMeta?.spdx].filter(Boolean);
        const mSpdx = spdxCandidates.includes('CC-BY-4.0')
          ? 'CC-BY-4.0'
          : spdxCandidates.includes('MIT')
            ? 'MIT'
            : (cleanRow.spdx ?? 'CC0-1.0');
        trackBRows.push({ ...cleanRow, primaryDoi: mDoi, dois: mDois, spdx: mSpdx, coords: mc });
      } else if (origTrack === 'track_a' && cleanRow.coords !== null) {
        trackARows.push(cleanRow);
      } else {
        trackBRows.push({ ...cleanRow, coords: null });
      }
      continue;
    }

    registerRowTokens(cleanRow);
    // Ancient named burial (n === 1)
    const person = reconciled.personByPin.get(row) ?? null;
    if (person) archiveMatchedCount += 1;
    const { authoritative: authCids, fallback: fbCids } = candidateCidTiersForBurial(cleanRow, person);
    const cids = [...authCids, ...fbCids];
    const rowCountryLow = normalizeCountryName(cleanRow.country).toLowerCase();
    const maxDateDiff = cleanRow.epoch === 'prehistoric' ? 3000 : 1000;
    const getCandYr = cand => {
      const candDm = String(cand.dateMedian ?? '').trim();
      const candDs = String(cand.dateStart ?? '').trim();
      const candDe = String(cand.dateStop ?? '').trim();
      return candDm && Number.isFinite(Number(candDm))
        ? Number(candDm)
        : candDs && candDe && Number.isFinite(Number(candDs)) && Number.isFinite(Number(candDe))
          ? 0.5 * (Number(candDs) + Number(candDe))
          : Number.NaN;
    };
    let bestProj = null;
    const isAuthDateOk = (cand, candYr) => {
      if (!Number.isFinite(candYr)) return true;
      if (Math.abs(candYr - cleanRow.dateMeanCe) <= 2000) return true;
      if (person !== null) {
        if (
          cleanRow.epoch === 'prehistoric' &&
          candYr < cleanRow.dateMeanCe &&
          Math.abs(candYr + 1950 - cleanRow.dateMeanCe) <= 250
        ) {
          return true;
        }
        // Only allow a .janno BCE/CE sign-flip offset when the projection resolves to the exact same primary study DOI
        const candDoi =
          String(cand.primaryDoi ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase() ||
          PACKAGE_VERIFIED_DOI.get(cand.package) ||
          '';
        if (candDoi && candDoi === cleanRow.primaryDoi && Math.abs(-candYr - cleanRow.dateMeanCe) <= 500) {
          return true;
        }
      }
      return false;
    };
    for (const cid of authCids) {
      if (blockedCids.has(cid)) continue;
      const cands = byCidAll.has(cid) ? [...byCidAll.get(cid).values()] : (byCid.has(cid) ? [byCid.get(cid)] : []);
      for (const cand of cands) {
        const candC = normalizeCountryName(cand.country).toLowerCase();
        const isBlankC = !candC || candC === '..' || candC === 'n/a' || candC === 'unknown';
        const candYr = getCandYr(cand);
        if (isBlankC) {
          const candDoi =
            String(cand.primaryDoi ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase() ||
            PACKAGE_VERIFIED_DOI.get(cand.package) ||
            '';
          if (
            person === null ||
            !candDoi ||
            candDoi !== cleanRow.primaryDoi ||
            !Number.isFinite(candYr) ||
            Math.abs(candYr - cleanRow.dateMeanCe) > 250
          ) {
            continue;
          }
        } else if (!countriesCompatible(candC, rowCountryLow)) {
          continue;
        }
        if (!isAuthDateOk(cand, candYr)) continue;
        if (isHigherCuratedSnpProjection(cand, bestProj)) {
          bestProj = cand;
        }
      }
    }
    if (!bestProj) {
      for (const cid of fbCids) {
        if (blockedCids.has(cid)) continue;
        const cands = byCidAll.has(cid) ? [...byCidAll.get(cid).values()] : (byCid.has(cid) ? [byCid.get(cid)] : []);
        for (const cand of cands) {
          // Enforce strict non-blank country + temporal agreement on fallback suffix matches so short IDs never cross-wire
          const candC = normalizeCountryName(cand.country).toLowerCase();
          if (!candC || candC === '..' || candC === 'n/a' || candC === 'unknown') continue;
          if (!countriesCompatible(candC, rowCountryLow)) continue;
          const candYr = getCandYr(cand);
          if (Number.isFinite(candYr) && Math.abs(candYr - cleanRow.dateMeanCe) > maxDateDiff) continue;
          // For 2-character fallback CIDs, also require spatial proximity (<= 50 km) or matching site base
          // so short grave/burial codes can never cross-wire distinct archaeological sites.
          if (cid.length <= 2) {
            const pLat = Number(cand.lat);
            const pLon = Number(cand.lon);
            const hasCandGeo = String(cand.lat ?? '').trim() !== '' && String(cand.lon ?? '').trim() !== '' && Number.isFinite(pLat) && Number.isFinite(pLon) && !(pLat === 0 && pLon === 0);
            if (hasCandGeo) {
              if (pool.haversineDistanceKm(cleanRow.lat, cleanRow.lon, pLat, pLon) > 50) continue;
            } else {
              const sameNonPlaceholderSite =
                !isPlaceholderSite(cleanRow) &&
                !isPlaceholderSite({ site: cand.site, country: cand.country || cleanRow.country, groupId: cleanRow.groupId }) &&
                normSiteBase(cand.site) &&
                normSiteBase(cand.site) === normSiteBase(cleanRow.site);
              if (!sameNonPlaceholderSite) continue;
            }
          }
          if (isHigherCuratedSnpProjection(cand, bestProj)) {
            bestProj = cand;
          }
        }
      }
    }

    if (bestProj) {
      // Collapse duplicate legacy/Track-B rows resolving to the exact same OpenPCA-25 burial;
      // if a distinct site/date collides on a projection key, decline the upgrade instead of dropping the row.
      const projKey = `${bestProj.archive}|${bestProj.package}|${bestProj.sampleId}`;
      if (seenUpgradedProjIds.has(projKey)) {
        const prev = seenUpgradedProjIds.get(projKey);
        const sameBurial =
          expandMergedSampleIds(bestProj.sampleId).size > 1 ||
          (countriesCompatible(prev.country, rowCountryLow) &&
            Math.hypot(prev.lat - cleanRow.lat, prev.lon - cleanRow.lon) <= 0.25 &&
            Math.abs(prev.dateMeanCe - cleanRow.dateMeanCe) <= 250);
        if (sameBurial) continue;
        bestProj = null;
      } else {
        seenUpgradedProjIds.set(projKey, {
          country: rowCountryLow,
          lat: cleanRow.lat,
          lon: cleanRow.lon,
          dateMeanCe: cleanRow.dateMeanCe,
        });
      }
    }

    if (bestProj) {
      const projDoi = String(bestProj.primaryDoi ?? '').trim().toLowerCase();
      // Published White et al. (2021) Biology Table 1 (10.3390/biology10121324, PMC8698332): B2_B1 yielded 0.0002x coverage (5,140 reads)
      // and was removed by the authors; upstream AADR v66.p1 B2_B1.SG carries 106k SNPs of European contamination (d=0.33 from Kazakh).
      const isWhite2021ContamExcluded =
        (projDoi === '10.3390/biology10121324' || cleanRow.primaryDoi === '10.3390/biology10121324') &&
        /^b2[_-]?b1(?:\.[a-z]+)*$/i.test(String(bestProj.sampleId ?? '').trim());
      if (isWhite2021ContamExcluded) {
        bestProj = null;
      }
    }

    if (bestProj) {
      const projDoi = String(bestProj.primaryDoi ?? '').trim().toLowerCase();
      // Published O'Sullivan et al. (2026) PMC13576218 Methods §Contamination exclusions (28.19% nuclear / unconverged contamMix)
      const isOSullivanContamExcluded =
        projDoi === '10.1186/s13059-026-04277-7' &&
        /^(?:prk003_ss|eu2002_ss|hak001|kr1002)$/i.test(String(bestProj.sampleId ?? '').trim());
      // Roca-Rada et al. (2025) Genome Biology: PT_22179 & PT_22183 (Castelo de Abrantes 19th-c) are Napoleon's French occupation army soldiers (non-local military migrants)
      const isNapoleonicOccupationSoldier =
        (projDoi === '10.1186/s13059-025-03707-2' || cleanRow.primaryDoi === '10.1186/s13059-025-03707-2') &&
        /(?:^|[_-])pt[_-]?221(?:79|83)(?:$|[._-])/i.test(`${bestProj.sampleId ?? ''} ${cleanRow.groupId ?? ''}`);
      matchedAncientCount += 1;
      const genuineOutlier =
        Boolean(cleanRow.isOutlier) ||
        Boolean(bestProj.isOutlier) ||
        isNapoleonicOccupationSoldier ||
        isGenuineOutlierLabel(cleanRow.groupId, cleanRow.display, cleanRow.site, cleanRow.epoch, cleanRow.dateMeanCe) ||
        isGenuineOutlierLabel(String(bestProj.groupName ?? ''), '', cleanRow.site, cleanRow.epoch, cleanRow.dateMeanCe);
      let minC14 = cleanRow.cal14cMinCe;
      let maxC14 = cleanRow.cal14cMaxCe;
      if (String(bestProj.dateStart ?? '').trim() && String(bestProj.dateStop ?? '').trim()) {
        const ds = Math.round(Number(bestProj.dateStart));
        const de = Math.round(Number(bestProj.dateStop));
        if (
          Number.isFinite(ds) &&
          Number.isFinite(de) &&
          ds <= cleanRow.dateMeanCe &&
          cleanRow.dateMeanCe <= de &&
          de - ds < maxC14 - minC14
        ) {
          minC14 = ds;
          maxC14 = de;
        }
      }
      const useProjProv = V440_EXTERNAL_ARCHIVES.has(bestProj.archive) && projDoi && knownCitations.has(projDoi);
      const upgradedDois = useProjProv ? [...new Set([projDoi, ...(cleanRow.dois ?? [])])].sort() : cleanRow.dois;
      const upgradedSpdx = strictestSpdx(cleanRow.spdx, archiveSpdx(bestProj.archive));
      // Harmonize non-ledger-pinned v4.4.0 external study coordinates (e.g., O'Sullivan inland/coastal Finland, Gill Koken)
      // up to 250 km within the same country so placeholder regional-capital rows relocate cleanly to their published sites.
      let upgradedLat = cleanRow.lat;
      let upgradedLon = cleanRow.lon;
      let upgradedSite = cleanRow.site;
      const alreadyUpgradedExt = origTrack === 'track_b' && cleanRow.coords !== null && (cleanRow.dois ?? []).includes(projDoi);
      if (useProjProv && !alreadyUpgradedExt && !person) {
        const reloc = resolveGuardedRelocation(cleanRow, bestProj, {
          borders,
          labelPlaces,
          localities,
          haversineDistanceKm: pool.haversineDistanceKm,
        });
        upgradedLat = reloc.lat;
        upgradedLon = reloc.lon;
        upgradedSite = reloc.site;
      }
      const isDiasporaEnclave =
        Boolean(cleanRow.isMinorityDiasporaEnclave) ||
        DIASPORA_ENCLAVE_LABEL_RE.test(`${cleanRow.groupId} ${cleanRow.display} ${upgradedSite} ${bestProj.groupName ?? ''}`);
      const upgraded = {
        ...cleanRow,
        site: upgradedSite,
        lat: upgradedLat,
        lon: upgradedLon,
        cal14cMinCe: minC14,
        cal14cMaxCe: maxC14,
        isOutlier: genuineOutlier || isOSullivanContamExcluded,
        isMinorityDiasporaEnclave: isDiasporaEnclave,
        dois: upgradedDois,
        spdx: upgradedSpdx,
        coords: bestProj.coords,
        excludeFromKde: true,
      };
      trackBRows.push(upgraded);
      burialById.set(upgraded.id, upgraded);
      for (const cid of expandMergedSampleIds(bestProj.sampleId)) {
        if (!cidToBurialId.has(cid)) cidToBurialId.set(cid, upgraded.id);
      }
      for (const cid of bestProj.canonicalIds ?? []) {
        for (const ec of expandMergedSampleIds(cid)) {
          if (!cidToBurialId.has(ec)) cidToBurialId.set(ec, upgraded.id);
        }
      }
      if (!isOSullivanContamExcluded) {
        const effectiveSnpCount = bestProj.lowCoverageFlag
          ? Math.min(bestProj.snpCount, 49_999)
          : bestProj.snpCount;
        rawOpenPca25Burials.push({
          id: upgraded.id,
          display: upgraded.display,
          epoch: upgraded.epoch,
          worldScope: upgraded.worldScope,
          country: upgraded.country,
          site: upgraded.site,
          groupId: upgraded.groupId,
          lat: upgraded.lat,
          lon: upgraded.lon,
          dateMeanCe: upgraded.dateMeanCe,
          cal14cMinCe: upgraded.cal14cMinCe,
          cal14cMaxCe: upgraded.cal14cMaxCe,
          coords: upgraded.coords,
          snpCount: effectiveSnpCount,
          isLegacyTrackA: false,
          alphaLsq: bestProj.alphaLsq,
          mtContaminationPct: bestProj.mtContaminationPct,
          chrXContaminationPct: bestProj.chrXContaminationPct,
          cultureTag: upgraded.m68Subgroup ?? upgraded.m26Horizon ?? null,
          rawKinshipEdges: bestProj.kinshipEdges ?? [],
          isOutlier: upgraded.isOutlier,
          isMinorityDiasporaEnclave: upgraded.isMinorityDiasporaEnclave,
          primaryDoi: upgraded.primaryDoi,
          dois: upgraded.dois,
        });
      }
    } else {
      if (person) {
        let maxAadrSnps = -1;
        for (const cid of cids) {
          if (aadrSnpMap.has(cid)) maxAadrSnps = Math.max(maxAadrSnps, aadrSnpMap.get(cid));
        }
        if (maxAadrSnps >= 30_000) strandedAadrEligibleCount += 1;
        else if (maxAadrSnps >= 0) unmatchedArchiveLowSnp += 1;
        else unmatchedArchiveNonAadr += 1;
      }
      const isDiasporaEnclave =
        Boolean(cleanRow.isMinorityDiasporaEnclave) ||
        DIASPORA_ENCLAVE_LABEL_RE.test(`${cleanRow.groupId} ${cleanRow.display} ${cleanRow.site}`);
      if (origTrack === 'track_a' && cleanRow.coords !== null) {
        const isMoonIjRemove =
          cleanRow.primaryDoi === '10.1126/sciadv.ady8614' &&
          /(?:^|_)(?:imd039|joy011|joy012|joy018|joy073|joy076|joy078)(?:$|_)/i.test(cleanRow.groupId);
        const genuineOutlier =
          isMoonIjRemove ||
          isGenuineOutlierLabel(cleanRow.groupId, cleanRow.display, cleanRow.site, cleanRow.epoch, cleanRow.dateMeanCe);
        const legacy = {
          ...cleanRow,
          isOutlier: genuineOutlier,
          isMinorityDiasporaEnclave: isDiasporaEnclave,
          excludeFromKde: true,
        };
        trackARows.push(legacy);
        burialById.set(legacy.id, legacy);
        if (!isMoonIjRemove) {
          legacyTrackABurials.push({
            id: legacy.id,
            display: legacy.display,
            epoch: legacy.epoch,
            worldScope: legacy.worldScope,
            country: legacy.country,
            site: legacy.site,
            groupId: legacy.groupId,
            lat: legacy.lat,
            lon: legacy.lon,
            dateMeanCe: legacy.dateMeanCe,
            cal14cMinCe: legacy.cal14cMinCe,
            cal14cMaxCe: legacy.cal14cMaxCe,
            coords: legacy.coords,
            snpCount: null,
            isLegacyTrackA: true,
            cultureTag: legacy.m68Subgroup ?? legacy.m26Horizon ?? null,
            isOutlier: legacy.isOutlier,
            isMinorityDiasporaEnclave: legacy.isMinorityDiasporaEnclave,
            primaryDoi: legacy.primaryDoi,
            dois: legacy.dois,
          });
        }
      } else {
        if (
          cleanRow.primaryDoi === '10.1186/s13059-026-04277-7' &&
          /(?:^|_)hak001$/i.test(cleanRow.groupId)
        ) {
          continue;
        }
        const genuineOutlier = isGenuineOutlierLabel(cleanRow.groupId, cleanRow.display, cleanRow.site, cleanRow.epoch, cleanRow.dateMeanCe);
        trackBRows.push({
          ...cleanRow,
          isOutlier: genuineOutlier,
          isMinorityDiasporaEnclave: isDiasporaEnclave,
          coords: null,
          excludeFromKde: true,
        });
      }
    }
  }

  // Ingest verified net-new external n >= 3 modern OpenPCA-25 reference cohorts that do not overlap
  // any existing Track A or Track B modern (country, groupId) key or Track B (country, DOI) cohort.
  const stripModCountry = c => normPopKey(normalizeCountryName(c).replace(/\s*\([^)]*\)/g, ''));
  const existingModernKeys = new Set();
  const existingModernTrackBCountryDois = new Set();
  for (const r of [...trackARows, ...trackBRows]) {
    if (r.epoch !== 'modern') continue;
    const ck = stripModCountry(r.country);
    const gk = normPopKey(r.groupId);
    if (ck && gk) existingModernKeys.add(`${ck}|${gk}`);
  }
  for (const r of trackBRows) {
    if (r.epoch !== 'modern') continue;
    const ck = stripModCountry(r.country);
    if (!ck) continue;
    for (const d of r.dois ?? [r.primaryDoi]) {
      if (d) existingModernTrackBCountryDois.add(`${ck}|${String(d).toLowerCase()}`);
    }
  }
  const admittedModern = selectAdmittedModernGeoGroups(modernGeoGroups, {
    existingModernKeys,
    existingModernTrackBCountryDois,
    knownCitations,
    embargoedDois,
    existingByCountry,
    borders,
    dedupeLeadingCountryPrefix: yNorm.dedupeLeadingCountryPrefix,
  });
  for (const modRow of admittedModern) {
    existingModernKeys.add(`${stripModCountry(modRow.country)}|${normPopKey(modRow.groupId)}`);
    trackBRows.push(modRow);
    matchedModernCount += 1;
  }

  // Harvest clean, verified, non-duplicate, DOI-cited net-new OpenPCA-25 burials from archive ledger
  // (including exact published coordinate recovery for un-geocoded AADR/Poseidon sites).
  const matchedLedgerPeople = new Set(reconciled.personByPin.values());
  const netNewCandidates = [];
  let newSeq = 0;

  for (const person of ledger) {
    if (matchedLedgerPeople.has(person) || person.dateDoubt) continue;
    let bestProj = null;
    for (const rawId of person.ids) {
      const c = canonicalId(rawId);
      if (!c) continue;
      if (cidToBurialId.has(c) || blockedCids.has(c)) { bestProj = null; break; }
      const cands = byCidAll.has(c) ? [...byCidAll.get(c).values()] : (byCid.has(c) ? [byCid.get(c)] : []);
      for (const cand of cands) {
        if (Number.isFinite(person.lat) && Number.isFinite(person.lon) && !(person.lat === 0 && person.lon === 0)) {
          const cla = Number(cand.lat);
          const clo = Number(cand.lon);
          if (String(cand.lat ?? '').trim() && Number.isFinite(cla) && Number.isFinite(clo) && Math.hypot(cla - person.lat, clo - person.lon) > 5.0) {
            continue;
          }
        }
        if (isBetterProjection(cand, bestProj)) bestProj = cand;
      }
    }
    if (!bestProj) continue;
    if (bestProj.snpCount < 15_000 || bestProj.alphaLsq < 0.94) continue;
    if (!VALID_AADR_ASSESS.has(String(bestProj.assessment ?? '').trim().toLowerCase())) continue;
    if (!Array.isArray(bestProj.coords) || bestProj.coords.length !== 25) continue;
    if (
      NON_MODERN_HUMAN_OR_IGNORE_RE.test(bestProj.groupName ?? '') ||
      hasContamOrLowCovTag(bestProj.groupName)
    ) {
      continue;
    }

    // Resolve verified DOI present in M89_CITATIONS + EXTRA_VERIFIED_CITATIONS (zero unverified/preprint/orphan DOIs)
    const primaryDoi = person.dois.find(d => d !== '10.1038/s41597-024-03031-7' && knownCitations.has(d) && !embargoedDois.has(d) && !PREPRINT_DOI_RE.test(d))
      ?? person.dois.find(d => knownCitations.has(d) && !embargoedDois.has(d) && !PREPRINT_DOI_RE.test(d));
    if (!primaryDoi) continue;

    // Resolve coordinates (ledger first, else verified published site recovery)
    let lat = person.lat;
    let lon = person.lon;
    let country = normalizeCountryName(bestProj.country);
    let site = cleanTextField(bestProj.site || person.place || country);
    let worldScope = null;
    let recovered = false;

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
      const recSite = resolveVerifiedSiteRecovery(country, bestProj.site, bestProj.groupName);
      if (!recSite) continue;
      lat = recSite.lat;
      lon = recSite.lon;
      country = recSite.country;
      site = recSite.site;
      worldScope = recSite.worldScope;
      recovered = true;
    }
    if (!isValidCountryName(country)) continue;
    if (!worldScope) worldScope = inferWorldScope(country, lat, lon, existingByCountry);
    if (!worldScope || !REGIONAL_SCOPES.includes(worldScope)) continue;
    if (country === 'Morocco' && lat > 35.9 && lon > -5.6 && lon < -1.0) continue;
    if (worldScope === 'sub_saharan_africa' && lat > 22.5) continue;

    const dateWin = resolveBurialDateWindow(person, bestProj);
    if (!dateWin || !Number.isFinite(dateWin.dateMeanCe) || dateWin.dateMeanCe > 1850) continue;
    const { dateMeanCe, cal14cMinCe, cal14cMaxCe } = dateWin;
    const epoch = epochOf(dateMeanCe);
    if (!epoch || !ANCIENT_EPOCHS.includes(epoch)) continue;
    if (epoch !== 'prehistoric' && cal14cMaxCe - cal14cMinCe > 5000) continue;

    const cleanSite = cleanTextField(site.split('(')[0]).replace(/_+$/, '').slice(0, 72) || country;
    if (cleanSite.length <= 3) continue;
    const sampleCode = cleanTextField(bestProj.sampleId)
      .replace(/\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA)\b.*$/i, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!isValidBurialSampleCode(sampleCode)) continue;
    const baseGroup = cleanTextField(bestProj.groupName || `${country}_${epoch}`)
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56);
    if (/^(?:ND|NA|NONE|UNKNOWN)$/i.test(baseGroup)) continue;
    const groupId = formatBurialGroupId(baseGroup, sampleCode);

    const rawDisp = cleanSite === country ? `${country} ${groupId}` : `${country} ${cleanSite} ${groupId}`;
    const display = yNorm.dedupeLeadingCountryPrefix(rawDisp, country);
    const isOutlier =
      Boolean(bestProj.isOutlier) ||
      isGenuineOutlierLabel(groupId, display, cleanSite, epoch, dateMeanCe) ||
      isGenuineOutlierLabel(String(bestProj.groupName ?? ''), '', cleanSite, epoch, dateMeanCe);

    // Optional normalized Y-DNA / mtDNA
    let ySubcladeShares;
    const sex = String(bestProj.sex ?? '').trim().toUpperCase();
    if (sex !== 'F' && bestProj.yHaplogroup && !/^(?:n\/a|\.\.|na|none|unknown|)$/i.test(bestProj.yHaplogroup.trim())) {
      ySubcladeShares = yNorm.normalizeYSubcladeShares({ [bestProj.yHaplogroup.trim()]: 1.0 }, {
        worldScope,
        epoch,
        n: 1,
        clearModernSingleCladeSpike: false,
      });
    }
    let mtSubcladeShares;
    const rawMt = cleanTextField(bestProj.mtHaplogroup);
    if (rawMt && VALID_MT_CLADE_RE.test(rawMt) && !BANNED_MT_TOKEN_RE.test(rawMt)) {
      mtSubcladeShares = { [rawMt]: 1.0 };
    }

    newSeq += 1;
    const candRow = {
      id: `v4_new_${String(newSeq).padStart(5, '0')}`,
      display,
      epoch,
      worldScope,
      country,
      site: cleanSite,
      groupId,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      n: 1,
      effectiveN: 1,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      isOutlier,
      excludeFromKde: true,
      isMinorityDiasporaEnclave: DIASPORA_ENCLAVE_LABEL_RE.test(`${groupId} ${display} ${cleanSite} ${bestProj.groupName ?? ''}`),
      primaryDoi,
      dois: [primaryDoi],
      spdx: archiveSpdx(bestProj.archive),
      ...(ySubcladeShares ? { ySubcladeShares } : {}),
      ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
      m26Horizon: null,
      m68Subgroup: null,
      coords: bestProj.coords,
    };

    // Fail-closed archaeogenetics pre-flight guards on every net-new candidate
    if (placeProblems(candRow, borders).length > 0) continue;
    if (isInventedDate(candRow, person) || isMisdated(candRow)) continue;
    const triple = `${candRow.country.toLowerCase()}|${candRow.site.toLowerCase()}|${candRow.groupId.toLowerCase()}`;
    if (usedTriples.has(triple)) continue;
    const toks = extractSampleIdTokens(candRow);
    if ([...toks].some(t => usedSampleTokens.has(t))) continue;
    const tr = extractTrailingSampleToken(candRow.groupId);
    if (tr && (usedTrailingTokens.has(tr) || usedTrailingTokens.has(`${candRow.country.toLowerCase()}:${tr}`))) continue;

    netNewCandidates.push({ candRow, person, bestProj, recovered, allCids: [...person.ids.map(canonicalId), ...(bestProj.canonicalIds ?? [])].filter(Boolean) });
  }

  // Also collect verified un-geocoded AADR / Poseidon burials whose .janno lat/lon was blank
  // (skipped by ledger builder) using exact published archaeological site coordinates.
  const seenRecoveredSids = new Set();
  for (const cand of byCid.values()) {
    if (String(cand.dateType ?? '').toLowerCase() === 'modern') continue;
    if (cand.archive === 'metu-zenodo-2026') continue;
    if (seenRecoveredSids.has(cand.sampleId)) continue;
    seenRecoveredSids.add(cand.sampleId);
    const la = Number(cand.lat);
    const lo = Number(cand.lon);
    const hasGeo = String(cand.lat ?? '').trim() !== '' && String(cand.lon ?? '').trim() !== '' && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0);
    if (hasGeo) continue;
    if (
      typeof cand.snpCount !== 'number' ||
      !Number.isFinite(cand.snpCount) ||
      cand.snpCount < 15_000 ||
      typeof cand.alphaLsq !== 'number' ||
      !Number.isFinite(cand.alphaLsq) ||
      cand.alphaLsq < 0.94
    ) {
      continue;
    }
    if (!VALID_AADR_ASSESS.has(String(cand.assessment ?? '').trim().toLowerCase())) continue;
    if (!isValidOpenPca25Coords(cand.coords)) {
      continue;
    }
    const allCids = [canonicalId(cand.sampleId), ...(cand.canonicalIds ?? [])].filter(Boolean);
    if (allCids.some(c => cidToBurialId.has(c) || blockedCids.has(c))) continue;
    if (
      NON_MODERN_HUMAN_OR_IGNORE_RE.test(cand.groupName ?? '') ||
      hasContamOrLowCovTag(cand.groupName)
    ) {
      continue;
    }

    const recSite = resolveVerifiedSiteRecovery(cand.country, cand.site, cand.groupName);
    if (!recSite) continue;
    const hasDs2 = String(cand.dateStart ?? '').trim() !== '';
    const hasDe2 = String(cand.dateStop ?? '').trim() !== '';
    const ds = hasDs2 ? Number(cand.dateStart) : Number.NaN;
    const de = hasDe2 ? Number(cand.dateStop) : Number.NaN;
    const hasDm2 = String(cand.dateMedian ?? '').trim() !== '' && Number.isFinite(Number(cand.dateMedian));
    const rawDate2 = hasDm2 ? Number(cand.dateMedian) : Number.isFinite(ds) && Number.isFinite(de) ? 0.5 * (ds + de) : Number.NaN;
    const dateMeanCe = Math.round(rawDate2);
    if (!Number.isFinite(dateMeanCe) || dateMeanCe > 1850) continue;
    const epoch = epochOf(dateMeanCe);
    if (!epoch || !ANCIENT_EPOCHS.includes(epoch)) continue;
    if (!Number.isFinite(ds) || !Number.isFinite(de)) {
      continue;
    }
    const cal14cMinCe = Math.round(Math.min(ds, dateMeanCe));
    const cal14cMaxCe = Math.round(Math.max(de, dateMeanCe));
    if (epoch !== 'prehistoric' && cal14cMaxCe - cal14cMinCe > 1000) continue;

    const rawCandDoi = String(cand.primaryDoi ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
    const mappedCandDoi = rawCandDoi ? (PREPRINT_TO_PUBLISHED_DOI.get(rawCandDoi) ?? rawCandDoi) : '';
    if (mappedCandDoi && (embargoedDois.has(mappedCandDoi) || PREPRINT_DOI_RE.test(mappedCandDoi))) continue;
    const primaryDoi =
      mappedCandDoi ||
      allCids.map(c => aadrDoiMap.get(c)).find(Boolean) ||
      PACKAGE_VERIFIED_DOI.get(cand.package) ||
      AADR_DESCRIPTOR_DOI;
    if (!knownCitations.has(primaryDoi) || embargoedDois.has(primaryDoi) || PREPRINT_DOI_RE.test(primaryDoi)) continue;

    const sampleCode = cleanTextField(cand.sampleId)
      .replace(/\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA)\b.*$/i, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!isValidBurialSampleCode(sampleCode)) continue;
    const baseGroup = cleanTextField(cand.groupName || `${recSite.country}_${epoch}`)
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56);
    const groupId = formatBurialGroupId(baseGroup, sampleCode);
    const rawDisp = `${recSite.country} ${recSite.site} ${groupId}`;
    const display = yNorm.dedupeLeadingCountryPrefix(rawDisp, recSite.country);
    const isOutlier =
      Boolean(cand.isOutlier) ||
      isGenuineOutlierLabel(groupId, display, recSite.site, epoch, dateMeanCe) ||
      isGenuineOutlierLabel(String(cand.groupName ?? ''), '', recSite.site, epoch, dateMeanCe);

    let ySubcladeShares;
    if (String(cand.sex ?? '').trim().toUpperCase() !== 'F' && cand.yHaplogroup && !/^(?:n\/a|\.\.|na|none|unknown|)$/i.test(cand.yHaplogroup.trim())) {
      ySubcladeShares = yNorm.normalizeYSubcladeShares({ [cand.yHaplogroup.trim()]: 1.0 }, {
        worldScope: recSite.worldScope,
        epoch,
        n: 1,
        clearModernSingleCladeSpike: false,
      });
    }
    let mtSubcladeShares;
    const rawMt = cleanTextField(cand.mtHaplogroup);
    if (rawMt && VALID_MT_CLADE_RE.test(rawMt) && !BANNED_MT_TOKEN_RE.test(rawMt)) {
      mtSubcladeShares = { [rawMt]: 1.0 };
    }

    newSeq += 1;
    const candRow = {
      id: `v4_geo_${String(newSeq).padStart(5, '0')}`,
      display,
      epoch,
      worldScope: recSite.worldScope,
      country: recSite.country,
      site: recSite.site,
      groupId,
      lat: Number(recSite.lat.toFixed(4)),
      lon: Number(recSite.lon.toFixed(4)),
      n: 1,
      effectiveN: 1,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      isOutlier,
      excludeFromKde: true,
      isMinorityDiasporaEnclave: DIASPORA_ENCLAVE_LABEL_RE.test(`${groupId} ${display} ${recSite.site} ${cand.groupName ?? ''}`),
      primaryDoi,
      dois: [primaryDoi],
      spdx: archiveSpdx(cand.archive),
      ...(ySubcladeShares ? { ySubcladeShares } : {}),
      ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
      m26Horizon: null,
      m68Subgroup: null,
      coords: cand.coords,
    };

    if (!namesBurial(candRow)) continue;
    if (placeProblems(candRow, borders).length > 0) continue;
    if (isInventedDate(candRow, null) || isMisdated(candRow)) continue;
    const triple = `${candRow.country.toLowerCase()}|${candRow.site.toLowerCase()}|${candRow.groupId.toLowerCase()}`;
    if (usedTriples.has(triple)) continue;
    const toks = extractSampleIdTokens(candRow);
    if ([...toks].some(t => usedSampleTokens.has(t))) continue;
    const tr = extractTrailingSampleToken(candRow.groupId);
    if (tr && (usedTrailingTokens.has(tr) || usedTrailingTokens.has(`${candRow.country.toLowerCase()}:${tr}`))) continue;

    netNewCandidates.push({ candRow, person: null, bestProj: cand, recovered: true, allCids });
  }

  // Also collect clean, verified, non-duplicate external & archive primary-source projections (METU Nov 2026,
  // Poseidon 2026 PRs, uningested verified Community/Minotaur/AADR packages, and v4.4.0/v4.5.0 CC0/CC-BY/MIT
  // Zenodo/Dryad/GitHub studies) carrying explicit Crossref-verified non-embargoed non-preprint DOIs,
  // >= 30k SNPs, alpha >= 0.985, and valid land coordinates.
  const seenExternalSids = new Set();
  for (const cand of byCid.values()) {
    if (cand.archive === 'aadr-ho-modern') {
      continue;
    }
    if (String(cand.dateType ?? '').toLowerCase() === 'modern') continue;
    if (seenExternalSids.has(cand.sampleId)) continue;
    seenExternalSids.add(cand.sampleId);
    if (
      typeof cand.snpCount !== 'number' ||
      !Number.isFinite(cand.snpCount) ||
      cand.snpCount < 15_000 ||
      typeof cand.alphaLsq !== 'number' ||
      !Number.isFinite(cand.alphaLsq) ||
      cand.alphaLsq < 0.94
    ) {
      continue;
    }
    if (!VALID_AADR_ASSESS.has(String(cand.assessment ?? '').trim().toLowerCase())) continue;
    if (!isValidOpenPca25Coords(cand.coords)) {
      continue;
    }
    const allCids = [
      ...new Set([
        ...expandMergedSampleIds(cand.sampleId),
        ...(cand.canonicalIds ?? []).flatMap(c => [...expandMergedSampleIds(c)]),
      ]),
    ];
    if (allCids.some(c => cidToBurialId.has(c) || blockedCids.has(c))) continue;
    if (netNewCandidates.some(x => x.allCids.some(c => allCids.includes(c)))) continue;
    if (
      NON_MODERN_HUMAN_OR_IGNORE_RE.test(cand.groupName ?? '') ||
      hasContamOrLowCovTag(cand.groupName)
    ) {
      continue;
    }

    const { doi: normCandDoi, blocked: candDoiBlocked } = normalizeAndCheckDoi(cand.primaryDoi, embargoedDois);
    if (candDoiBlocked) continue;
    const primaryDoi =
      normCandDoi ||
      allCids.map(c => aadrDoiMap.get(c)).find(Boolean) ||
      PACKAGE_VERIFIED_DOI.get(cand.package) ||
      '';
    if (
      !primaryDoi ||
      primaryDoi === AADR_DESCRIPTOR_DOI ||
      embargoedDois.has(primaryDoi) ||
      PREPRINT_DOI_RE.test(primaryDoi) ||
      !knownCitations.has(primaryDoi)
    ) {
      continue;
    }

    const lat = Number(cand.lat);
    const lon = Number(cand.lon);
    if (!String(cand.lat ?? '').trim() || !String(cand.lon ?? '').trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
      continue;
    }
    let country = normalizeCountryName(cand.country);
    if (!country && cand.package === '2024_Wang_ViennaBasinAvarPeriod') country = 'Austria';
    if (!isValidCountryName(country)) continue;
    const worldScope = inferWorldScope(country, lat, lon, existingByCountry);
    if (!worldScope || !REGIONAL_SCOPES.includes(worldScope)) continue;
    if (country === 'Morocco' && lat > 35.9 && lon > -5.6 && lon < -1.0) continue;
    if (worldScope === 'sub_saharan_africa' && lat > 22.5) continue;

    const hasDs = String(cand.dateStart ?? '').trim() !== '';
    const hasDe = String(cand.dateStop ?? '').trim() !== '';
    const ds = hasDs ? Number(cand.dateStart) : Number.NaN;
    const de = hasDe ? Number(cand.dateStop) : Number.NaN;
    const hasDm = String(cand.dateMedian ?? '').trim() !== '' && Number.isFinite(Number(cand.dateMedian));
    const rawDateMean = hasDm
      ? Number(cand.dateMedian)
      : Number.isFinite(ds) && Number.isFinite(de)
        ? 0.5 * (ds + de)
        : Number.NaN;
    const dateMeanCe = Math.round(rawDateMean);
    if (!Number.isFinite(dateMeanCe) || dateMeanCe > 1850) continue;
    const epoch = epochOf(dateMeanCe);
    if (!epoch || !ANCIENT_EPOCHS.includes(epoch)) continue;
    const cal14cMinCe = Number.isFinite(ds) ? Math.round(Math.min(ds, dateMeanCe)) : dateMeanCe - 100;
    const cal14cMaxCe = Number.isFinite(de) ? Math.round(Math.max(de, dateMeanCe)) : dateMeanCe + 100;
    if (epoch !== 'prehistoric' && cal14cMaxCe - cal14cMinCe > 1000) continue;

    let cleanSite = cleanTextField(String(cand.site ?? '').split('(')[0]).replace(/_+$/, '').slice(0, 72) || country;
    if (cand.package === '2024_Wang_ViennaBasinAvarPeriod' && cleanSite === country) {
      cleanSite = /csokor/i.test(String(cand.groupName ?? '')) ? 'Vienna Csokorgasse' : 'Leobersdorf';
    }
    if (cand.package === '2026_Blocher_RomanFrontier' && /^andreasweg$/i.test(cleanSite)) {
      cleanSite = 'Altheim (Andreasweg)';
    }
    if (cleanSite.length <= 3 || /^(?:unknown|na|n\/a|\.\.)$/i.test(cleanSite)) continue;
    const sampleCode = cleanTextField(cand.sampleId)
      .replace(/\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA|CP|UDG|half)\b.*$/i, '')
      .replace(/[^A-Za-z0-9]+/g, '');
    if (!isValidBurialSampleCode(sampleCode)) continue;
    const rawGroupClean = String(cand.groupName || `${country}_${epoch}`).replace(/(?:_[123]d\..*)$/i, '');
    const baseGroup = cleanTextField(rawGroupClean)
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56);
    if (!baseGroup || /^(?:ND|NA|NONE|UNKNOWN)$/i.test(baseGroup)) continue;
    const groupId = formatBurialGroupId(baseGroup, sampleCode);
    const rawDisp = cleanSite === country ? `${country} ${groupId}` : `${country} ${cleanSite} ${groupId}`;
    const display = yNorm.dedupeLeadingCountryPrefix(rawDisp, country);
    const isOutlier =
      Boolean(cand.isOutlier) ||
      isGenuineOutlierLabel(groupId, display, cleanSite, epoch, dateMeanCe) ||
      isGenuineOutlierLabel(String(cand.groupName ?? ''), '', cleanSite, epoch, dateMeanCe);

    let ySubcladeShares;
    if (
      String(cand.sex ?? '').trim().toUpperCase() !== 'F' &&
      cand.yHaplogroup &&
      !/^(?:n\/a|\.\.|na|none|unknown|)$/i.test(cand.yHaplogroup.trim())
    ) {
      ySubcladeShares = yNorm.normalizeYSubcladeShares({ [cand.yHaplogroup.trim()]: 1.0 }, {
        worldScope,
        epoch,
        n: 1,
        clearModernSingleCladeSpike: false,
      });
    }
    let mtSubcladeShares;
    const rawMt = cleanTextField(cand.mtHaplogroup);
    if (rawMt && VALID_MT_CLADE_RE.test(rawMt) && !BANNED_MT_TOKEN_RE.test(rawMt)) {
      mtSubcladeShares = { [rawMt]: 1.0 };
    }

    newSeq += 1;
    const candRow = {
      id: `v4_ext_${String(newSeq).padStart(5, '0')}`,
      display,
      epoch,
      worldScope,
      country,
      site: cleanSite,
      groupId,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      n: 1,
      effectiveN: 1,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      isOutlier,
      excludeFromKde: true,
      isMinorityDiasporaEnclave: DIASPORA_ENCLAVE_LABEL_RE.test(`${groupId} ${display} ${cleanSite} ${cand.groupName ?? ''}`),
      primaryDoi,
      dois: [primaryDoi],
      spdx: archiveSpdx(cand.archive),
      ...(ySubcladeShares ? { ySubcladeShares } : {}),
      ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
      m26Horizon: null,
      m68Subgroup: null,
      coords: cand.coords,
    };

    if (!namesBurial(candRow)) continue;
    if (placeProblems(candRow, borders).length > 0) continue;
    if (placeFromLabel(candRow, labelPlaces, localities, borders)) continue;
    if (candRow.primaryDoi === AADR_DESCRIPTOR_DOI && siteNameFromLabel(candRow, labelPlaces)) continue;
    if (isInventedDate(candRow, null) || isMisdated(candRow)) continue;
    const triple = `${candRow.country.toLowerCase()}|${candRow.site.toLowerCase()}|${candRow.groupId.toLowerCase()}`;
    if (usedTriples.has(triple)) continue;
    const toks = extractSampleIdTokens(candRow);
    if ([...toks].some(t => usedSampleTokens.has(t))) continue;
    const tr = extractTrailingSampleToken(candRow.groupId);
    if (tr && (usedTrailingTokens.has(tr) || usedTrailingTokens.has(`${candRow.country.toLowerCase()}:${tr}`))) continue;

    netNewCandidates.push({ candRow, person: null, bestProj: cand, recovered: false, allCids });
  }

  // Exact dedup + combined reconcileWithLedger zero-conflict verification across all net-new + recovered rows
  if (netNewCandidates.length > 0) {
    const existingAncient = existingRows.filter(r => r.epoch !== 'modern');
    const existingWithPrefix = existingAncient.map(r => ({
      r,
      nb: normBasePrefix(r.groupId),
      sg: stripC14BinAndSubTags(r.groupId).toLowerCase(),
      baseNoS: collapseDupTail(baseGroupWithoutSample(r.groupId, 1)),
      sb: normSiteBase(r.site),
    }));

    const collidesWithExisting = candRow => {
      const cLow = candRow.country.toLowerCase();
      const nb = normBasePrefix(candRow.groupId);
      const sg = stripC14BinAndSubTags(candRow.groupId).toLowerCase();
      const baseNoS = collapseDupTail(baseGroupWithoutSample(candRow.groupId, 1));
      const sb = normSiteBase(candRow.site);
      const candSuf = hasSampleSuffix(candRow);
      for (const e of existingWithPrefix) {
        if (e.r.country.toLowerCase() !== cLow) continue;
        if (sb.length >= 4 && e.sb === sb && (!candSuf || e.r.origTrack === 'track_a')) {
          if (!candSuf && hasSampleSuffix(e.r)) return true;
        }
        if (Math.hypot(e.r.lat - candRow.lat, e.r.lon - candRow.lon) > 0.15) continue;
        if (e.r.primaryDoi === candRow.primaryDoi && (isPrefixSupersededN1(candRow, nb, e.r, e.nb) || isPrefixSupersededN1(e.r, e.nb, candRow, nb))) {
          return true;
        }
        if (
          e.sg === sg &&
          Math.abs(e.r.dateMeanCe - candRow.dateMeanCe) <= 100 &&
          isSameOrPlaceholderSite(e.r, candRow) &&
          Math.hypot(e.r.lat - candRow.lat, e.r.lon - candRow.lon) <= 0.05
        ) {
          return true;
        }
        if (
          e.baseNoS === baseNoS &&
          e.r.dateMeanCe === candRow.dateMeanCe &&
          e.r.primaryDoi === candRow.primaryDoi &&
          candSuf !== hasSampleSuffix(e.r) &&
          isSameOrPlaceholderSite(e.r, candRow)
        ) {
          return true;
        }
      }
      return false;
    };

    const dedupedCands = netNewCandidates.filter(
      item =>
        !hasContamOrLowCovTag(item.candRow.groupId, item.candRow.display) &&
        !collidesWithExisting(item.candRow),
    );
    let accepted = dedupedCands.slice();
    // Iteratively prune ONLY exact candidates that cause a reconciliation change (e.g. same-person, archive-count, or peopleNamedTwice)
    for (let pass = 0; pass < 6; pass++) {
      const testAll = [...existingAncient, ...accepted.map(x => x.candRow)];
      const verifyRec = reconcileWithLedger(testAll, ledger);
      const twiceCollisions = peopleNamedTwice(testAll, ledger);
      const acceptedIds = new Set(accepted.map(x => x.candRow.id));
      const badRowIds = new Set();
      for (const hit of twiceCollisions) {
        for (const r of hit.rows) {
          if (acceptedIds.has(r.id)) badRowIds.add(r.id);
        }
      }
      const badDois = new Set();
      const studyExcessByDoi = new Map();
      const badExistingSampleToks = new Set();
      const badExistingGroupCids = [];
      const badExistingCoords = [];
      for (const ch of verifyRec.changes) {
        badRowIds.add(ch.row.id);
        if (ch.reason === 'archive-count' || ch.reason === 'study-count') {
          if (pass >= 3) badDois.add(ch.row.primaryDoi);
          else studyExcessByDoi.set(ch.row.primaryDoi, (studyExcessByDoi.get(ch.row.primaryDoi) ?? 0) + 1);
        }
        if (ch.reason === 'same-person' && !acceptedIds.has(ch.row.id)) {
          for (const t of extractSampleIdTokens(ch.row)) badExistingSampleToks.add(t);
          const tr = extractTrailingSampleToken(ch.row.groupId);
          if (tr) badExistingSampleToks.add(tr);
          badExistingGroupCids.push(canonicalId(ch.row.groupId));
          badExistingCoords.push([ch.row.country.toLowerCase(), ch.row.lat, ch.row.lon, ch.row.dateMeanCe]);
        }
      }
      // Trim only the lowest-SNP excess net-new candidates for any study-count overage
      for (const [doi, excess] of studyExcessByDoi.entries()) {
        const doiCands = accepted
          .filter(x => x.candRow.primaryDoi === doi && !badRowIds.has(x.candRow.id))
          .sort((a, b) => (a.bestProj.snpCount ?? 0) - (b.bestProj.snpCount ?? 0));
        const needTrim = Math.max(0, excess - accepted.filter(x => x.candRow.primaryDoi === doi && badRowIds.has(x.candRow.id)).length);
        for (let ti = 0; ti < Math.min(needTrim, doiCands.length); ti++) {
          badRowIds.add(doiCands[ti].candRow.id);
        }
      }
      const next = accepted.filter(item => {
        if (badRowIds.has(item.candRow.id) || badDois.has(item.candRow.primaryDoi)) return false;
        if (badExistingSampleToks.size > 0) {
          for (const t of extractSampleIdTokens(item.candRow)) {
            if (badExistingSampleToks.has(t)) return false;
          }
          const tr = extractTrailingSampleToken(item.candRow.groupId);
          if (tr && badExistingSampleToks.has(tr)) return false;
        }
        if (badExistingGroupCids.length > 0) {
          for (const cid of item.allCids ?? []) {
            if (cid.length >= 4 && badExistingGroupCids.some(gc => gc.endsWith(cid))) return false;
          }
        }
        if (pass >= 2 && badExistingCoords.length > 0) {
          const cLow = item.candRow.country.toLowerCase();
          if (
            badExistingCoords.some(
              ([bc, bla, blo, bdt]) =>
                bc === cLow &&
                Math.hypot(item.candRow.lat - bla, item.candRow.lon - blo) <= 0.05 &&
                Math.abs(item.candRow.dateMeanCe - bdt) <= 50,
            )
          ) {
            return false;
          }
        }
        if (item.person) return verifyRec.personByPin.get(item.candRow) === item.person;
        return !verifyRec.personByPin.has(item.candRow);
      });
      if (next.length === accepted.length && verifyRec.changes.length === 0) break;
      accepted = next;
    }
    if (accepted.length > 0) {
      const finalRec = reconcileWithLedger([...existingAncient, ...accepted.map(x => x.candRow)], ledger);
      if (finalRec.changes.length !== 0) {
        throw new Error(
          `Fail-closed reconciliation guard: ${finalRec.changes.length} unresolved changes after pruning (${finalRec.changes
            .slice(0, 3)
            .map(c => `${c.reason}:${c.row.groupId}`)
            .join(', ')})`,
        );
      }
    }

    for (const item of accepted) {
      const { candRow, bestProj, recovered, allCids } = item;
      const triple = `${candRow.country.toLowerCase()}|${candRow.site.toLowerCase()}|${candRow.groupId.toLowerCase()}`;
      if (usedTriples.has(triple)) continue;
      const toks = extractSampleIdTokens(candRow);
      if ([...toks].some(t => usedSampleTokens.has(t))) continue;
      const tr = extractTrailingSampleToken(candRow.groupId);
      if (tr && (usedTrailingTokens.has(tr) || usedTrailingTokens.has(`${candRow.country.toLowerCase()}:${tr}`))) continue;

      registerRowTokens(candRow);
      trackBRows.push(candRow);
      burialById.set(candRow.id, candRow);
      for (const cid of allCids) {
        if (!cidToBurialId.has(cid)) cidToBurialId.set(cid, candRow.id);
      }
      matchedAncientCount += 1;
      ingestedNetNewBurials += 1;
      if (recovered) recoveredGeocodedBurials += 1;
      rawOpenPca25Burials.push({
        id: candRow.id,
        display: candRow.display,
        epoch: candRow.epoch,
        worldScope: candRow.worldScope,
        country: candRow.country,
        site: candRow.site,
        groupId: candRow.groupId,
        lat: candRow.lat,
        lon: candRow.lon,
        dateMeanCe: candRow.dateMeanCe,
        cal14cMinCe: candRow.cal14cMinCe,
        cal14cMaxCe: candRow.cal14cMaxCe,
        coords: candRow.coords,
        snpCount: bestProj.snpCount,
        isLegacyTrackA: false,
        alphaLsq: bestProj.alphaLsq,
        mtContaminationPct: bestProj.mtContaminationPct,
        chrXContaminationPct: bestProj.chrXContaminationPct,
        cultureTag: null,
        rawKinshipEdges: bestProj.kinshipEdges ?? [],
        isOutlier: candRow.isOutlier,
        isMinorityDiasporaEnclave: candRow.isMinorityDiasporaEnclave,
        primaryDoi: candRow.primaryDoi,
        dois: candRow.dois,
      });
    }
  }

  // Post-upgrade reconciliation cleanup: iteratively drop any superseded duplicate rows
  // (second-name-series with coords === null, or same-person exposed by OpenPCA-25 upgrade),
  // pruning burialById and re-indexing cidToBurialId so kinship targets stay intact.
  const prunedPost = prunePostUpgradeDuplicates({
    trackARows,
    trackBRows,
    rawOpenPca25Burials,
    legacyTrackABurials,
    burialById,
    cidToBurialId,
    ledger,
  });
  matchedAncientCount -= prunedPost.droppedOpenPca25;
  ingestedNetNewBurials -= prunedPost.droppedNetNew;
  recoveredGeocodedBurials -= prunedPost.droppedRecoveredGeo;

  const unmatchedArchiveMatched = unmatchedArchiveLowSnp + unmatchedArchiveNonAadr + strandedAadrEligibleCount;
  console.log(
    `[v4.5.0] Ancient matching: ${matchedAncientCount} projected into OpenPCA-25 ` +
      `(archiveMatched=${archiveMatchedCount}, netNewIngested=${ingestedNetNewBurials}, recoveredGeo=${recoveredGeocodedBurials}, ` +
      `strandedAadrGe30k=${strandedAadrEligibleCount}, aadrLowSnpLt30k=${unmatchedArchiveLowSnp}, ` +
      `nonAadrUnmatched=${unmatchedArchiveNonAadr}, legacyTrackABurials=${legacyTrackABurials.length}, modernMatched=${matchedModernCount})`,
  );

  // Resolve direct-edge kinship targets to burial IDs and sanitize mega-pedigrees
  const resolvedInputs = rawOpenPca25Burials.map(b => {
    const edges = [];
    for (const ke of b.rawKinshipEdges) {
      const tgt = cidToBurialId.get(ke.targetCanonical);
      if (tgt && tgt !== b.id) edges.push({ targetId: tgt, degree: ke.degree });
    }
    const { rawKinshipEdges: _, ...rest } = b;
    return { ...rest, kinshipEdges: edges };
  });
  const kinSan = sanitizeKinshipGraph(resolvedInputs);
  const poolInputs = resolvedInputs
    .filter(b => !kinSan.megaPrunedIds.has(b.id))
    .map(b => ({ ...b, kinshipEdges: kinSan.edgesFor(b.id) }));

  console.log(
    `[v4.5.0] Running 3-Tier Q-01..Q-18 compileSiteStratumPools on ${poolInputs.length} OpenPCA-25 burials ` +
      `(mega-pedigree pre-pruned=${kinSan.megaPrunedIds.size}) + ${legacyTrackABurials.length} segregated legacy Track A burials ...`,
  );
  const compiledOpen = pool.compileSiteStratumPools(poolInputs, V450_POOL_OPTIONS);
  const compiledLegacy = pool.compileSiteStratumPools(legacyTrackABurials, V450_POOL_OPTIONS);

  const activeSiteAnchorsByEpoch = Object.fromEntries(ANCIENT_EPOCHS.map(e => [e, 0]));
  const activeSiteAnchorsByScope = Object.fromEntries(REGIONAL_SCOPES.map(s => [s, 0]));
  let openPca25SiteAnchorCount = 0;
  let legacyG25SiteAnchorCount = 0;
  let tier1SiteAnchorCount = 0;
  let tier2SiteAnchorCount = 0;
  let tier3SiteAnchorCount = 0;
  const seqByCell = new Map();

  const appendAnchors = (compiledRes, targetList, idPrefix) => {
    let added = 0;
    for (const anchor of compiledRes.siteAnchors) {
      if (anchor.excludeFromKde || anchor.isOutlier || anchor.empiricalBayesWeight <= 0) continue;
      if (anchor.anchorTier === 'quarantined_traveler') continue;
      const members = anchor.memberIds.map(id => burialById.get(id)).filter(Boolean);
      if (members.length !== anchor.n) continue;

      const doiCounts = new Map();
      const allDois = new Set();
      for (const m of members) {
        doiCounts.set(m.primaryDoi, (doiCounts.get(m.primaryDoi) ?? 0) + 1);
        for (const d of m.dois) allDois.add(d);
      }
      const primaryDoi = [...doiCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      const dois = [...allDois].sort();
      const spdx = members.some(m => m.spdx === 'CC-BY-4.0')
        ? 'CC-BY-4.0'
        : members.some(m => m.spdx === 'MIT')
          ? 'MIT'
          : members[0].spdx;

      const ySubcladeShares = aggregateShareMaps(members, 'ySubcladeShares', yNorm, {
        worldScope: anchor.worldScope,
        epoch: anchor.epoch,
        n: anchor.n,
        clearModernSingleCladeSpike: false,
      });
      const mtSubcladeShares = aggregateShareMaps(members, 'mtSubcladeShares', yNorm, {});

      const cellK = `${idPrefix}|${anchor.epoch}|${anchor.worldScope}`;
      const seq = (seqByCell.get(cellK) ?? 0) + 1;
      seqByCell.set(cellK, seq);
      const epochTag = anchor.epoch === 'copper_bronze' ? 'BA' : anchor.epoch === 'iron_age' ? 'IA' : safeSlug(anchor.epoch, 10);
      const cSlug = safeSlug(anchor.country, 18);
      const sSlug = safeSlug(anchor.site, 20);
      const dSlug = anchor.dateMeanCe < 0 ? `${Math.abs(Math.round(anchor.dateMeanCe))}BCE` : `${Math.round(anchor.dateMeanCe)}CE`;
      const tierCode =
        anchor.anchorTier === 'tier1_site_pool' ? 'T1' : anchor.anchorTier === 'tier2_concordant_pair' ? 'T2' : 'T3';
      const tierLabel =
        tierCode === 'T1' ? 'Site Pool T1' : tierCode === 'T2' ? 'Concordant Pair T2' : 'Regional Fill T3';
      const groupId = `SitePool_${tierCode}_${cSlug}_${sSlug}_${epochTag}_${dSlug}_s${seq}`;
      const rawDisp = `${anchor.country} ${anchor.site} ${tierLabel} (${formatDateLabel(anchor.dateMeanCe)}, n=${anchor.n})`;
      const display = yNorm.dedupeLeadingCountryPrefix(rawDisp, anchor.country);

      targetList.push({
        id: `${idPrefix}_${anchor.epoch}_${anchor.worldScope}_${seq}`,
        display,
        epoch: anchor.epoch,
        worldScope: anchor.worldScope,
        country: anchor.country,
        site: anchor.site,
        groupId,
        lat: Number(anchor.lat.toFixed(4)),
        lon: Number(anchor.lon.toFixed(4)),
        n: anchor.n,
        effectiveN: anchor.effectiveN,
        dateMeanCe: Math.round(anchor.dateMeanCe),
        cal14cMinCe: Math.round(anchor.cal14cMinCe),
        cal14cMaxCe: Math.round(anchor.cal14cMaxCe),
        isOutlier: false,
        excludeFromKde: false,
        isMinorityDiasporaEnclave: false,
        primaryDoi,
        dois,
        spdx,
        ...(ySubcladeShares ? { ySubcladeShares } : {}),
        ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
        m26Horizon: members.find(m => m.m26Horizon)?.m26Horizon ?? null,
        m68Subgroup: anchor.cultureTag !== 'unspecified' ? members.find(m => m.m68Subgroup)?.m68Subgroup ?? null : null,
        coords: anchor.coords.map(v => Number(v.toFixed(6))),
      });
      added += 1;
      activeSiteAnchorsByEpoch[anchor.epoch] += 1;
      activeSiteAnchorsByScope[anchor.worldScope] += 1;
      if (tierCode === 'T1') tier1SiteAnchorCount += 1;
      else if (tierCode === 'T2') tier2SiteAnchorCount += 1;
      else tier3SiteAnchorCount += 1;
    }
    return added;
  };

  openPca25SiteAnchorCount = appendAnchors(compiledOpen, trackBRows, 'sp_open');
  legacyG25SiteAnchorCount = appendAnchors(compiledLegacy, trackARows, 'sp_g25');
  const activeSiteAnchorCount = openPca25SiteAnchorCount + legacyG25SiteAnchorCount;
  const strandedArchiveMatched = aadrSnpMap.size > 0 ? strandedAadrEligibleCount : unmatchedArchiveMatched;

  console.log(
    `[v4.5.0] Compiled ${activeSiteAnchorCount} active 3-Tier site-stratum anchors ` +
      `(T1=${tier1SiteAnchorCount}, T2=${tier2SiteAnchorCount}, T3=${tier3SiteAnchorCount}; ` +
      `OpenPCA-25=${openPca25SiteAnchorCount}, segregated Legacy G25=${legacyG25SiteAnchorCount})\n` +
      `  byEpoch: ${JSON.stringify(activeSiteAnchorsByEpoch)}\n` +
      `  byScope: ${JSON.stringify(activeSiteAnchorsByScope)}`,
  );

  if (!writeShards) {
    return {
      wroteShards: false,
      matchedAncientCount,
      ingestedNetNewBurials,
      recoveredGeocodedBurials,
      strandedArchiveMatched,
      activeSiteAnchorCount,
      tier1SiteAnchorCount,
      tier2SiteAnchorCount,
      tier3SiteAnchorCount,
      activeSiteAnchorsByEpoch,
      activeSiteAnchorsByScope,
      trackACount: trackARows.length,
      trackBCount: trackBRows.length,
    };
  }

  // Deterministic content-ordered implicit row IDs
  const contentKey = r =>
    [r.country, r.site, r.groupId, r.lat, r.lon, r.dateMeanCe, r.n, r.primaryDoi, r.display].join('\u0000');
  for (const list of [trackARows, trackBRows]) {
    const keyed = list.map(r => [contentKey(r), r]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    list.splice(0, list.length, ...keyed.map(([, r]) => r));
    list.forEach((r, i) => {
      r.id = `row_${String(i).padStart(6, '0')}`;
    });
  }

  const allRows = [...trackARows, ...trackBRows];
  const sharedDict = v2.buildOhgeV2SharedDictionary(allRows);
  const sharedDictBytes = v2.encodeOhgeV2SharedDictionary(sharedDict, compressSmallest);
  const decodedDict = v2.decodeOhgeV2SharedDictionary(sharedDictBytes);
  if (decodedDict.dictHash32 !== sharedDict.dictHash32) {
    throw new Error('Shared dictionary round-trip dictHash32 mismatch');
  }
  const dictInflatedLen =
    (sharedDictBytes[4] | (sharedDictBytes[5] << 8) | (sharedDictBytes[6] << 16) | (sharedDictBytes[7] << 24)) >>> 0;
  const dictCrc =
    ((sharedDictBytes[12] | (sharedDictBytes[13] << 8) | (sharedDictBytes[14] << 16) | (sharedDictBytes[15] << 24)) >>> 0)
      .toString(16)
      .padStart(8, '0');
  const dictShaInflated = Buffer.from(sharedDictBytes.subarray(16, 48)).toString('hex');
  const dictShaFile = sha256Hex(sharedDictBytes);

  const entries = [];
  const taDois = new Set();
  const tbDois = new Set();
  const epCounts = Object.fromEntries(EPOCH_ORDER.map(e => [e, 0]));
  const scCounts = Object.fromEntries(REGIONAL_SCOPES.map(s => [s, 0]));
  const files = [];
  let sumSqErr = 0;
  let coordCount = 0;

  for (const [track, list] of [
    ['track_a', trackARows],
    ['track_b', trackBRows],
  ]) {
    const byCell = new Map();
    for (const r of list) {
      const k = `${r.epoch}|${r.worldScope}`;
      let arr = byCell.get(k);
      if (!arr) { arr = []; byCell.set(k, arr); }
      arr.push(r);
    }
    const trackDir = track === 'track_a' ? 'track-a-g25-pooled' : 'track-b-open-pooled';
    for (const epoch of EPOCH_ORDER) {
      for (const scope of REGIONAL_SCOPES) {
        const rows = byCell.get(`${epoch}|${scope}`);
        if (!rows || rows.length === 0) continue;
        const hasAnyVec = rows.some(r => r.coords !== null);
        const basisKind = track === 'track_a' ? 'official_g25_25d' : hasAnyVec ? 'open_pane_25d' : 'metadata_only';
        const fileBytes = v2.encodeOhgeV2Shard(rows, {
          track,
          basisKind,
          epoch,
          worldScope: scope,
          vectorScale: hasAnyVec ? 10_000 : 0,
          paneMeta: basisKind === 'open_pane_25d' ? paneMeta : null,
          sharedDict,
          implicitRowIds: true,
          compressRaw: compressSmallest,
        });
        const fileSha = sha256Hex(fileBytes);
        const decoded = v2.decodeOhgeV2Shard(fileBytes, {
          expectedFileSha256: fileSha,
          sharedDict: decodedDict,
        });
        if (decoded.pooledRows.length !== rows.length) {
          throw new Error(`Row count mismatch on ${trackDir}/${epoch}/${scope}`);
        }

        // Exact quantization RMSE verification
        const origByKey = new Map();
        for (const r of rows) {
          const k = `${r.country}|${r.site}|${r.groupId}|${Math.round(r.lat * 10000)}|${Math.round(r.lon * 10000)}|${r.dateMeanCe}|${r.n}`;
          let q = origByKey.get(k);
          if (!q) { q = []; origByKey.set(k, q); }
          q.push(r);
        }
        let inds = 0;
        let eff100 = 0;
        let kdeQ = 0;
        let diasp = 0;
        const cellDois = new Set();
        for (const dr of decoded.pooledRows) {
          const isSitePool = epoch !== 'modern' && dr.groupId.startsWith('SitePool_');
          if (!isSitePool) {
            inds += dr.n;
            eff100 += Math.round(dr.effectiveN * 100);
          }
          if (dr.excludeFromKde) kdeQ += 1;
          if (dr.isMinorityDiasporaEnclave) diasp += 1;
          epCounts[epoch] += 1;
          scCounts[scope] += 1;
          for (const d of dr.dois) {
            cellDois.add(d);
            if (track === 'track_a') taDois.add(d);
            else tbDois.add(d);
          }
          const okKey = `${dr.country}|${dr.site}|${dr.groupId}|${Math.round(dr.lat * 10000)}|${Math.round(dr.lon * 10000)}|${dr.dateMeanCe}|${dr.n}`;
          const orig = origByKey.get(okKey)?.shift();
          if (orig?.coords && dr.coords) {
            for (let d = 0; d < 25; d++) {
              const diff = dr.coords[d] - orig.coords[d];
              sumSqErr += diff * diff;
              coordCount += 1;
            }
          }
        }

        const shardPath = `${trackDir}/${epoch}/${scope}.ohge`;
        entries.push({
          shardPath,
          subpath: `./m89-shards/${shardPath}`,
          track,
          granularity: 'pooled',
          formatVersion: 2,
          epoch,
          worldScope: scope,
          basisKind,
          vectorDims: decoded.header.vectorDims,
          vectorScale: decoded.header.vectorScale,
          rows: rows.length,
          individuals: inds,
          effectiveN: Number((eff100 / 100).toFixed(2)),
          kdeQuarantinedRows: kdeQ,
          diasporaRows: diasp,
          inflatedBytes: decoded.header.inflatedByteLength,
          ohgeFileBytes: fileBytes.length,
          compressedBodyBytes: decoded.header.compressedByteLength,
          maxOutputLengthCap: align4KiB(decoded.header.inflatedByteLength, 1.25),
          crc32Compressed: decoded.header.crc32Compressed.toString(16).padStart(8, '0'),
          sha256Inflated: decoded.header.sha256InflatedHex,
          sha256File: fileSha,
          uniqueDoiCount: cellDois.size,
        });
        files.push([shardPath, fileBytes]);
      }
    }
  }

  const totalOhgeBytes = sharedDictBytes.length + files.reduce((a, [, b]) => a + b.length, 0);
  const vectorRmse25d = coordCount > 0 ? Number(Math.sqrt(sumSqErr / coordCount).toFixed(7)) : 0;
  if (totalOhgeBytes > MAX_TOTAL_BYTES_V450) {
    throw new RangeError(`Total M89 .ohge v2 payload ${totalOhgeBytes} B exceeds ${MAX_TOTAL_BYTES_V450} B cap`);
  }
  if (vectorRmse25d > MAX_RMSE_V450) {
    throw new RangeError(`25D quantization RMSE ${vectorRmse25d} exceeds ${MAX_RMSE_V450}`);
  }

  // Write rebuilt shards/m89/ atomically
  if (existsSync(M89_DIR)) rmSync(M89_DIR, { recursive: true, force: true });
  mkdirSync(M89_DIR, { recursive: true });
  writeFileSync(path.join(M89_DIR, 'shared-dict.ohge'), sharedDictBytes);
  for (const [rel, bytes] of files) {
    const abs = path.join(M89_DIR, ...rel.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }

  const summarizeTrack = (t, doiSet) => {
    const ts = entries.filter(e => e.track === t);
    return {
      shardCount: ts.length,
      totalRows: ts.reduce((a, e) => a + e.rows, 0),
      totalIndividuals: ts.reduce((a, e) => a + e.individuals, 0),
      totalEffectiveN: Number(ts.reduce((a, e) => a + e.effectiveN, 0).toFixed(2)),
      totalOhgeBytes: ts.reduce((a, e) => a + e.ohgeFileBytes, 0),
      totalInflatedBytes: ts.reduce((a, e) => a + e.inflatedBytes, 0),
      uniqueDois: doiSet.size,
    };
  };
  const allDoisSet = new Set([...taDois, ...tbDois]);
  const usedCitRows = [];
  for (const d of allDoisSet) {
    const row = knownCitations.get(d);
    if (!row) throw new Error(`Missing verified citation metadata for DOI ${d}`);
    usedCitRows.push(row);
  }
  writeFileSync(path.join(REPO_ROOT, 'src', 'm89Citations.ts'), emitM89CitationsTs(usedCitRows), 'utf8');

  const manifestObj = {
    schemaVersion: '4.11.0',
    version: '4.11.0',
    formatVersion: 2,
    deliveryTier: 'wave4_openpca25_3tier_ohge_v2',
    totalShards: entries.length,
    totalUniqueCohorts: entries.reduce((a, e) => a + e.rows, 0),
    totalUniqueIndividuals: entries.reduce((a, e) => a + e.individuals, 0),
    totalOhgeBytes,
    sharedDictBytes: sharedDictBytes.length,
    combinedUniqueDois: allDoisSet.size,
    vectorRmse25d,
    openPca25Basis: {
      paneReferencePanelId: basisMeta.paneReferencePanelId,
      paneScaleMode: basisMeta.paneScaleMode,
      paneBasisSha256: basisMeta.paneBasisSha256,
      paneSampleCount: basisMeta.paneSampleCount,
      snpCount: basisMeta.snpCount,
      dimensions: 25,
      orthonormalityMaxErr: basisMeta.orthonormalityMaxErr,
      alpha50kEmpirical: basisMeta.alpha50kEmpirical,
    },
    projectedAncientBurials: matchedAncientCount,
    ingestedNetNewBurials,
    recoveredGeocodedBurials,
    strandedArchiveMatchedBurials: strandedArchiveMatched,
    lowSnpWithheldArchiveBurials: unmatchedArchiveMatched,
    activeSiteAnchors: activeSiteAnchorCount,
    tier1SiteAnchors: tier1SiteAnchorCount,
    tier2SiteAnchors: tier2SiteAnchorCount,
    tier3SiteAnchors: tier3SiteAnchorCount,
    openPca25SiteAnchors: openPca25SiteAnchorCount,
    legacyG25SiteAnchors: legacyG25SiteAnchorCount,
    activeSiteAnchorsByEpoch,
    activeSiteAnchorsByScope,
    sharedDict: {
      shardPath: 'shared-dict.ohge',
      subpath: './m89-shards/shared-dict.ohge',
      dictHash32: sharedDict.dictHash32,
      ohgeFileBytes: sharedDictBytes.length,
      inflatedBytes: dictInflatedLen,
      crc32Compressed: dictCrc,
      sha256Inflated: dictShaInflated,
      sha256File: dictShaFile,
    },
    byEpoch: epCounts,
    byScope: scCounts,
    trackA: summarizeTrack('track_a', taDois),
    trackB: summarizeTrack('track_b', tbDois),
    shards: entries,
  };

  writeFileSync(path.join(REPO_ROOT, 'src', 'm89Manifest.ts'), emitM89ManifestTs(manifestObj), 'utf8');
  console.log(
    `[v4.5.0 DONE] Wrote ${entries.length} .ohge v2 shards + shared-dict (${totalOhgeBytes} B <= ${MAX_TOTAL_BYTES_V450} B, ` +
      `RMSE=${vectorRmse25d}, DOIs=${usedCitRows.length}, projectedAncient=${matchedAncientCount}, netNew=${ingestedNetNewBurials}, ` +
      `activeAnchors=${activeSiteAnchorCount} [T1=${tier1SiteAnchorCount}, T2=${tier2SiteAnchorCount}, T3=${tier3SiteAnchorCount}], ` +
      `strandedArchiveMatched=${strandedArchiveMatched})`,
  );
  return manifestObj;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const isDryRun = args.has('--dry-run');
  const isJson = args.has('--json');
  const writeShards = args.has('--write-shards');
  const getOpt = flag => {
    const idx = argv.indexOf(flag);
    return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : '';
  };
  const projectionsPath = getOpt('--projections');
  const extraProjRaw = getOpt('--extra-projections');
  const extraProjectionPaths = extraProjRaw
    ? extraProjRaw.split(',').map(s => s.trim()).filter(Boolean).map(p => path.resolve(p))
    : [];
  const basisMetaPath = getOpt('--basis-meta');
  const aadrJannoPath = getOpt('--aadr-janno');

  if (projectionsPath && basisMetaPath) {
    buildOpenPca25M89Shards({
      projectionsPath: path.resolve(projectionsPath),
      extraProjectionPaths,
      basisMetaPath: path.resolve(basisMetaPath),
      aadrJannoPath: aadrJannoPath ? path.resolve(aadrJannoPath) : '',
      writeShards,
    })
      .then(res => {
        if (isJson) console.log(JSON.stringify(res, null, 2));
      })
      .catch(err => {
        console.error('build-m89-site-averages (--projections) failed:', err);
        process.exit(1);
      });
  } else if (isDryRun) {
    runM89SiteAveragesDryRun()
      .then(report => {
        if (isJson) {
          console.log(JSON.stringify(report, null, 2));
          return;
        }
        console.log('M89 Site-Stratum Pool Compiler (--dry-run, zero shard mutations)');
        console.log(
          `Totals: ${report.totals.namedAncientBurials} ancient burials (${report.totals.trackABurials} with 25D, ${report.totals.trackBBurials} metadata-only) -> ` +
            `${report.totals.trackAActiveSiteAnchors} clean n>=3 site anchors (${report.totals.trackAActiveIndividuals} inds, ${report.totals.trackARegionalQuarantined} regional quarantined); ` +
            `potential Track A+B site groups: ${report.totals.potentialTrackABSiteAnchors}`,
        );
        console.log('epoch            | scope              | burials | has25D | no25D  | activeSites | potA+B | regQ');
        console.log('-----------------|--------------------|---------|--------|--------|-------------|--------|-----');
        for (const c of report.cells) {
          console.log(
            `${c.epoch.padEnd(16)} | ${c.worldScope.padEnd(18)} | ${String(c.namedBurials).padStart(7)} | ${String(c.trackABurials).padStart(6)} | ${String(c.trackBBurials).padStart(6)} | ${String(c.trackAActiveSiteAnchors).padStart(11)} | ${String(c.potentialTrackABSiteAnchors).padStart(6)} | ${String(c.trackARegionalQuarantined).padStart(4)}`,
          );
        }
      })
      .catch(err => {
        console.error('build-m89-site-averages failed:', err);
        process.exit(1);
      });
  } else {
    console.error('Usage: --dry-run [--json] OR --projections <jsonl> --basis-meta <json> [--write-shards]');
    process.exit(1);
  }
}

