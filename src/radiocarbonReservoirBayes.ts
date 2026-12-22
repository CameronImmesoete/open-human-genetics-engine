/**
 * Bayesian IntCal20 / Marine20 / SHCal20 mixed-diet freshwater/marine reservoir (`Delta R`
 * + `%Marine` + `delta13C`/`delta15N` trophic mixing + `sigma_fm` uncertainty propagation)
 * radiocarbon calibrator with exact multi-modal `68.3%`/`95.4%` HPD credible intervals and
 * exact `O(k * G)` dynamic-programming ordered stratigraphic chain solver
 * (`./radiocarbon-reservoir-bayes`, N22-GEN-08 / m88-s22-gen-radiocarbon-reservoir-bayes).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * internal `cal BP` grid (`t_older > t_younger`).
 */

import {
  interpolateCalibrationCurve,
  loadRadiocarbonCurves,
  type RadiocarbonCurveTable,
} from './radiocarbonCurvesShard.js';
import type { CitationRecord } from './types.js';

export type AtmosphericCurveId = 'intcal20' | 'shcal20';

export interface TrophicMixingInput {
  readonly delta13C: number;
  readonly delta15N?: number;
  readonly terrestrialC3Delta13C?: number;
  readonly marineEndmemberDelta13C?: number;
  readonly terrestrialDelta15N?: number;
  readonly marineEndmemberDelta15N?: number;
  readonly baseFractionSigma?: number;
}

export interface TrophicMixingResult {
  readonly marineFraction: number;
  readonly marineFractionSigma: number;
  readonly carbonBasedFraction: number;
  readonly nitrogenBasedFraction: number | null;
  readonly trophicDiscrepancy: number;
}

export interface RadiocarbonCalibrationInput {
  readonly id?: string;
  readonly c14Bp: number;
  readonly c14Sigma: number;
  readonly atmosphericCurve?: AtmosphericCurveId;
  readonly marineFraction?: number;
  readonly marineFractionSigma?: number;
  readonly deltaR?: number;
  readonly deltaRSigma?: number;
  readonly freshwaterFraction?: number;
  readonly freshwaterOffsetBp?: number;
  readonly freshwaterOffsetSigma?: number;
  readonly delta13C?: number;
  readonly delta15N?: number;
  readonly gridStepYears?: number;
  readonly minCalBp?: number;
  readonly maxCalBp?: number;
}

export interface HpdInterval {
  readonly olderCalBp: number;
  readonly youngerCalBp: number;
  readonly startYearCe: number;
  readonly endYearCe: number;
  readonly probabilityMass: number;
  readonly spanYears: number;
}

export interface RadiocarbonCalibrationResult {
  readonly id: string;
  readonly atmosphericCurve: AtmosphericCurveId;
  readonly c14Bp: number;
  readonly c14Sigma: number;
  readonly marineFraction: number;
  readonly marineFractionSigma: number;
  readonly deltaR: number;
  readonly deltaRSigma: number;
  readonly freshwaterFraction: number;
  readonly freshwaterOffsetBp: number;
  readonly gridStepYears: number;
  readonly mapCalBp: number;
  readonly mapYearCe: number;
  readonly medianCalBp: number;
  readonly medianYearCe: number;
  readonly meanCalBp: number;
  readonly sdCalYears: number;
  readonly hpd68Intervals: readonly HpdInterval[];
  readonly hpd95Intervals: readonly HpdInterval[];
  readonly hpd68TotalSpanYears: number;
  readonly hpd95TotalSpanYears: number;
  readonly multimodal95: boolean;
}

export interface StratigraphicChainStratumResult {
  readonly id: string;
  readonly orderIndex: number;
  readonly unconstrainedMedianCalBp: number;
  readonly medianCalBp: number;
  readonly medianYearCe: number;
  readonly meanCalBp: number;
  readonly mapCalBp: number;
  readonly hpd68Intervals: readonly HpdInterval[];
  readonly hpd95Intervals: readonly HpdInterval[];
  readonly hpd95TotalSpanYears: number;
  readonly overlapAgreement: number;
}

export interface StratigraphicChainResult {
  readonly stratumCount: number;
  readonly gridStepYears: number;
  readonly gridMinCalBp: number;
  readonly gridMaxCalBp: number;
  readonly logOrderingEvidence: number;
  readonly agreementIndex: number;
  readonly strata: readonly StratigraphicChainStratumResult[];
}

const z0 = (v: number): number => (v === 0 ? 0 : v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const calBpToCe = (bp: number): number => z0(1950 - bp);
const FORBIDDEN_ID_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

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

export const RADIOCARBON_RESERVOIR_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.seiler2025norway = cit(
    'seiler2025norway',
    'Seiler, M., Philippsen, B., Christophersen, A., et al.',
    2025,
    'Marine reservoir effects in early Christian graves from Norway',
    'Radiocarbon 67:1-19',
    '10.1017/RDC.2025.10166',
  );
  rec.reimer2020intcal20 = cit(
    'reimer2020intcal20',
    'Reimer, P. J., Austin, W. E. N., Bard, E., et al.',
    2020,
    'The IntCal20 Northern Hemisphere Radiocarbon Age Calibration Curve (0-55 cal kBP)',
    'Radiocarbon 62(4):725-757',
    '10.1017/RDC.2020.41',
  );
  rec.heaton2020marine20 = cit(
    'heaton2020marine20',
    'Heaton, T. J., Köhler, P., Butzin, M., et al.',
    2020,
    'Marine20: The Marine Radiocarbon Age Calibration Curve (0-55,000 cal BP)',
    'Radiocarbon 62(4):779-820',
    '10.1017/RDC.2020.68',
  );
  rec.hogg2020shcal20 = cit(
    'hogg2020shcal20',
    'Hogg, A. G., Heaton, T. J., Hua, Q., et al.',
    2020,
    'SHCal20 Southern Hemisphere Calibration, 0-55,000 Years cal BP',
    'Radiocarbon 62(4):759-778',
    '10.1017/RDC.2020.59',
  );
  rec.bronkRamsey2009bayes = cit(
    'bronkRamsey2009bayes',
    'Bronk Ramsey, C.',
    2009,
    'Bayesian Analysis of Radiocarbon Dates',
    'Radiocarbon 51(1):337-360',
    '10.1017/S0033822200033865',
  );
  return Object.freeze(rec);
})();

export const RADIOCARBON_RESERVOIR_GUARD = deepFreeze({
  nonClinicalArchaeologicalChronologyOnly: true as const,
  clinicalClaimsPermitted: false as const,
  embargoGuardRuleId: 'H8-B-01' as const,
  curveLicense: 'CC-BY-4.0' as const,
  minCalBp: 0 as const,
  maxCalBp: 14_000 as const,
  maxChainStrata: 32 as const,
});

/**
 * Estimate dietary marine fraction `f_m` and its uncertainty `sigma_fm` from bone collagen
 * `delta13C` (and optional `delta15N` trophic enrichment check) via linear two-endmember mixing.
 */
export function estimateDietaryMarineFraction(input: TrophicMixingInput): TrophicMixingResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  const d13 = input.delta13C;
  const terr13 = input.terrestrialC3Delta13C ?? -21.0;
  const mar13 = input.marineEndmemberDelta13C ?? -12.0;
  const baseSig = input.baseFractionSigma ?? 0.08;
  for (const [k, v] of [['delta13C', d13], ['terrestrialC3Delta13C', terr13], ['marineEndmemberDelta13C', mar13], ['baseFractionSigma', baseSig]] as const) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${k} must be finite`);
  }
  if (d13 < -35 || d13 > -5) throw new RangeError('delta13C must be in [-35, -5] permil');
  if (Math.abs(mar13 - terr13) < 1.0) throw new RangeError('Endmember delta13C span must be >= 1.0 permil');
  if (baseSig < 0 || baseSig > 0.5) throw new RangeError('baseFractionSigma must be in [0, 0.5]');

  const fC = clamp((d13 - terr13) / (mar13 - terr13), 0, 1);
  let fN: number | null = null;
  let fFinal = fC;
  let disc = 0;
  if (input.delta15N !== undefined) {
    const d15 = input.delta15N;
    const terr15 = input.terrestrialDelta15N ?? 8.5;
    const mar15 = input.marineEndmemberDelta15N ?? 17.5;
    if (typeof d15 !== 'number' || !Number.isFinite(d15) || d15 < 0 || d15 > 28) {
      throw new RangeError('delta15N must be finite in [0, 28] permil');
    }
    if (!Number.isFinite(terr15) || !Number.isFinite(mar15) || Math.abs(mar15 - terr15) < 1.0) {
      throw new RangeError('Invalid delta15N endmembers');
    }
    fN = clamp((d15 - terr15) / (mar15 - terr15), 0, 1);
    fFinal = clamp(0.7 * fC + 0.3 * fN, 0, 1);
    disc = Math.abs(fC - fN);
  }
  const sigmaFm = clamp(Math.hypot(baseSig, 0.35 * disc), 0.01, 0.5);
  return deepFreeze({
    marineFraction: z0(fFinal),
    marineFractionSigma: z0(sigmaFm),
    carbonBasedFraction: z0(fC),
    nitrogenBasedFraction: fN === null ? null : z0(fN),
    trophicDiscrepancy: z0(disc),
  });
}

interface ValidatedDateSpec {
  readonly id: string;
  readonly atmId: AtmosphericCurveId;
  readonly atmCurve: RadiocarbonCurveTable;
  readonly marCurve: RadiocarbonCurveTable;
  readonly c14Bp: number;
  readonly c14Sigma: number;
  readonly fm: number;
  readonly sigmaFm: number;
  readonly deltaR: number;
  readonly deltaRSigma: number;
  readonly fFresh: number;
  readonly freshOffset: number;
  readonly freshSigma: number;
  readonly step: number;
  readonly minBp: number;
  readonly maxBp: number;
}

function validateDateInput(input: RadiocarbonCalibrationInput, idx = 0): ValidatedDateSpec {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  let id = `date_${idx}`;
  if (input.id !== undefined) {
    if (
      typeof input.id !== 'string' ||
      input.id.trim().length === 0 ||
      input.id.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(input.id) ||
      FORBIDDEN_ID_KEYS.has(input.id)
    ) {
      throw new RangeError('id must be a non-empty string (<= 128 chars) without control characters');
    }
    id = input.id;
  }
  const { c14Bp, c14Sigma } = input;
  if (typeof c14Bp !== 'number' || !Number.isFinite(c14Bp) || c14Bp < 0 || c14Bp > 13_500) {
    throw new RangeError('c14Bp must be finite in [0, 13500]');
  }
  if (typeof c14Sigma !== 'number' || !Number.isFinite(c14Sigma) || c14Sigma <= 0 || c14Sigma > 1000) {
    throw new RangeError('c14Sigma must be finite in (0, 1000]');
  }
  const atmId: AtmosphericCurveId = input.atmosphericCurve ?? 'intcal20';
  if (atmId !== 'intcal20' && atmId !== 'shcal20') {
    throw new RangeError(`Invalid atmosphericCurve "${String(atmId)}"`);
  }
  let fm = input.marineFraction;
  let sigmaFm = input.marineFractionSigma;
  if (fm === undefined && input.delta13C !== undefined) {
    const est = estimateDietaryMarineFraction({ delta13C: input.delta13C, delta15N: input.delta15N });
    fm = est.marineFraction;
    sigmaFm = sigmaFm ?? est.marineFractionSigma;
  }
  fm = fm ?? 0;
  sigmaFm = sigmaFm ?? 0;
  if (!Number.isFinite(fm) || fm < 0 || fm > 1) throw new RangeError('marineFraction must be finite in [0, 1]');
  if (!Number.isFinite(sigmaFm) || sigmaFm < 0 || sigmaFm > 0.5) throw new RangeError('marineFractionSigma must be finite in [0, 0.5]');

  const deltaR = input.deltaR ?? 0;
  const deltaRSigma = input.deltaRSigma ?? 0;
  const fFresh = input.freshwaterFraction ?? 0;
  const freshOffset = input.freshwaterOffsetBp ?? 0;
  const freshSigma = input.freshwaterOffsetSigma ?? 0;
  if (!Number.isFinite(deltaR) || Math.abs(deltaR) > 2000) throw new RangeError('deltaR must be finite in [-2000, 2000]');
  if (!Number.isFinite(deltaRSigma) || deltaRSigma < 0 || deltaRSigma > 1000) throw new RangeError('deltaRSigma must be finite in [0, 1000]');
  if (!Number.isFinite(fFresh) || fFresh < 0 || fFresh > 1 || fm + fFresh > 1 + 1e-9) {
    throw new RangeError('freshwaterFraction must be in [0, 1] with marineFraction + freshwaterFraction <= 1');
  }
  if (!Number.isFinite(freshOffset) || freshOffset < 0 || freshOffset > 3000) throw new RangeError('freshwaterOffsetBp out of range');
  if (!Number.isFinite(freshSigma) || freshSigma < 0 || freshSigma > 1000) throw new RangeError('freshwaterOffsetSigma out of range');

  const step = input.gridStepYears ?? 5;
  if (!Number.isInteger(step) || step < 1 || step > 50) throw new RangeError('gridStepYears must be an integer in [1, 50]');

  const curves = loadRadiocarbonCurves();
  const atmCurve = atmId === 'intcal20' ? curves.intcal20 : curves.shcal20;
  const marCurve = curves.marine20;
  const fAtm = Math.max(0, 1 - fm - fFresh);

  const mixedMeanAndSigma = (bp: number): { mu: number; sig: number } => {
    const atm = interpolateCalibrationCurve(atmCurve, bp);
    const mar = interpolateCalibrationCurve(marCurve, bp);
    const marAdj = mar.c14Bp + deltaR;
    const mu = fAtm * atm.c14Bp + fm * marAdj + fFresh * (atm.c14Bp + freshOffset);
    const diff = marAdj - atm.c14Bp;
    const v =
      c14Sigma * c14Sigma +
      (fAtm + fFresh) * (fAtm + fFresh) * atm.c14Sigma * atm.c14Sigma +
      fm * fm * (mar.c14Sigma * mar.c14Sigma + deltaRSigma * deltaRSigma) +
      fFresh * fFresh * freshSigma * freshSigma +
      sigmaFm * sigmaFm * diff * diff;
    return { mu, sig: Math.sqrt(Math.max(1e-9, v)) };
  };

  const end14k = mixedMeanAndSigma(14_000);
  if (c14Bp > end14k.mu + 4 * end14k.sig) {
    throw new RangeError(
      `c14Bp (${c14Bp}) exceeds Holocene calibration curve support at 14,000 cal BP (max ~${Math.round(end14k.mu + 4 * end14k.sig)} 14C BP)`,
    );
  }

  let autoMin = 0;
  let autoMax = 14_000;
  let fullMinAbsZ = Infinity;
  let loHit = 14_000;
  let hiHit = 0;
  for (let bp = 0; bp <= 14_000; bp += 10) {
    const { mu, sig } = mixedMeanAndSigma(bp);
    const absZ = Math.abs(c14Bp - mu) / sig;
    if (absZ < fullMinAbsZ) fullMinAbsZ = absZ;
    if (absZ <= 12) {
      if (bp < loHit) loHit = bp;
      if (bp > hiHit) hiHit = bp;
    }
  }
  if (fullMinAbsZ > 5) {
    throw new RangeError(
      `c14Bp (${c14Bp}) falls outside Holocene calibration curve support (min |z| = ${fullMinAbsZ.toFixed(2)} > 5)`,
    );
  }
  if (input.minCalBp === undefined || input.maxCalBp === undefined) {
    if (loHit <= hiHit) {
      const pad = Math.max(400, 6 * c14Sigma);
      autoMin = Math.max(0, Math.floor((loHit - pad) / step) * step);
      autoMax = Math.min(14_000, Math.ceil((hiHit + pad) / step) * step);
    }
  }

  let minBp: number;
  if (input.minCalBp !== undefined) {
    if (typeof input.minCalBp !== 'number' || !Number.isFinite(input.minCalBp) || input.minCalBp < 0 || input.minCalBp > 14_000) {
      throw new RangeError('minCalBp must be finite in [0, 14000]');
    }
    minBp = input.minCalBp;
  } else {
    minBp = autoMin;
  }

  let maxBp: number;
  if (input.maxCalBp !== undefined) {
    if (typeof input.maxCalBp !== 'number' || !Number.isFinite(input.maxCalBp) || input.maxCalBp < 0 || input.maxCalBp > 14_000) {
      throw new RangeError('maxCalBp must be finite in [0, 14000]');
    }
    maxBp = input.maxCalBp;
  } else {
    maxBp = autoMax;
  }
  if (maxBp - minBp < step) {
    throw new RangeError('Invalid cal BP grid bounds (require maxCalBp - minCalBp >= gridStepYears)');
  }
  if (input.minCalBp !== undefined || input.maxCalBp !== undefined) {
    let winMinZ = Infinity;
    for (let bp = minBp; bp <= maxBp; bp += step) {
      const { mu, sig } = mixedMeanAndSigma(bp);
      const absZ = Math.abs(c14Bp - mu) / sig;
      if (absZ < winMinZ) winMinZ = absZ;
    }
    if (winMinZ > 5) {
      throw new RangeError(
        `c14Bp (${c14Bp}) falls outside requested [${minBp}, ${maxBp}] cal BP support (min |z| = ${winMinZ.toFixed(2)} > 5)`,
      );
    }
  }
  return {
    id,
    atmId,
    atmCurve,
    marCurve,
    c14Bp,
    c14Sigma,
    fm,
    sigmaFm,
    deltaR,
    deltaRSigma,
    fFresh,
    freshOffset,
    freshSigma,
    step,
    minBp,
    maxBp,
  };
}

/** Evaluate exact normalized Gaussian mixed-reservoir likelihood over a `cal BP` grid. */
function computeLogLikelihoodOnGrid(spec: ValidatedDateSpec, gridBp: Float64Array): Float64Array {
  const G = gridBp.length;
  const logL = new Float64Array(G);
  const fAtm = Math.max(0, 1 - spec.fm - spec.fFresh);
  for (let i = 0; i < G; i++) {
    const bp = gridBp[i];
    const atm = interpolateCalibrationCurve(spec.atmCurve, bp);
    const mar = interpolateCalibrationCurve(spec.marCurve, bp);
    const marAdj = mar.c14Bp + spec.deltaR;
    const muMix = fAtm * atm.c14Bp + spec.fm * marAdj + spec.fFresh * (atm.c14Bp + spec.freshOffset);
    const diffMarAtm = marAdj - atm.c14Bp;
    const totalVar =
      spec.c14Sigma * spec.c14Sigma +
      (fAtm + spec.fFresh) * (fAtm + spec.fFresh) * atm.c14Sigma * atm.c14Sigma +
      spec.fm * spec.fm * (mar.c14Sigma * mar.c14Sigma + spec.deltaRSigma * spec.deltaRSigma) +
      spec.fFresh * spec.fFresh * spec.freshSigma * spec.freshSigma +
      spec.sigmaFm * spec.sigmaFm * diffMarAtm * diffMarAtm;
    const r = spec.c14Bp - muMix;
    logL[i] = -0.5 * Math.log(totalVar) - (0.5 * r * r) / totalVar;
  }
  return logL;
}

function normalizeLogProbs(logP: Float64Array): Float64Array {
  let maxV = -Infinity;
  for (let i = 0; i < logP.length; i++) if (logP[i] > maxV) maxV = logP[i];
  const p = new Float64Array(logP.length);
  let sum = 0;
  for (let i = 0; i < logP.length; i++) {
    const v = Math.exp(logP[i] - maxV);
    p[i] = v;
    sum += v;
  }
  if (!(sum > 0) || !Number.isFinite(sum)) throw new RangeError('Radiocarbon posterior collapsed to zero mass');
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return p;
}

function extractHpdIntervals(gridBp: Float64Array, probs: Float64Array, targetMass: number, step: number): HpdInterval[] {
  const G = gridBp.length;
  const order = Array.from({ length: G }, (_, i) => i).sort((a, b) => probs[b] - probs[a]);
  const inSet = new Uint8Array(G);
  let acc = 0;
  for (const idx of order) {
    inSet[idx] = 1;
    acc += probs[idx];
    if (acc >= targetMass) break;
  }
  const intervals: HpdInterval[] = [];
  let i = 0;
  while (i < G) {
    if (inSet[i] === 0) {
      i++;
      continue;
    }
    const start = i;
    let mass = 0;
    while (i < G && inSet[i] === 1) {
      mass += probs[i];
      i++;
    }
    const end = i - 1;
    const youngerBp = Math.max(gridBp[0], gridBp[start] - step * 0.5);
    const olderBp = Math.min(gridBp[G - 1], gridBp[end] + step * 0.5);
    intervals.push({
      olderCalBp: z0(olderBp),
      youngerCalBp: z0(youngerBp),
      startYearCe: calBpToCe(olderBp),
      endYearCe: calBpToCe(youngerBp),
      probabilityMass: z0(mass),
      spanYears: z0(olderBp - youngerBp),
    });
  }
  intervals.sort((a, b) => b.olderCalBp - a.olderCalBp);
  return intervals;
}

function summarizePosterior(gridBp: Float64Array, probs: Float64Array, step: number): {
  mapCalBp: number;
  medianCalBp: number;
  meanCalBp: number;
  sdCalYears: number;
  hpd68: HpdInterval[];
  hpd95: HpdInterval[];
  span68: number;
  span95: number;
} {
  let mapIdx = 0;
  let mean = 0;
  let cum = 0;
  let median = gridBp[0];
  let foundMed = false;
  for (let i = 0; i < gridBp.length; i++) {
    if (probs[i] > probs[mapIdx]) mapIdx = i;
    mean += gridBp[i] * probs[i];
    cum += probs[i];
    if (!foundMed && cum >= 0.5) {
      median = gridBp[i];
      foundMed = true;
    }
  }
  let vAcc = 0;
  for (let i = 0; i < gridBp.length; i++) {
    const d = gridBp[i] - mean;
    vAcc += d * d * probs[i];
  }
  const hpd68 = extractHpdIntervals(gridBp, probs, 0.682689492, step);
  const hpd95 = extractHpdIntervals(gridBp, probs, 0.954499736, step);
  const span68 = hpd68.reduce((s, iv) => s + iv.spanYears, 0);
  const span95 = hpd95.reduce((s, iv) => s + iv.spanYears, 0);
  return {
    mapCalBp: z0(gridBp[mapIdx]),
    medianCalBp: z0(median),
    meanCalBp: z0(mean),
    sdCalYears: z0(Math.sqrt(Math.max(0, vAcc))),
    hpd68,
    hpd95,
    span68: z0(span68),
    span95: z0(span95),
  };
}

/**
 * Calibrate a single uncalibrated radiocarbon (`14C BP`) measurement against IntCal20/SHCal20
 * and Marine20 with exact `Delta R` + `%Marine` + `sigma_fm` + freshwater reservoir propagation.
 */
export function calibrateRadiocarbonDate(input: RadiocarbonCalibrationInput): RadiocarbonCalibrationResult {
  const spec = validateDateInput(input);
  const G = Math.floor((spec.maxBp - spec.minBp) / spec.step) + 1;
  const gridBp = new Float64Array(G);
  for (let i = 0; i < G; i++) gridBp[i] = spec.minBp + i * spec.step;
  const probs = normalizeLogProbs(computeLogLikelihoodOnGrid(spec, gridBp));
  const s = summarizePosterior(gridBp, probs, spec.step);
  return deepFreeze({
    id: spec.id,
    atmosphericCurve: spec.atmId,
    c14Bp: z0(spec.c14Bp),
    c14Sigma: z0(spec.c14Sigma),
    marineFraction: z0(spec.fm),
    marineFractionSigma: z0(spec.sigmaFm),
    deltaR: z0(spec.deltaR),
    deltaRSigma: z0(spec.deltaRSigma),
    freshwaterFraction: z0(spec.fFresh),
    freshwaterOffsetBp: z0(spec.freshOffset),
    gridStepYears: spec.step,
    mapCalBp: s.mapCalBp,
    mapYearCe: calBpToCe(s.mapCalBp),
    medianCalBp: s.medianCalBp,
    medianYearCe: calBpToCe(s.medianCalBp),
    meanCalBp: s.meanCalBp,
    sdCalYears: s.sdCalYears,
    hpd68Intervals: s.hpd68,
    hpd95Intervals: s.hpd95,
    hpd68TotalSpanYears: s.span68,
    hpd95TotalSpanYears: s.span95,
    multimodal95: s.hpd95.length > 1,
  });
}

/**
 * Exact `O(k * G)` forward-backward dynamic-programming Bayesian calibrator for an ordered
 * archaeological stratigraphic sequence (`strata[0]` strictly older than `strata[1]`, ...,
 * `t_0 > t_1 > ... > t_{k-1}` in `cal BP`). Zero MCMC sampling noise.
 */
export function calibrateOrderedStratigraphicChain(
  inputs: readonly RadiocarbonCalibrationInput[],
  options: { readonly gridStepYears?: number } = {},
): StratigraphicChainResult {
  if (!Array.isArray(inputs) || inputs.length < 2 || inputs.length > RADIOCARBON_RESERVOIR_GUARD.maxChainStrata) {
    throw new RangeError(`Stratigraphic chain requires between 2 and ${RADIOCARBON_RESERVOIR_GUARD.maxChainStrata} dates`);
  }
  const step = options.gridStepYears ?? 5;
  if (!Number.isInteger(step) || step < 1 || step > 50) throw new RangeError('gridStepYears must be an integer in [1, 50]');
  const specs = inputs.map((inp, idx) => validateDateInput({ ...inp, gridStepYears: step }, idx));
  let minBp = Infinity;
  let maxBp = -Infinity;
  for (const sp of specs) {
    if (sp.minBp < minBp) minBp = sp.minBp;
    if (sp.maxBp > maxBp) maxBp = sp.maxBp;
  }
  const G = Math.floor((maxBp - minBp) / step) + 1;
  if (G <= specs.length) throw new RangeError('Calibration grid too coarse for strict stratigraphic ordering');
  const gridBp = new Float64Array(G);
  for (let i = 0; i < G; i++) gridBp[i] = minBp + i * step;

  const K = specs.length;
  const logAdd = (a: number, b: number): number => {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    return a >= b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
  };
  const logSumArray = (arr: Float64Array): number => {
    let m = -Infinity;
    for (let i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i];
    if (m === -Infinity) return -Infinity;
    let s = 0;
    for (let i = 0; i < arr.length; i++) if (arr[i] > -Infinity) s += Math.exp(arr[i] - m);
    return m + Math.log(s);
  };

  // Normalized log-likelihood arrays logLik[k][g] (grid index g increases with older cal BP)
  const logLik: Float64Array[] = [];
  const lik: Float64Array[] = [];
  for (let k = 0; k < K; k++) {
    const rawL = computeLogLikelihoodOnGrid(specs[k], gridBp);
    const lse = logSumArray(rawL);
    const normLog = new Float64Array(G);
    const prob = new Float64Array(G);
    for (let g = 0; g < G; g++) {
      normLog[g] = rawL[g] - lse;
      prob[g] = Math.exp(normLog[g]);
    }
    logLik.push(normLog);
    lik.push(prob);
  }
  const uncMedians = lik.map(p => summarizePosterior(gridBp, p, step).medianCalBp);

  // Exact log-space forward pass: logFwd[k][g] = log P(t_0 > ... > t_k = gridBp[g] | data_0..k)
  const logFwd: Float64Array[] = Array.from({ length: K }, () => new Float64Array(G).fill(-Infinity));
  for (let g = 0; g < G; g++) logFwd[0][g] = logLik[0][g];
  for (let k = 1; k < K; k++) {
    let logSuffix = -Infinity;
    for (let g = G - 1; g >= 0; g--) {
      logFwd[k][g] = logSuffix === -Infinity ? -Infinity : logLik[k][g] + logSuffix;
      logSuffix = logAdd(logSuffix, logFwd[k - 1][g]);
    }
    if (logSumArray(logFwd[k]) === -Infinity) {
      throw new RangeError('Stratigraphic ordering has zero posterior support against radiocarbon likelihoods');
    }
  }
  const logEv = logSumArray(logFwd[K - 1]);
  if (!Number.isFinite(logEv)) {
    throw new RangeError('Stratigraphic ordering has zero posterior support against radiocarbon likelihoods');
  }

  // Exact log-space backward pass: logBwd[k][g] = log P(data_{k+1..K-1}, t_k > ... > t_{K-1} | t_k = gridBp[g])
  const logBwd: Float64Array[] = Array.from({ length: K }, () => new Float64Array(G).fill(-Infinity));
  logBwd[K - 1].fill(0);
  for (let k = K - 2; k >= 0; k--) {
    let logPrefix = -Infinity;
    for (let g = 0; g < G; g++) {
      logBwd[k][g] = logPrefix;
      const term = logBwd[k + 1][g] === -Infinity ? -Infinity : logLik[k + 1][g] + logBwd[k + 1][g];
      logPrefix = logAdd(logPrefix, term);
    }
  }

  const strata: StratigraphicChainStratumResult[] = [];
  let agrProd = 1;
  for (let k = 0; k < K; k++) {
    const logPost = new Float64Array(G);
    for (let g = 0; g < G; g++) {
      logPost[g] =
        logFwd[k][g] === -Infinity || logBwd[k][g] === -Infinity ? -Infinity : logFwd[k][g] + logBwd[k][g];
    }
    const post = normalizeLogProbs(logPost);
    const sumry = summarizePosterior(gridBp, post, step);
    let overlap = 0;
    for (let g = 0; g < G; g++) overlap += Math.sqrt(lik[k][g] * post[g]);
    agrProd *= Math.max(1e-6, overlap);
    strata.push({
      id: specs[k].id,
      orderIndex: k,
      unconstrainedMedianCalBp: uncMedians[k],
      medianCalBp: sumry.medianCalBp,
      medianYearCe: calBpToCe(sumry.medianCalBp),
      meanCalBp: sumry.meanCalBp,
      mapCalBp: sumry.mapCalBp,
      hpd68Intervals: sumry.hpd68,
      hpd95Intervals: sumry.hpd95,
      hpd95TotalSpanYears: sumry.span95,
      overlapAgreement: z0(overlap),
    });
  }

  return deepFreeze({
    stratumCount: K,
    gridStepYears: step,
    gridMinCalBp: z0(minBp),
    gridMaxCalBp: z0(maxBp),
    logOrderingEvidence: z0(logEv),
    agreementIndex: z0(Math.pow(agrProd, 1 / K)),
    strata,
  });
}
