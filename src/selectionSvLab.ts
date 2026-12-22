/**
 * Time-variant diploid directional selection `s(t)` and dominance `h` trajectory integrator
 * plus Long-Read Structural Variant (SV) and VNTR blind-spot comparator grounded in
 * Schloissnig et al. (2025, `10.1038/s41586-025-09290-7`) (`./selection-sv-lab`, N14-GEN-04).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * strictly lazy (`0 B` eager root First-Load JS), deep-frozen outputs, `-0`-normalized,
 * strictly unembargoed DOIs (`H8-B-01`), non-clinical educational model only.
 */

import type { CitationRecord } from './types.js';

export interface SelectionEpochInput {
  readonly label: string;
  readonly generations: number;
  readonly s: number;
}

export interface SelectionEpochSummary {
  readonly label: string;
  readonly startGen: number;
  readonly endGen: number;
  readonly s: number;
  readonly startP: number;
  readonly endP: number;
  readonly deltaP: number;
  readonly meanFitnessAtEnd: number;
}

export interface TimeVariantSelectionResult {
  readonly initialFrequency: number;
  readonly finalFrequency: number;
  readonly netDeltaFrequency: number;
  readonly peakFrequency: number;
  readonly peakGeneration: number;
  readonly minFrequency: number;
  readonly minGeneration: number;
  readonly totalGenerations: number;
  readonly reversedDirection: boolean;
  readonly epochSummaries: readonly SelectionEpochSummary[];
}

export interface CanonicalSelectionPreset {
  readonly id: 'LCT_rs4988235' | 'FADS1_rs174546' | 'SLC45A2_rs16891982' | 'HFE_rs1800562_HLA_context';
  readonly locus: string;
  readonly rsid: string;
  readonly summary: string;
  readonly p0: number;
  readonly h: number;
  readonly epochs: readonly SelectionEpochInput[];
  readonly primaryDois: readonly string[];
}

export type SvClassId =
  | 'deletion_50bp_plus'
  | 'insertion_50bp_plus'
  | 'vntr_tandem_repeat'
  | 'mobile_element_insertion'
  | 'inversion_complex';

export interface SvClassRecallBenchmark {
  readonly svClass: SvClassId;
  readonly label: string;
  readonly illustrativeShortReadRecallRate: number;
  readonly illustrativeSnpArrayTagRate: number;
  readonly primaryDoi: '10.1038/s41586-025-09290-7';
}

export interface SvClassBlindSpotSummary {
  readonly svClass: SvClassId;
  readonly label: string;
  readonly shortReadRecallRate: number;
  readonly shortReadBlindSpotFraction: number;
  readonly snpArrayTagRate: number;
  readonly snpArrayBlindSpotFraction: number;
  readonly longReadDiscoveryGainVsShortRead: number;
  readonly primaryDoi: '10.1038/s41586-025-09290-7';
}

export interface SvBlindSpotResult {
  readonly shortReadRecall: number;
  readonly shortReadBlindSpotFraction: number;
  readonly shortReadMissedCount: number;
  readonly snpArrayRecall: number;
  readonly snpArrayBlindSpotFraction: number;
  readonly longReadDiscoveryGainVsShortRead: number;
}

function zeroNorm(v: number): number {
  return v === 0 ? 0 : v;
}

function isFin(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function deepFreeze<T>(v: T): Readonly<T> {
  if (v === null || typeof v !== 'object') return v;
  if (!Object.isFrozen(v)) Object.freeze(v);
  for (const k of Reflect.ownKeys(v as object)) {
    const ch = (v as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return v;
}

function reqFin(rec: Record<string, unknown>, fn: string): void {
  for (const k of Object.keys(rec)) {
    const v = rec[k];
    if (typeof v === 'number' && !Number.isFinite(v)) throw new RangeError(`Non-finite ${k} in ${fn}`);
  }
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const SELECTION_SV_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.schloissnig2025sv = cit('schloissnig2025sv', 'Schloissnig, S., Pani, S., Ebler, J., Hain, C., et al.', 2025, 'Structural variation in 1,019 diverse humans based on long-read sequencing', 'Nature', '10.1038/s41586-025-09290-7');
  rec.mathieson2015selection = cit('mathieson2015selection', 'Mathieson, I., Lazaridis, I., Rohland, N., Mallick, S., et al.', 2015, 'Genome-wide patterns of selection in 230 ancient Eurasians', 'Nature 528:499-503', '10.1038/nature16152');
  rec.irvingPease2024selection = cit('irvingPease2024selection', 'Irving-Pease, E. K., Refoyo-Martínez, A., Barrie, W., Ingason, A., et al.', 2024, 'The selection landscape and genetic legacy of ancient Eurasians', 'Nature 625:312-320', '10.1038/s41586-023-06705-1');
  rec.barrie2024steppe = cit('barrie2024steppe', 'Barrie, W., Yang, Y., Irving-Pease, E. K., Attfield, K. E., et al.', 2024, 'Elevated genetic risk for multiple sclerosis emerged in steppe pastoralist populations', 'Nature 625:321-328', '10.1038/s41586-023-06618-z');
  rec.mathieson2022britain = cit('mathieson2022britain', 'Mathieson, I., & Terhorst, J.', 2022, 'Direct detection of natural selection in Bronze Age Britain', 'Genome Research 32:2057-2067', '10.1101/gr.276862.122');
  rec.evershed2022lactase = cit('evershed2022lactase', 'Evershed, R. P., Davey Smith, G., Roffet-Salque, M., Timpson, A., et al.', 2022, 'Dairying, diseases and the evolution of lactase persistence in Europe', 'Nature 608:336-345', '10.1038/s41586-022-05010-7');
  rec.buckley2017fads = cit('buckley2017fads', 'Buckley, M. T., Racimo, F., Allentoft, M. E., Jensen, M. K., et al.', 2017, 'Selection in Europeans on Fatty Acid Desaturases Associated with Dietary Changes', 'Molecular Biology and Evolution 34(6):1307-1318', '10.1093/molbev/msx103');
  rec.cassidy2016ireland = cit('cassidy2016ireland', 'Cassidy, L. M., Martiniano, R., Murphy, E. M., Teasdale, M. D., et al.', 2016, 'Neolithic and Bronze Age migration to Ireland and establishment of the insular Atlantic genome', 'PNAS 113(2):368-373', '10.1073/pnas.1518445113');
  return Object.freeze(rec);
})();

export const SELECTION_SV_GUARD = Object.freeze({
  nonClinicalArchaeogeneticOnly: true as const,
  clinicalClaimsPermitted: false as const,
  embargoGuardRuleId: 'H8-B-01' as const,
  dataAsOf: '2026-12-19',
});

export const CANONICAL_SELECTION_PRESETS: readonly CanonicalSelectionPreset[] = deepFreeze([
  {
    id: 'LCT_rs4988235', locus: 'MCM6/LCT', rsid: 'rs4988235',
    summary: 'Neolithic mild rise followed by Bronze and Iron Age intensification of lactase persistence in Europe.',
    p0: 0.02, h: 0.5,
    epochs: [
      { label: 'neolithic', generations: 100, s: 0.004 },
      { label: 'bronze_iron_age', generations: 120, s: 0.035 },
      { label: 'historical', generations: 60, s: 0.015 },
    ],
    primaryDois: ['10.1038/s41586-022-05010-7', '10.1038/nature16152'],
  },
  {
    id: 'FADS1_rs174546', locus: 'FADS1', rsid: 'rs174546',
    summary: 'Fatty acid desaturase allele rise across Neolithic and Bronze Age agricultural dietary transitions.',
    p0: 0.12, h: 0.5,
    epochs: [
      { label: 'neolithic_bronze_transition', generations: 140, s: 0.018 },
      { label: 'historical_plateau', generations: 80, s: 0.005 },
    ],
    primaryDois: ['10.1093/molbev/msx103', '10.1038/s41586-023-06705-1'],
  },
  {
    id: 'SLC45A2_rs16891982', locus: 'SLC45A2', rsid: 'rs16891982',
    summary: 'Early Holocene positive selection followed by Late Holocene stabilization in Western Eurasia.',
    p0: 0.08, h: 0.5,
    epochs: [
      { label: 'early_holocene_rise', generations: 140, s: 0.022 },
      { label: 'late_holocene_stabilization', generations: 80, s: 0.01 },
    ],
    primaryDois: ['10.1038/nature16152', '10.1101/gr.276862.122'],
  },
  {
    id: 'HFE_rs1800562_HLA_context', locus: 'HFE / MHC', rsid: 'rs1800562',
    summary: 'Non-clinical historical iron-homeostasis and MHC piecewise selection reversal demonstration.',
    p0: 0.01, h: 0.5,
    epochs: [
      { label: 'bronze_age_rise', generations: 100, s: 0.028 },
      { label: 'post_bronze_reversal', generations: 80, s: -0.018 },
    ],
    primaryDois: ['10.1073/pnas.1518445113', '10.1038/nature16152', '10.1038/s41586-023-06618-z'],
  },
]);

export const SCHLOISSNIG_2025_BENCHMARKS = Object.freeze({
  cohortGenomes: 1019 as const,
  cohortPopulations: 26 as const,
  biallelicSvsMin: 100_000 as const,
  vntrLociApprox: 300_000 as const,
  africanMedianSvs: 23_969 as const,
  nonAfricanMedianSvs: 19_297 as const,
  africanShortReadMedianSvs: 9_963 as const,
  nonAfricanShortReadMedianSvs: 8_540 as const,
  snpArrayDirectTagSvs: 420 as const,
  africanVsNonAfricanExcessRatio: zeroNorm(23_969 / 19_297),
  primaryDoi: '10.1038/s41586-025-09290-7' as const,
});

export const SV_CLASS_RECALL_BENCHMARKS: readonly SvClassRecallBenchmark[] = deepFreeze([
  { svClass: 'deletion_50bp_plus', label: 'Deletions (>= 50 bp)', illustrativeShortReadRecallRate: 0.62, illustrativeSnpArrayTagRate: 0.04, primaryDoi: '10.1038/s41586-025-09290-7' },
  { svClass: 'insertion_50bp_plus', label: 'Novel insertions (>= 50 bp)', illustrativeShortReadRecallRate: 0.24, illustrativeSnpArrayTagRate: 0.01, primaryDoi: '10.1038/s41586-025-09290-7' },
  { svClass: 'vntr_tandem_repeat', label: 'Multiallelic VNTR / tandem repeats', illustrativeShortReadRecallRate: 0.14, illustrativeSnpArrayTagRate: 0.005, primaryDoi: '10.1038/s41586-025-09290-7' },
  { svClass: 'mobile_element_insertion', label: 'Mobile element insertions (Alu/LINE1/SVA)', illustrativeShortReadRecallRate: 0.48, illustrativeSnpArrayTagRate: 0.015, primaryDoi: '10.1038/s41586-025-09290-7' },
  { svClass: 'inversion_complex', label: 'Balanced inversions and complex rearrangements', illustrativeShortReadRecallRate: 0.18, illustrativeSnpArrayTagRate: 0.008, primaryDoi: '10.1038/s41586-025-09290-7' },
]);

export function simulateTimeVariantSelection(
  params: Readonly<{ readonly p0: number; readonly h?: number; readonly epochs: readonly SelectionEpochInput[] }>,
): Readonly<TimeVariantSelectionResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) throw new RangeError('params must be an object');
  const p0 = params.p0;
  const h = params.h === undefined ? 0.5 : params.h;
  const epochs = params.epochs;
  if (!isFin(p0) || p0 < 0 || p0 > 1) throw new RangeError(`p0 must be finite in [0, 1] (got ${String(p0)})`);
  if (!isFin(h) || h < 0 || h > 1) throw new RangeError(`h must be finite in [0, 1] (got ${String(h)})`);
  if (!Array.isArray(epochs) || epochs.length === 0 || epochs.length > 32) throw new RangeError('epochs must have 1..32 items');

  let totalGens = 0;
  for (let i = 0; i < epochs.length; i++) {
    const ep = epochs[i];
    if (ep === null || typeof ep !== 'object' || Array.isArray(ep)) throw new RangeError(`epochs[${i}] must be an object`);
    if (ep.label !== undefined && typeof ep.label !== 'string') throw new RangeError(`epochs[${i}].label must be a string`);
    if (typeof ep.generations !== 'number' || !Number.isInteger(ep.generations) || ep.generations < 1 || ep.generations > 5000) {
      throw new RangeError(`epochs[${i}].generations must be int in [1, 5000]`);
    }
    if (!isFin(ep.s) || ep.s < -0.95 || ep.s > 5) throw new RangeError(`epochs[${i}].s must be finite in [-0.95, 5]`);
    if (1 + ep.s <= 0 || 1 + h * ep.s <= 0) throw new RangeError(`epochs[${i}] yields non-positive fitness`);
    totalGens += ep.generations;
  }
  if (totalGens > 10_000) throw new RangeError('Total generations exceeds 10000 ceiling');

  let p = zeroNorm(p0);
  let peakP = p;
  let peakGen = 0;
  let minP = p;
  let minGen = 0;
  let curGen = 0;
  let hasIncrease = false;
  let hasDecrease = false;
  const epochSummaries: SelectionEpochSummary[] = [];

  for (let i = 0; i < epochs.length; i++) {
    const ep = epochs[i];
    const s = ep.s;
    const startGen = curGen;
    const startP = p;
    for (let step = 0; step < ep.generations; step++) {
      const q = 1 - p;
      const wBar = 1 + s * p * (p + 2 * h * q);
      const nextP = zeroNorm(Math.min(1, Math.max(0, p + (p * q * s * (p + h * (1 - 2 * p))) / wBar)));
      if (nextP > p) hasIncrease = true;
      else if (nextP < p) hasDecrease = true;
      p = nextP;
      curGen += 1;
      if (p > peakP) { peakP = p; peakGen = curGen; }
      if (p < minP) { minP = p; minGen = curGen; }
    }
    const endQ = 1 - p;
    const endWBar = 1 + s * p * (p + 2 * h * endQ);
    const summary: SelectionEpochSummary = {
      label: typeof ep.label === 'string' && ep.label.trim().length > 0 ? ep.label : `epoch_${i + 1}`,
      startGen,
      endGen: curGen,
      s: zeroNorm(s),
      startP: zeroNorm(startP),
      endP: zeroNorm(p),
      deltaP: zeroNorm(p - startP),
      meanFitnessAtEnd: zeroNorm(endWBar),
    };
    reqFin(summary as unknown as Record<string, unknown>, 'simulateTimeVariantSelection');
    epochSummaries.push(summary);
  }

  const result: TimeVariantSelectionResult = {
    initialFrequency: zeroNorm(p0),
    finalFrequency: zeroNorm(p),
    netDeltaFrequency: zeroNorm(p - p0),
    peakFrequency: zeroNorm(peakP),
    peakGeneration: peakGen,
    minFrequency: zeroNorm(minP),
    minGeneration: minGen,
    totalGenerations: curGen,
    reversedDirection: hasIncrease && hasDecrease,
    epochSummaries,
  };
  reqFin(result as unknown as Record<string, unknown>, 'simulateTimeVariantSelection');
  return deepFreeze(result);
}

export function computeSvBlindSpotMetrics(
  params: Readonly<{ readonly longReadCount: number; readonly shortReadCount: number; readonly snpArrayCount: number }>,
): Readonly<SvBlindSpotResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) throw new RangeError('params must be an object');
  const { longReadCount: lr, shortReadCount: sr, snpArrayCount: arr } = params;
  if (!isFin(lr) || lr < 1e-6 || lr > 1e9) throw new RangeError('longReadCount must be in [1e-6, 1e9]');
  if (!isFin(sr) || sr < 1e-6 || sr > lr) throw new RangeError('shortReadCount must be in [1e-6, longReadCount]');
  if (!isFin(arr) || arr < 0 || arr > sr) throw new RangeError('snpArrayCount must be in [0, shortReadCount]');
  const result: SvBlindSpotResult = {
    shortReadRecall: zeroNorm(sr / lr),
    shortReadBlindSpotFraction: zeroNorm((lr - sr) / lr),
    shortReadMissedCount: zeroNorm(lr - sr),
    snpArrayRecall: zeroNorm(arr / lr),
    snpArrayBlindSpotFraction: zeroNorm((lr - arr) / lr),
    longReadDiscoveryGainVsShortRead: zeroNorm(lr / sr),
  };
  reqFin(result as unknown as Record<string, unknown>, 'computeSvBlindSpotMetrics');
  return deepFreeze(result);
}

const VALID_SV_CLASS_SET: ReadonlySet<string> = new Set<SvClassId>([
  'deletion_50bp_plus',
  'insertion_50bp_plus',
  'vntr_tandem_repeat',
  'mobile_element_insertion',
  'inversion_complex',
]);
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const EMBARGOED_DOI_LOWER_SET: ReadonlySet<string> = new Set<string>(['10.1038/s41586-026-10358-1']);
const UNSAFE_SCHEME_OR_CTRL_RE = /(?:javascript|vbscript|data)\s*:|[\r\n\t\x00-\x1f]/i;

function assertValidUnembargoedDoi(raw: unknown, idx: number): string {
  if (typeof raw !== 'string' || UNSAFE_SCHEME_OR_CTRL_RE.test(raw) || !VALID_DOI_RE.test(raw)) {
    throw new RangeError(`benchmarks[${idx}].primaryDoi invalid`);
  }
  if (raw.endsWith('/') || raw.includes('//') || /(?:^|\/)\.\.?(?:\/|$)/.test(raw)) {
    throw new RangeError(`benchmarks[${idx}].primaryDoi non-canonical path`);
  }
  const lower = raw.toLowerCase();
  const baseDoi = lower.split(/[;?#]/)[0];
  if (EMBARGOED_DOI_LOWER_SET.has(lower) || EMBARGOED_DOI_LOWER_SET.has(baseDoi)) {
    throw new RangeError(`benchmarks[${idx}].primaryDoi is embargoed (H8-B-01)`);
  }
  for (const emb of EMBARGOED_DOI_LOWER_SET) {
    if (lower.startsWith(`${emb}/`)) {
      throw new RangeError(`benchmarks[${idx}].primaryDoi is embargoed (H8-B-01)`);
    }
  }
  return raw;
}

export function summarizeSvClassBlindSpots(
  benchmarks: readonly SvClassRecallBenchmark[] = SV_CLASS_RECALL_BENCHMARKS,
): readonly SvClassBlindSpotSummary[] {
  if (!Array.isArray(benchmarks) || benchmarks.length === 0 || benchmarks.length > 32) {
    throw new RangeError('benchmarks must have 1..32 entries');
  }
  return deepFreeze(
    benchmarks.map((e, i) => {
      if (e === null || typeof e !== 'object' || Array.isArray(e)) throw new RangeError(`benchmarks[${i}] must be an object`);
      if (typeof e.svClass !== 'string' || !VALID_SV_CLASS_SET.has(e.svClass)) {
        throw new RangeError(`benchmarks[${i}].svClass invalid: ${String(e.svClass)}`);
      }
      if (typeof e.label !== 'string' || e.label.trim().length === 0 || UNSAFE_SCHEME_OR_CTRL_RE.test(e.label)) {
        throw new RangeError(`benchmarks[${i}].label invalid`);
      }
      const sr = e.illustrativeShortReadRecallRate;
      const arr = e.illustrativeSnpArrayTagRate;
      if (!isFin(sr) || sr < 1e-6 || sr > 1) throw new RangeError(`benchmarks[${i}] shortReadRecall invalid`);
      if (!isFin(arr) || arr < 0 || arr > sr) throw new RangeError(`benchmarks[${i}] snpArrayTagRate invalid`);
      const primaryDoi =
        e.primaryDoi !== undefined
          ? assertValidUnembargoedDoi(e.primaryDoi, i)
          : '10.1038/s41586-025-09290-7';
      const row: SvClassBlindSpotSummary = {
        svClass: e.svClass,
        label: e.label,
        shortReadRecallRate: zeroNorm(sr),
        shortReadBlindSpotFraction: zeroNorm(1 - sr),
        snpArrayTagRate: zeroNorm(arr),
        snpArrayBlindSpotFraction: zeroNorm(1 - arr),
        longReadDiscoveryGainVsShortRead: zeroNorm(1 / sr),
        primaryDoi: primaryDoi as '10.1038/s41586-025-09290-7',
      };
      reqFin(row as unknown as Record<string, unknown>, 'summarizeSvClassBlindSpots');
      return row;
    }),
  );
}
