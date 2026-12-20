import type { CitationRecord } from './types.js';

export type GeneLanguageDiscordanceClass =
  | 'elite_dominance_language_shift'
  | 'linguistic_continuity_through_admixture'
  | 'demic_codispersal_concordant';

export type GeneLanguageScopeCode = 'eu' | 'mn' | 'sa' | 'ec' | 'so' | 'af' | 'am';

export interface GeneLanguageCaseRow {
  readonly id: string;
  readonly regionLabel: string;
  readonly m55NodeId: string;
  readonly glottocode: string;
  readonly m55FamilyId: string;
  readonly scopeCode: GeneLanguageScopeCode;
  readonly lat: number;
  readonly lon: number;
  readonly geneticHomozygosityZ: number;
  readonly structuralEntropyNorm: number;
  readonly geneticTurnoverDg: number;
  readonly linguisticTurnoverDl: number;
  readonly discordanceDgl: number;
  readonly classification: GeneLanguageDiscordanceClass;
}

export interface GeneLanguageDiscordanceResult {
  readonly dG: number;
  readonly dL: number;
  readonly dGl: number;
  readonly absDiscordance: number;
  readonly classification: GeneLanguageDiscordanceClass;
}

const VALID_SCOPE_CODES: ReadonlySet<string> = new Set(['eu', 'mn', 'sa', 'ec', 'so', 'af', 'am']);
const BOUNDARY_EPS = 1e-12;

function cit(
  id: string,
  authors: string,
  year: number,
  title: string,
  journal: string,
  doi: string,
): CitationRecord {
  return Object.freeze({
    id,
    authors,
    year,
    title,
    journal,
    doi,
    url: `https://doi.org/${doi}`,
  });
}

export const GENE_LANGUAGE_ENTROPY_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.graff2026pnas = cit(
    'graff2026pnas',
    'Graff, J., Ringen, E., Zakharko, T., Stoneking, M., Shimizu, K. K., Bickel, B., & Barbieri, C.',
    2026,
    'Genetic isolation and structural linguistic entropy across global populations',
    'PNAS 123(18)',
    '10.1073/pnas.2526762123',
  );
  rec.hammarstrom2024glottolog = cit(
    'hammarstrom2024glottolog',
    'Hammarstrom, H., Forkel, R., Haspelmath, M., & Bank, S.',
    2024,
    'Glottolog 5.4: Comprehensive reference database of the world languages',
    'Zenodo / MPI-EVA',
    '10.5281/zenodo.10804357',
  );
  rec.dryer2022wals = cit(
    'dryer2022wals',
    'Dryer, M. S., & Haspelmath, M.',
    2022,
    'WALS Online (v2020.3): World Atlas of Language Structures',
    'Zenodo / MPI-EVA',
    '10.5281/zenodo.7385533',
  );
  return Object.freeze(rec);
})();

export const GENE_LANGUAGE_CONSTANTS = Object.freeze({
  gridDiameterKm: 500,
  homozygosityLogitBetaF: 0.11,
  medianEntropyDeltaPctPerSd: 2.3,
  posteriorPositiveProb500Km: 0.99,
  posteriorPositiveProbFineGrid: 0.96,
  discordanceShiftThreshold: 0.35,
  discordanceContinuityThreshold: -0.35,
  glottologVersion: '5.4',
} as const);

export const GENE_LANGUAGE_CASES: readonly GeneLanguageCaseRow[] = Object.freeze([
  Object.freeze({
    id: 'hungary_carpathian',
    regionLabel: 'Carpathian Basin (Hungarian)',
    m55NodeId: 'lang_hungarian',
    glottocode: 'hung1274',
    m55FamilyId: 'fam_uralic',
    scopeCode: 'eu',
    lat: 47.5,
    lon: 19.5,
    geneticHomozygosityZ: -0.35,
    structuralEntropyNorm: 0.42,
    geneticTurnoverDg: 0.24,
    linguisticTurnoverDl: 0.82,
    discordanceDgl: 0.58,
    classification: 'elite_dominance_language_shift',
  }),
  Object.freeze({
    id: 'anatolia_oghuz',
    regionLabel: 'Anatolia (Turkish)',
    m55NodeId: 'lang_turkish',
    glottocode: 'nucl1301',
    m55FamilyId: 'fam_turkic',
    scopeCode: 'mn',
    lat: 39.9,
    lon: 32.9,
    geneticHomozygosityZ: -0.45,
    structuralEntropyNorm: 0.44,
    geneticTurnoverDg: 0.28,
    linguisticTurnoverDl: 0.77,
    discordanceDgl: 0.49,
    classification: 'elite_dominance_language_shift',
  }),
  Object.freeze({
    id: 'basque_pyrenees',
    regionLabel: 'Western Pyrenees (Basque)',
    m55NodeId: 'lang_basque',
    glottocode: 'basq1248',
    m55FamilyId: 'fam_vasconic',
    scopeCode: 'eu',
    lat: 43.1,
    lon: -2.3,
    geneticHomozygosityZ: 0.85,
    structuralEntropyNorm: 0.68,
    geneticTurnoverDg: 0.56,
    linguisticTurnoverDl: 0.18,
    discordanceDgl: -0.38,
    classification: 'linguistic_continuity_through_admixture',
  }),
  Object.freeze({
    id: 'ireland_language_shift',
    regionLabel: 'Ireland (Irish to English)',
    m55NodeId: 'lang_irish',
    glottocode: 'iris1253',
    m55FamilyId: 'fam_indo_european',
    scopeCode: 'eu',
    lat: 53.3,
    lon: -9.1,
    geneticHomozygosityZ: 0.2,
    structuralEntropyNorm: 0.52,
    geneticTurnoverDg: 0.18,
    linguisticTurnoverDl: 0.74,
    discordanceDgl: 0.56,
    classification: 'elite_dominance_language_shift',
  }),
  Object.freeze({
    id: 'britain_early_medieval',
    regionLabel: 'Britain (Brittonic to Old English)',
    m55NodeId: 'lang_english',
    glottocode: 'stan1293',
    m55FamilyId: 'fam_indo_european',
    scopeCode: 'eu',
    lat: 51.5,
    lon: -0.1,
    geneticHomozygosityZ: -0.15,
    structuralEntropyNorm: 0.48,
    geneticTurnoverDg: 0.4,
    linguisticTurnoverDl: 0.76,
    discordanceDgl: 0.36,
    classification: 'elite_dominance_language_shift',
  }),
  Object.freeze({
    id: 'bantu_eastern_southern',
    regionLabel: 'East and Southern Africa (Bantu)',
    m55NodeId: 'lang_zulu',
    glottocode: 'zulu1248',
    m55FamilyId: 'fam_niger_congo',
    scopeCode: 'af',
    lat: -28.5,
    lon: 31.0,
    geneticHomozygosityZ: -0.55,
    structuralEntropyNorm: 0.46,
    geneticTurnoverDg: 0.76,
    linguisticTurnoverDl: 0.84,
    discordanceDgl: 0.08,
    classification: 'demic_codispersal_concordant',
  }),
  Object.freeze({
    id: 'remote_oceania_austronesian',
    regionLabel: 'Remote Oceania (Polynesian)',
    m55NodeId: 'lang_samoan',
    glottocode: 'samo1305',
    m55FamilyId: 'fam_austronesian',
    scopeCode: 'so',
    lat: -13.8,
    lon: -171.8,
    geneticHomozygosityZ: 0.92,
    structuralEntropyNorm: 0.61,
    geneticTurnoverDg: 0.74,
    linguisticTurnoverDl: 0.82,
    discordanceDgl: 0.08,
    classification: 'demic_codispersal_concordant',
  }),
  Object.freeze({
    id: 'madagascar_indian_ocean',
    regionLabel: 'Madagascar (Malagasy)',
    m55NodeId: 'lang_malagasy',
    glottocode: 'plat1254',
    m55FamilyId: 'fam_austronesian',
    scopeCode: 'af',
    lat: -18.9,
    lon: 47.5,
    geneticHomozygosityZ: -0.25,
    structuralEntropyNorm: 0.54,
    geneticTurnoverDg: 0.52,
    linguisticTurnoverDl: 0.71,
    discordanceDgl: 0.19,
    classification: 'demic_codispersal_concordant',
  }),
  Object.freeze({
    id: 'south_caucasus_highlands',
    regionLabel: 'South Caucasus Highlands (Kartvelian)',
    m55NodeId: 'lang_georgian',
    glottocode: 'nucl1302',
    m55FamilyId: 'fam_kartvelian',
    scopeCode: 'mn',
    lat: 41.7,
    lon: 44.8,
    geneticHomozygosityZ: 0.78,
    structuralEntropyNorm: 0.74,
    geneticTurnoverDg: 0.52,
    linguisticTurnoverDl: 0.14,
    discordanceDgl: -0.38,
    classification: 'linguistic_continuity_through_admixture',
  }),
  Object.freeze({
    id: 'new_guinea_highlands',
    regionLabel: 'New Guinea Highlands (Trans-New Guinea)',
    m55NodeId: 'sub_tng_highlands',
    glottocode: 'chim1311',
    m55FamilyId: 'fam_trans_new_guinea',
    scopeCode: 'so',
    lat: -6.0,
    lon: 144.8,
    geneticHomozygosityZ: 1.45,
    structuralEntropyNorm: 0.83,
    geneticTurnoverDg: 0.16,
    linguisticTurnoverDl: 0.12,
    discordanceDgl: -0.04,
    classification: 'demic_codispersal_concordant',
  }),
  Object.freeze({
    id: 'central_steppe_spread',
    regionLabel: 'Kazakh Steppe Spread Zone (Kipchak)',
    m55NodeId: 'lang_kazakh',
    glottocode: 'kaza1248',
    m55FamilyId: 'fam_turkic',
    scopeCode: 'ec',
    lat: 48.0,
    lon: 67.0,
    geneticHomozygosityZ: -0.82,
    structuralEntropyNorm: 0.36,
    geneticTurnoverDg: 0.62,
    linguisticTurnoverDl: 0.68,
    discordanceDgl: 0.06,
    classification: 'demic_codispersal_concordant',
  }),
  Object.freeze({
    id: 'central_andes_quechua',
    regionLabel: 'Central Andes (Quechua II)',
    m55NodeId: 'sub_qu_quechua2',
    glottocode: 'quec1388',
    m55FamilyId: 'fam_quechuan',
    scopeCode: 'am',
    lat: -13.5,
    lon: -72.0,
    geneticHomozygosityZ: 0.64,
    structuralEntropyNorm: 0.59,
    geneticTurnoverDg: 0.22,
    linguisticTurnoverDl: 0.61,
    discordanceDgl: 0.39,
    classification: 'elite_dominance_language_shift',
  }),
]);

/** Compute normalized Shannon entropy H_norm(p) = (-sum p_i ln p_i) / ln(K) in [0, 1]. */
export function computeNormalizedShannonEntropy(probabilities: readonly number[]): number {
  if (!Array.isArray(probabilities) || probabilities.length < 2) {
    throw new RangeError('probabilities must be an array with at least 2 finite entries');
  }
  let total = 0;
  for (let i = 0; i < probabilities.length; i++) {
    const p = probabilities[i];
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
      throw new RangeError(`probabilities[${i}] must be a finite number in [0, 1] (got ${String(p)})`);
    }
    total += p;
  }
  if (!Number.isFinite(total) || Math.abs(total - 1) > 1e-3) {
    throw new RangeError(`probabilities must sum to 1 within 1e-3 (got ${total})`);
  }
  let entropy = 0;
  for (let i = 0; i < probabilities.length; i++) {
    const p = probabilities[i] / total;
    if (p > 0) {
      entropy -= p * Math.log(p);
    }
  }
  const normalized = entropy / Math.log(probabilities.length);
  return Math.max(0, Math.min(1, normalized));
}

/** Predict shifted structural linguistic entropy under a genetic homozygosity SD change. */
export function predictEntropyUnderIsolationShift(
  baselineEntropy: number,
  deltaHomozygositySd: number,
  betaF: number = GENE_LANGUAGE_CONSTANTS.homozygosityLogitBetaF,
): number {
  if (
    typeof baselineEntropy !== 'number' ||
    !Number.isFinite(baselineEntropy) ||
    baselineEntropy <= 0 ||
    baselineEntropy >= 1
  ) {
    throw new RangeError(`baselineEntropy must be strictly inside (0, 1) (got ${String(baselineEntropy)})`);
  }
  if (
    typeof deltaHomozygositySd !== 'number' ||
    !Number.isFinite(deltaHomozygositySd) ||
    Math.abs(deltaHomozygositySd) > 20
  ) {
    throw new RangeError(
      `deltaHomozygositySd must be a finite number in [-20, 20] (got ${String(deltaHomozygositySd)})`,
    );
  }
  if (typeof betaF !== 'number' || !Number.isFinite(betaF) || Math.abs(betaF) > 10) {
    throw new RangeError(`betaF must be a finite number in [-10, 10] (got ${String(betaF)})`);
  }
  const logit = Math.log(baselineEntropy / (1 - baselineEntropy));
  const eta = logit + betaF * deltaHomozygositySd;
  return 1 / (1 + Math.exp(-eta));
}

/** Compute gene-language discordance D_GL = d_L - d_G in [-1, +1] and classify the contact regime. */
export function computeGeneLanguageDiscordance(
  geneticTurnoverDg: number,
  linguisticTurnoverDl: number,
): GeneLanguageDiscordanceResult {
  if (
    typeof geneticTurnoverDg !== 'number' ||
    !Number.isFinite(geneticTurnoverDg) ||
    geneticTurnoverDg < 0 ||
    geneticTurnoverDg > 1
  ) {
    throw new RangeError(`geneticTurnoverDg must be a finite number in [0, 1] (got ${String(geneticTurnoverDg)})`);
  }
  if (
    typeof linguisticTurnoverDl !== 'number' ||
    !Number.isFinite(linguisticTurnoverDl) ||
    linguisticTurnoverDl < 0 ||
    linguisticTurnoverDl > 1
  ) {
    throw new RangeError(
      `linguisticTurnoverDl must be a finite number in [0, 1] (got ${String(linguisticTurnoverDl)})`,
    );
  }
  const dG = geneticTurnoverDg === 0 ? 0 : geneticTurnoverDg;
  const dL = linguisticTurnoverDl === 0 ? 0 : linguisticTurnoverDl;
  const dGl = (dL - dG) || 0;
  let classification: GeneLanguageDiscordanceClass = 'demic_codispersal_concordant';
  if (dGl >= GENE_LANGUAGE_CONSTANTS.discordanceShiftThreshold - BOUNDARY_EPS) {
    classification = 'elite_dominance_language_shift';
  } else if (dGl <= GENE_LANGUAGE_CONSTANTS.discordanceContinuityThreshold + BOUNDARY_EPS) {
    classification = 'linguistic_continuity_through_admixture';
  }
  return Object.freeze({
    dG,
    dL,
    dGl,
    absDiscordance: Math.abs(dGl) || 0,
    classification,
  });
}

/** Filter curated gene-language discordance cases by world scope code or 'all'. */
export function filterGeneLanguageCasesByScope(
  scopeCode: GeneLanguageScopeCode | 'all',
): readonly GeneLanguageCaseRow[] {
  if (scopeCode === 'all') {
    return GENE_LANGUAGE_CASES;
  }
  if (typeof scopeCode !== 'string' || !VALID_SCOPE_CODES.has(scopeCode)) {
    throw new RangeError(`Unknown gene-language scope code "${String(scopeCode)}"`);
  }
  return Object.freeze(GENE_LANGUAGE_CASES.filter(row => row.scopeCode === scopeCode));
}
