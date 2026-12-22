/**
 * Low-coverage ancient DNA (`0.05x..4.0x`) reference-panel imputation accuracy (`GLIMPSE2`
 * vs `QUILT2`), rare-allele MAF collapse, heterozygosity shrinkage, marker-density cliff
 * (`< 20,000 SNPs / 10 Mb`), and exact `-alpha_pull * f_3(R; O, T)` reference-attraction
 * vs pseudo-haploid `p_T(1 - p_T)` variance estimator (`./imputation-bias-lab`, N21-GEN-02).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical ancient DNA QC.
 */

import type { CitationRecord } from './types.js';

export type ImputationMethod = 'glimpse2' | 'quilt2';
export type ImputationMacroRegion =
  | 'europe'
  | 'mena'
  | 'south_asia'
  | 'east_asia'
  | 'southeast_asia'
  | 'africa'
  | 'americas';

export type ImputationRecommendation =
  | 'pass_diploid_imputation'
  | 'caution_verify_with_pseudohaploid'
  | 'use_pseudohaploid_instead';

export interface MacroRegionImputationBenchmark {
  readonly macroRegion: ImputationMacroRegion;
  readonly displayLabel: string;
  readonly defaultDivergenceGen: number;
  readonly glimpse2HalfSatCoverageX: number;
  readonly quilt2HalfSatCoverageX: number;
  readonly panelRepresentationFactor: number;
  readonly rareMafPenaltySlope: number;
  readonly primaryDoi: string;
}

export interface ImputationBiasInput {
  readonly coverageX: number;
  readonly maf: number;
  readonly macroRegion: ImputationMacroRegion;
  readonly method: ImputationMethod;
  readonly snpsPer10Mb?: number;
  readonly f3ReferenceOutgroupTarget?: number;
  readonly targetAlleleFreq?: number;
  readonly referenceDivergenceGen?: number;
}

export interface ImputationBiasResult {
  readonly coverageX: number;
  readonly maf: number;
  readonly macroRegion: ImputationMacroRegion;
  readonly method: ImputationMethod;
  readonly snpsPer10Mb: number;
  readonly referenceDivergenceGen: number;
  readonly poissonSiteCoveredProb: number;
  readonly poissonBothAllelesObservedProb: number;
  readonly rSquared: number;
  readonly mafRetentionFactor: number;
  readonly heterozygosityRetention: number;
  readonly heterozygosityShrinkage: number;
  readonly alphaPull: number;
  readonly f3ReferenceOutgroupTarget: number;
  readonly referenceAttractionBiasF3: number;
  readonly targetAlleleFreq: number;
  readonly pseudoHaploidVariance: number;
  readonly diploidImputedMse: number;
  readonly densityCliffTriggered: boolean;
  readonly recommendation: ImputationRecommendation;
  readonly rationale: string;
}

export interface ImputationMethodComparison {
  readonly glimpse2: ImputationBiasResult;
  readonly quilt2: ImputationBiasResult;
  readonly rSquaredDeltaQuilt2MinusGlimpse2: number;
  readonly preferredMethod: ImputationMethod;
}

export interface CoverageCliffCurveResult {
  readonly macroRegion: ImputationMacroRegion;
  readonly maf: number;
  readonly method: ImputationMethod;
  readonly points: readonly ImputationBiasResult[];
  readonly firstPassCoverageX: number | null;
}

export interface ParsedImputationQcSample {
  readonly sampleId: string;
  readonly evaluation: ImputationBiasResult;
}

export interface ParsedImputationQcTsvResult {
  readonly sampleCount: number;
  readonly passCount: number;
  readonly cautionCount: number;
  readonly pseudohaploidCount: number;
  readonly samples: readonly ParsedImputationQcSample[];
}

const z0 = (v: number): number => (v === 0 ? 0 : v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function deepFreeze<T>(v: T): Readonly<T> {
  if (v === null || typeof v !== 'object') return v;
  if (!Object.isFrozen(v)) Object.freeze(v);
  for (const k of Reflect.ownKeys(v as object)) {
    const ch = (v as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return v;
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const IMPUTATION_BIAS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.li2025quilt2 = cit(
    'li2025quilt2',
    'Li, Z., Albrechtsen, A., & Davies, R. W.',
    2025,
    'Flexible read-aware genotype imputation from sequence using biobank sized reference panels',
    'Nature Communications 16:10980',
    '10.1038/s41467-025-67218-1',
  );
  rec.vi2025imputation = cit(
    'vi2025imputation',
    'Vi, T. K., Stuart, K. C., Tan, M. H., et al.',
    2025,
    'Assessing Genotype Imputation Methods for Low-Coverage Sequencing Data in Population Genomics',
    'Molecular Ecology Resources 25:e70049',
    '10.1111/1755-0998.70049',
  );
  rec.rubinacci2023glimpse2 = cit(
    'rubinacci2023glimpse2',
    'Rubinacci, S., Hofmeister, R. J., Sousa da Mota, B., & Delaneau, O.',
    2023,
    'Imputation of low-coverage sequencing data from 150,119 UK Biobank genomes',
    'Nature Genetics 55:1088-1090',
    '10.1038/s41588-023-01438-3',
  );
  rec.davies2021quilt = cit(
    'davies2021quilt',
    'Davies, R. W., Kucka, M., Su, D., Shi, S., Flanagan, M., Cunniff, C. M., Chan, Y. F., & Myers, S.',
    2021,
    'Rapid genotype imputation from sequence with reference panels',
    'Nature Genetics 53:1104-1111',
    '10.1038/s41588-021-00877-0',
  );
  rec.sousaDaMota2023adna = cit(
    'sousaDaMota2023adna',
    'Sousa da Mota, B., Rubinacci, S., Cruz Dávalos, D. I., Amorim, C. E. G., Sikora, M., Johannsen, N. N., Szécsényi-Nagy, A., Rasmussen, S., Delaneau, O., & Malaspinas, A.-S.',
    2023,
    'Imputation of ancient human genomes',
    'Nature Communications 14:3660',
    '10.1038/s41467-023-39202-0',
  );
  return Object.freeze(rec);
})();

export const IMPUTATION_BIAS_GUARD = deepFreeze({
  nonClinicalAdnaQcOnly: true as const,
  clinicalClaimsPermitted: false as const,
  embargoGuardRuleId: 'H8-B-01' as const,
  densityCliffSnpsPer10Mb: 20_000 as const,
  maxTsvBytes: 65_536 as const,
  maxTsvRows: 500 as const,
  vi2025ScopeNote:
    'The < 20,000 SNPs / 10 Mb marker-density failure cliff is grounded in Vi et al. (2025, 10.1111/1755-0998.70049) using SLiM4 simulations and Notiomystis cincta (hihi) conservation-genomics data; treat it as a structural marker-density caution for low-density human arrays rather than a direct clinical human cutoff.',
});

export const IMPUTATION_MACRO_REGIONS: readonly ImputationMacroRegion[] = Object.freeze([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'africa',
  'americas',
]);

export const PUBLISHED_IMPUTATION_BENCHMARKS: Readonly<Record<ImputationMacroRegion, MacroRegionImputationBenchmark>> = (() => {
  const rec = Object.create(null) as Record<ImputationMacroRegion, MacroRegionImputationBenchmark>;
  const list: MacroRegionImputationBenchmark[] = [
    {
      macroRegion: 'europe',
      displayLabel: 'Europe',
      defaultDivergenceGen: 150,
      glimpse2HalfSatCoverageX: 0.14,
      quilt2HalfSatCoverageX: 0.13,
      panelRepresentationFactor: 0.99,
      rareMafPenaltySlope: 0.08,
      primaryDoi: '10.1038/s41467-023-39202-0',
    },
    {
      macroRegion: 'mena',
      displayLabel: 'MENA & West Asia',
      defaultDivergenceGen: 240,
      glimpse2HalfSatCoverageX: 0.19,
      quilt2HalfSatCoverageX: 0.175,
      panelRepresentationFactor: 0.955,
      rareMafPenaltySlope: 0.11,
      primaryDoi: '10.1038/s41467-023-39202-0',
    },
    {
      macroRegion: 'south_asia',
      displayLabel: 'South Asia',
      defaultDivergenceGen: 280,
      glimpse2HalfSatCoverageX: 0.21,
      quilt2HalfSatCoverageX: 0.195,
      panelRepresentationFactor: 0.945,
      rareMafPenaltySlope: 0.125,
      primaryDoi: '10.1038/s41467-025-67218-1',
    },
    {
      macroRegion: 'east_asia',
      displayLabel: 'East Asia & Siberia',
      defaultDivergenceGen: 220,
      glimpse2HalfSatCoverageX: 0.175,
      quilt2HalfSatCoverageX: 0.16,
      panelRepresentationFactor: 0.965,
      rareMafPenaltySlope: 0.105,
      primaryDoi: '10.1038/s41467-025-67218-1',
    },
    {
      macroRegion: 'southeast_asia',
      displayLabel: 'Southeast Asia & Oceania',
      defaultDivergenceGen: 340,
      glimpse2HalfSatCoverageX: 0.25,
      quilt2HalfSatCoverageX: 0.23,
      panelRepresentationFactor: 0.92,
      rareMafPenaltySlope: 0.145,
      primaryDoi: '10.1038/s41467-023-39202-0',
    },
    {
      macroRegion: 'africa',
      displayLabel: 'Africa (West, East, Central, & Southern)',
      defaultDivergenceGen: 420,
      glimpse2HalfSatCoverageX: 0.29,
      quilt2HalfSatCoverageX: 0.265,
      panelRepresentationFactor: 0.905,
      rareMafPenaltySlope: 0.165,
      primaryDoi: '10.1038/s41467-023-39202-0',
    },
    {
      macroRegion: 'americas',
      displayLabel: 'Americas',
      defaultDivergenceGen: 380,
      glimpse2HalfSatCoverageX: 0.24,
      quilt2HalfSatCoverageX: 0.22,
      panelRepresentationFactor: 0.93,
      rareMafPenaltySlope: 0.14,
      primaryDoi: '10.1038/s41467-023-39202-0',
    },
  ];
  for (const b of list) rec[b.macroRegion] = Object.freeze(b);
  return Object.freeze(rec);
})();

const DEFAULT_COVERAGE_GRID = Object.freeze([0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 4.0]);

/**
 * Evaluate low-coverage ancient DNA diploid imputation accuracy (`r^2`), heterozygosity
 * shrinkage, exact `-alpha_pull * f_3(R; O, T)` reference-panel attraction bias, and
 * pseudo-haploid `p_T(1 - p_T)` binomial sampling variance trade-off.
 */
export function evaluateImputationBias(input: ImputationBiasInput): ImputationBiasResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  const { coverageX, maf, macroRegion, method } = input;
  if (typeof coverageX !== 'number' || !Number.isFinite(coverageX) || coverageX < 0.05 || coverageX > 4.0) {
    throw new RangeError('coverageX must be finite in [0.05, 4.0]');
  }
  if (typeof maf !== 'number' || !Number.isFinite(maf) || maf < 0.001 || maf > 0.5) {
    throw new RangeError('maf must be finite in [0.001, 0.5]');
  }
  if (typeof macroRegion !== 'string' || !Object.hasOwn(PUBLISHED_IMPUTATION_BENCHMARKS, macroRegion)) {
    throw new RangeError(`Unknown macroRegion "${String(macroRegion)}"`);
  }
  if (method !== 'glimpse2' && method !== 'quilt2') {
    throw new RangeError(`Invalid imputation method "${String(method)}"`);
  }
  const snpsPer10Mb = input.snpsPer10Mb ?? 45_000;
  if (typeof snpsPer10Mb !== 'number' || !Number.isFinite(snpsPer10Mb) || snpsPer10Mb <= 0 || snpsPer10Mb > 1_000_000) {
    throw new RangeError('snpsPer10Mb must be finite in (0, 1000000]');
  }
  const f3Ref = input.f3ReferenceOutgroupTarget ?? 0.04;
  if (typeof f3Ref !== 'number' || !Number.isFinite(f3Ref) || Math.abs(f3Ref) > 0.5) {
    throw new RangeError('f3ReferenceOutgroupTarget must be finite in [-0.5, 0.5]');
  }
  const pT = input.targetAlleleFreq ?? maf;
  if (typeof pT !== 'number' || !Number.isFinite(pT) || pT <= 0 || pT >= 1) {
    throw new RangeError('targetAlleleFreq must be finite in (0, 1)');
  }

  const bm = PUBLISHED_IMPUTATION_BENCHMARKS[macroRegion];
  const divGen = input.referenceDivergenceGen ?? bm.defaultDivergenceGen;
  if (typeof divGen !== 'number' || !Number.isFinite(divGen) || divGen < 0 || divGen > 10_000) {
    throw new RangeError('referenceDivergenceGen must be finite in [0, 10000]');
  }

  const pCovered = 1 - Math.exp(-coverageX);
  const expHalf = Math.exp(-coverageX / 2);
  const pBoth = (1 - expHalf) * (1 - expHalf);

  const kHalf = method === 'quilt2' ? bm.quilt2HalfSatCoverageX : bm.glimpse2HalfSatCoverageX;
  const covTerm = Math.pow(coverageX, 1.05) / (Math.pow(coverageX, 1.05) + Math.pow(kHalf, 1.05));
  // Rare-allele MAF collapse: steep drop below 1% MAF (Li et al. 2025 KGP/HRC caveat)
  const mafFactor = clamp(1 - bm.rareMafPenaltySlope * Math.max(0, -Math.log10(maf / 0.05)), 0.42, 1.0);
  // Reference-panel temporal/genetic divergence attenuation
  const divAtten = 1 / (1 + divGen / 3200);
  // Vi et al. (2025) marker-density cliff below 20,000 SNPs / 10 Mb
  const densityCliff = snpsPer10Mb < IMPUTATION_BIAS_GUARD.densityCliffSnpsPer10Mb;
  const densityFactor = densityCliff ? clamp(0.45 + 0.55 * (snpsPer10Mb / 20_000), 0.25, 0.99) : 1.0;

  const rSquared = clamp(bm.panelRepresentationFactor * covTerm * mafFactor * divAtten * densityFactor, 0.01, 0.998);
  const hetRetention = clamp(pBoth + (1 - pBoth) * rSquared * mafFactor, 0, 1);
  const hetShrinkage = clamp(1 - hetRetention, 0, 1);

  const divPenalty = Math.min(0.65, divGen / 1000);
  const alphaPull = clamp((1 - pCovered) * (1 - 0.65 * rSquared) * (1 + divPenalty), 0, 1);
  const biasF3 = -alphaPull * f3Ref;
  const pseudoHaploidVar = pT * (1 - pT);
  const diploidImputedMse = 0.5 * pseudoHaploidVar * (1 - 0.5 * rSquared) + biasF3 * biasF3;

  let recommendation: ImputationRecommendation;
  let rationale: string;
  if (densityCliff || coverageX < 0.25 || rSquared < 0.70 || Math.abs(biasF3) > 0.015) {
    recommendation = 'use_pseudohaploid_instead';
    rationale = densityCliff
      ? 'Marker density falls below 20,000 SNPs / 10 Mb (Vi et al. 2025 density cliff); use pseudo-haploid calls.'
      : 'Ultra-low coverage or strong reference-panel pull causes severe heterozygosity shrinkage and f3 attraction; prefer pseudo-haploid calls.';
  } else if (coverageX < 0.5 || rSquared < 0.85 || Math.abs(biasF3) > 0.005 || maf < 0.01) {
    recommendation = 'caution_verify_with_pseudohaploid';
    rationale = 'Intermediate imputation regime: cross-check f-statistics and rare-variant allele frequencies against pseudo-haploid calls.';
  } else {
    recommendation = 'pass_diploid_imputation';
    rationale = 'Coverage, marker density, and reference alignment support diploid HMM imputation with low f3 attraction bias.';
  }

  return deepFreeze({
    coverageX: z0(coverageX),
    maf: z0(maf),
    macroRegion,
    method,
    snpsPer10Mb: z0(snpsPer10Mb),
    referenceDivergenceGen: z0(divGen),
    poissonSiteCoveredProb: z0(pCovered),
    poissonBothAllelesObservedProb: z0(pBoth),
    rSquared: z0(rSquared),
    mafRetentionFactor: z0(mafFactor),
    heterozygosityRetention: z0(hetRetention),
    heterozygosityShrinkage: z0(hetShrinkage),
    alphaPull: z0(alphaPull),
    f3ReferenceOutgroupTarget: z0(f3Ref),
    referenceAttractionBiasF3: z0(biasF3),
    targetAlleleFreq: z0(pT),
    pseudoHaploidVariance: z0(pseudoHaploidVar),
    diploidImputedMse: z0(diploidImputedMse),
    densityCliffTriggered: densityCliff,
    recommendation,
    rationale,
  });
}

/** Compare GLIMPSE2 and QUILT2 side-by-side for identical coverage, MAF, and macro-region settings. */
export function compareGlimpse2VsQuilt2(input: Omit<ImputationBiasInput, 'method'>): ImputationMethodComparison {
  const g = evaluateImputationBias({ ...input, method: 'glimpse2' });
  const q = evaluateImputationBias({ ...input, method: 'quilt2' });
  const delta = q.rSquared - g.rSquared;
  return deepFreeze({
    glimpse2: g,
    quilt2: q,
    rSquaredDeltaQuilt2MinusGlimpse2: z0(delta),
    preferredMethod: delta >= 0 ? 'quilt2' : 'glimpse2',
  });
}

/** Build a monotonic coverage-cliff calibration curve across standard low-coverage depths. */
export function buildCoverageCliffCurve(
  macroRegion: ImputationMacroRegion,
  maf: number,
  method: ImputationMethod,
  depths: readonly number[] = DEFAULT_COVERAGE_GRID,
): CoverageCliffCurveResult {
  if (!Array.isArray(depths) || depths.length === 0 || depths.length > 64) {
    throw new RangeError('depths must be a non-empty array of <= 64 values');
  }
  const sorted = [...depths].sort((a, b) => a - b);
  const points = sorted.map(coverageX => evaluateImputationBias({ coverageX, maf, macroRegion, method }));
  const firstPass = points.find(pt => pt.recommendation === 'pass_diploid_imputation')?.coverageX ?? null;
  return deepFreeze({ macroRegion, maf: z0(maf), method, points, firstPassCoverageX: firstPass });
}

function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * Fail-closed local TSV audit parser evaluating pasted ancient DNA coverage/MAF QC tables
 * (`<= 64 KiB` UTF-8 bytes, `<= 500` rows, rejecting non-finite numbers and prototype-pollution IDs).
 */
export function parseImputationQcTsv(tsvText: string): ParsedImputationQcTsvResult {
  if (typeof tsvText !== 'string' || tsvText.length === 0) throw new RangeError('tsvText must be a non-empty string');
  if (utf8ByteLength(tsvText) > IMPUTATION_BIAS_GUARD.maxTsvBytes) {
    throw new RangeError(`tsvText exceeds ${IMPUTATION_BIAS_GUARD.maxTsvBytes} UTF-8 byte cap`);
  }
  const lines = tsvText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('#'));
  if (lines.length < 2) throw new RangeError('TSV must contain a header row and at least one sample row');
  if (lines.length - 1 > IMPUTATION_BIAS_GUARD.maxTsvRows) {
    throw new RangeError(`TSV exceeds ${IMPUTATION_BIAS_GUARD.maxTsvRows} sample row cap`);
  }
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const hdr = lines[0].split(sep).map(h => h.trim().toLowerCase());
  const idx = (names: readonly string[]): number => hdr.findIndex(h => names.includes(h));
  const iId = idx(['sample_id', 'sample', 'id']);
  const iCov = idx(['coverage_x', 'coverage', 'depth']);
  const iMaf = idx(['maf', 'minor_allele_freq']);
  const iReg = idx(['macro_region', 'region']);
  const iMet = idx(['method', 'imputer']);
  const iSnp = idx(['snps_per_10mb', 'snp_density']);
  const iF3 = idx(['f3_ref', 'f3']);
  if (iId < 0 || iCov < 0) throw new RangeError('TSV header must include sample_id and coverage_x columns');

  const samples: ParsedImputationQcSample[] = [];
  let passCount = 0;
  let cautionCount = 0;
  let pseudohaploidCount = 0;
  for (let r = 1; r < lines.length; r++) {
    const cols = lines[r].split(sep).map(c => c.trim());
    const sampleId = cols[iId] ?? '';
    if (!sampleId || sampleId.length > 128 || /[\u0000-\u001f\u007f]/.test(sampleId) || FORBIDDEN_KEYS.has(sampleId)) {
      throw new RangeError(`Invalid sample_id "${sampleId.slice(0, 32)}" on row ${r}`);
    }
    const coverageX = Number(cols[iCov]);
    const maf = iMaf >= 0 && cols[iMaf] ? Number(cols[iMaf]) : 0.05;
    const rawReg = (iReg >= 0 && cols[iReg] ? cols[iReg].toLowerCase() : 'europe') as ImputationMacroRegion;
    const rawMet = (iMet >= 0 && cols[iMet] ? cols[iMet].toLowerCase() : 'glimpse2') as ImputationMethod;
    const snpsPer10Mb = iSnp >= 0 && cols[iSnp] ? Number(cols[iSnp]) : 45_000;
    const f3ReferenceOutgroupTarget = iF3 >= 0 && cols[iF3] ? Number(cols[iF3]) : 0.04;
    const evaluation = evaluateImputationBias({
      coverageX,
      maf,
      macroRegion: rawReg,
      method: rawMet,
      snpsPer10Mb,
      f3ReferenceOutgroupTarget,
    });
    if (evaluation.recommendation === 'pass_diploid_imputation') passCount++;
    else if (evaluation.recommendation === 'caution_verify_with_pseudohaploid') cautionCount++;
    else pseudohaploidCount++;
    samples.push({ sampleId, evaluation });
  }
  return deepFreeze({ sampleCount: samples.length, passCount, cautionCount, pseudohaploidCount, samples });
}
