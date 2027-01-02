/**
 * Pure synchronous zero-dependency ES2022 Ancient Pathogen Virulence-Transmission
 * Attenuation ODE & Invasion Eigenvalue Simulator (`./pathogen-virulence-attenuation`).
 *
 * Educational and archaeogenetic mathematical model exploring pPCP1 `pla` copy-number
 * depletion trade-offs across historical plague pandemics (Sidhu et al. 2025) versus
 * pre-bubonic LNBA lineages (Sun et al. 2026). Strictly non-clinical and non-biosecurity.
 */
import type { CitationRecord } from './types.js';

export type AttenuationPresetId = 'lnba_pre_bubonic' | 'first_pandemic_pla_depletion' | 'second_pandemic_pla_depletion';
export type LineageContextId = 'pre_bubonic_lnba' | 'first_pandemic_bubonic_pla_depletion' | 'second_pandemic_bubonic_pla_depletion';
export type DominantStrainLabel = 'strain1_high_pla' | 'strain2_pla_depleted' | 'tie';

export interface PlaTradeOffParams {
  readonly betaMin: number; readonly betaMax: number; readonly etaBeta: number;
  readonly alphaMin: number; readonly alphaMax: number; readonly etaAlpha: number;
  readonly gamma: number;
}
export interface StrainRates {
  readonly plaCopyFraction: number; readonly beta: number; readonly alpha: number;
  readonly gamma: number; readonly removalRate: number; readonly r0: number;
  readonly meanInfectiousDuration: number; readonly infectionFatalityRatio: number;
}
export interface InvasionEigenvalueInput {
  readonly residentPlaCopyFraction: number; readonly invaderPlaCopyFraction: number;
  readonly tradeOff: PlaTradeOffParams; readonly susceptibleFractionSStar?: number;
}
export interface InvasionEigenvalueResult {
  readonly residentRates: StrainRates; readonly invaderRates: StrainRates;
  readonly residentR0: number; readonly invaderR0: number;
  readonly susceptibleThresholdSStar: number; readonly lambdaInv: number;
  readonly canInvade: boolean; readonly optimalPlaCopyFraction: number; readonly optimalR0: number;
  readonly guard: typeof PATHOGEN_ATTENUATION_GUARD;
}
export interface SimulateTwoStrainPlaOdeInput {
  readonly strain1PlaCopyFraction: number; readonly strain2PlaCopyFraction: number;
  readonly tradeOff: PlaTradeOffParams; readonly initialI1: number; readonly initialI2: number;
  readonly initialR?: number; readonly initialD?: number;
  readonly quasiExtinctionEps?: number; readonly dt?: number;
  readonly steps?: number; readonly recordStride?: number;
}
export interface OdeTrajectoryPoint {
  readonly t: number; readonly s: number; readonly i1: number; readonly i2: number;
  readonly r: number; readonly d: number;
}
export interface SimulateTwoStrainPlaOdeResult {
  readonly strain1Rates: StrainRates; readonly strain2Rates: StrainRates;
  readonly quasiExtinctionEps: number; readonly dt: number; readonly steps: number; readonly tMax: number;
  readonly maxMassConservationError: number;
  readonly strain1Extinct: boolean; readonly strain1ExtinctTime: number | null;
  readonly strain2Extinct: boolean; readonly strain2ExtinctTime: number | null;
  readonly peakI1: number; readonly peakI2: number;
  readonly cumulativeIncidence1: number; readonly cumulativeIncidence2: number;
  readonly finalAttackRate: number; readonly caseFatalityRatio: number;
  readonly dominantStrain: DominantStrainLabel;
  readonly trajectory: readonly OdeTrajectoryPoint[];
  readonly guard: typeof PATHOGEN_ATTENUATION_GUARD;
}
export interface AttenuationPresetSpec {
  readonly id: AttenuationPresetId; readonly label: string; readonly lineageContext: LineageContextId;
  readonly illustrativeSensitivityOnly: true; readonly clinicalOrBiosecurityGuidance: false;
  readonly description: string; readonly simulationInput: SimulateTwoStrainPlaOdeInput;
}
export interface AttenuationPresetRunResult {
  readonly preset: AttenuationPresetSpec;
  readonly invasion: InvasionEigenvalueResult;
  readonly simulation: SimulateTwoStrainPlaOdeResult;
  readonly guard: typeof PATHOGEN_ATTENUATION_GUARD;
}

export const PATHOGEN_ATTENUATION_GUARD = Object.freeze({
  moduleId: 'studio-45-w2-ohge-pathogen-virulence-attenuation',
  clinicalDiagnostic: false,
  biosecurityOrWetLabGuidance: false,
  illustrativeMathematicalModelOnly: true,
  noG25Fabrication: true,
  cleanRoomApache20: true,
  policyNotice: 'Educational and archaeogenetic mathematical modeling only; illustrative sensitivity presets are not clinical, epidemiological forecasting, or biosecurity guidance.',
});

export const PATHOGEN_ATTENUATION_CONSTANTS = Object.freeze({
  minDt: 1e-4, maxDt: 0.5, maxRk4CflProduct: 0.5,
  minSteps: 1, maxSteps: 20_000, maxRecordedPoints: 1001,
  defaultQuasiExtinctionEps: 1e-6, minQuasiExtinctionEps: 1e-12, maxQuasiExtinctionEps: 0.05,
  massConservationBudget: 1e-10,
});

export const PATHOGEN_ATTENUATION_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  sidhu2025: Object.freeze({
    id: 'sidhu2025',
    authors: 'Sidhu RK, Mas Fiol G, Le-Bury P, Demeure CE, Bougit E, Beau R, et al.',
    year: 2025,
    title: 'Attenuation of virulence in Yersinia pestis across three plague pandemics',
    journal: 'Science',
    doi: '10.1126/science.adt3880',
    url: 'https://doi.org/10.1126/science.adt3880',
  }),
  sun2026: Object.freeze({
    id: 'sun2026',
    authors: 'Sun B, Wu Y, Zhang D, Mu K, Guo Y, Fu S, et al.',
    year: 2026,
    title: 'A prehistoric East-Asian Yersinia pestis genome and a ~5.3 ka trans-Eurasian expansion of plague',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-026-75911-y',
    url: 'https://doi.org/10.1038/s41467-026-75911-y',
  }),
});

const z0 = (x: number): number => (x === 0 ? 0 : x);
function assertPlainObject(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) throw new RangeError(`${label} must be a plain object.`);
  return val as Record<string, unknown>;
}
function assertFinite(val: unknown, label: string, min: number, max: number, minInc = true, maxInc = true): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) throw new RangeError(`${label} must be a finite number.`);
  if ((minInc ? val < min : val <= min) || (maxInc ? val > max : val >= max)) {
    throw new RangeError(`${label} (${val}) out of bounds [${min}, ${max}].`);
  }
  return z0(val);
}
function assertSafeInt(val: unknown, label: string, min: number, max: number): number {
  const n = assertFinite(val, label, min, max);
  if (!Number.isSafeInteger(n)) throw new RangeError(`${label} must be a safe integer.`);
  return n;
}

function validateTradeOff(raw: unknown): PlaTradeOffParams {
  const o = assertPlainObject(raw, 'tradeOff');
  const betaMin = assertFinite(o.betaMin, 'tradeOff.betaMin', 0, 50, false, true);
  const betaMax = assertFinite(o.betaMax, 'tradeOff.betaMax', betaMin, 50);
  const etaBeta = assertFinite(o.etaBeta, 'tradeOff.etaBeta', 0.1, 4.0);
  const alphaMin = assertFinite(o.alphaMin, 'tradeOff.alphaMin', 0, 50);
  const alphaMax = assertFinite(o.alphaMax, 'tradeOff.alphaMax', alphaMin, 50);
  const etaAlpha = assertFinite(o.etaAlpha, 'tradeOff.etaAlpha', 0.1, 4.0);
  const gamma = assertFinite(o.gamma, 'tradeOff.gamma', 0, 50, false, true);
  return Object.freeze({ betaMin, betaMax, etaBeta, alphaMin, alphaMax, etaAlpha, gamma });
}

/** Evaluates virulence-transmission rates at a normalized pPCP1 `pla` copy fraction c in [0, 1]. */
export function evaluatePlaStrainRates(plaCopyFraction: number, tradeOff: PlaTradeOffParams): StrainRates {
  const c = assertFinite(plaCopyFraction, 'plaCopyFraction', 0, 1);
  const t = validateTradeOff(tradeOff);
  const beta = z0(t.betaMin + (t.betaMax - t.betaMin) * Math.pow(c, t.etaBeta));
  const alpha = z0(t.alphaMin + (t.alphaMax - t.alphaMin) * Math.pow(c, t.etaAlpha));
  const removalRate = z0(t.gamma + alpha);
  const r0 = z0(beta / removalRate);
  return Object.freeze({
    plaCopyFraction: c, beta, alpha, gamma: t.gamma, removalRate, r0,
    meanInfectiousDuration: z0(1 / removalRate),
    infectionFatalityRatio: z0(alpha / removalRate),
  });
}

function findOptimalPlaCopyFraction(t: PlaTradeOffParams): { cOpt: number; r0Opt: number } {
  const evalR0 = (c: number): number => (t.betaMin + (t.betaMax - t.betaMin) * Math.pow(c, t.etaBeta)) / (t.gamma + t.alphaMin + (t.alphaMax - t.alphaMin) * Math.pow(c, t.etaAlpha));
  let bestC = 0, bestR0 = evalR0(0);
  const gridN = 200;
  for (let i = 1; i <= gridN; i++) {
    const c = i / gridN, v = evalR0(c);
    if (v > bestR0) { bestR0 = v; bestC = c; }
  }
  let lo = Math.max(0, bestC - 1 / gridN), hi = Math.min(1, bestC + 1 / gridN);
  const phi = 0.6180339887498949;
  for (let iter = 0; iter < 40; iter++) {
    const m1 = hi - phi * (hi - lo), m2 = lo + phi * (hi - lo);
    if (evalR0(m1) > evalR0(m2)) hi = m2; else lo = m1;
  }
  const cMid = (lo + hi) / 2, rMid = evalR0(cMid);
  return rMid > bestR0 ? { cOpt: z0(cMid), r0Opt: z0(rMid) } : { cOpt: z0(bestC), r0Opt: z0(bestR0) };
}

/** Computes exact invasion eigenvalue lambda_inv = beta_2 * S* - (gamma_2 + alpha_2) for strain 2 invading strain 1. */
export function computeInvasionEigenvalue(input: InvasionEigenvalueInput): InvasionEigenvalueResult {
  const raw = assertPlainObject(input, 'computeInvasionEigenvalue');
  const t = validateTradeOff(raw.tradeOff);
  const residentRates = evaluatePlaStrainRates(raw.residentPlaCopyFraction as number, t);
  const invaderRates = evaluatePlaStrainRates(raw.invaderPlaCopyFraction as number, t);
  const sStar = raw.susceptibleFractionSStar === undefined
    ? z0(Math.min(1, 1 / residentRates.r0))
    : assertFinite(raw.susceptibleFractionSStar, 'susceptibleFractionSStar', 0, 1, false, true);
  const lambdaInv = z0(invaderRates.beta * sStar - invaderRates.removalRate);
  const opt = findOptimalPlaCopyFraction(t);
  return Object.freeze({
    residentRates, invaderRates, residentR0: residentRates.r0, invaderR0: invaderRates.r0,
    susceptibleThresholdSStar: sStar, lambdaInv, canInvade: lambdaInv > 1e-12,
    optimalPlaCopyFraction: opt.cOpt, optimalR0: opt.r0Opt, guard: PATHOGEN_ATTENUATION_GUARD,
  });
}

/** Integrates the coupled two-strain SIR-D ODE via bounded RK4 with conservative quasi-extinction cutoff I_k <= I_eps. */
export function simulateTwoStrainPlaOde(input: SimulateTwoStrainPlaOdeInput): SimulateTwoStrainPlaOdeResult {
  const raw = assertPlainObject(input, 'simulateTwoStrainPlaOde');
  const t = validateTradeOff(raw.tradeOff);
  const r1 = evaluatePlaStrainRates(raw.strain1PlaCopyFraction as number, t);
  const r2 = evaluatePlaStrainRates(raw.strain2PlaCopyFraction as number, t);
  const eps = raw.quasiExtinctionEps === undefined
    ? PATHOGEN_ATTENUATION_CONSTANTS.defaultQuasiExtinctionEps
    : assertFinite(raw.quasiExtinctionEps, 'quasiExtinctionEps', PATHOGEN_ATTENUATION_CONSTANTS.minQuasiExtinctionEps, PATHOGEN_ATTENUATION_CONSTANTS.maxQuasiExtinctionEps);
  const i10 = assertFinite(raw.initialI1, 'initialI1', 0, 1);
  const i20 = assertFinite(raw.initialI2, 'initialI2', 0, 1);
  if (i10 > 0 && i10 <= eps) throw new RangeError(`Positive initialI1 (${i10}) must exceed quasiExtinctionEps (${eps}).`);
  if (i20 > 0 && i20 <= eps) throw new RangeError(`Positive initialI2 (${i20}) must exceed quasiExtinctionEps (${eps}).`);
  const r0 = raw.initialR === undefined ? 0 : assertFinite(raw.initialR, 'initialR', 0, 1);
  const d0 = raw.initialD === undefined ? 0 : assertFinite(raw.initialD, 'initialD', 0, 1);
  const s0 = 1 - i10 - i20 - r0 - d0;
  if (s0 < -1e-12) throw new RangeError('Initial compartments (I1 + I2 + R + D) exceed 1.0.');
  const dt = raw.dt === undefined ? 0.05 : assertFinite(raw.dt, 'dt', PATHOGEN_ATTENUATION_CONSTANTS.minDt, PATHOGEN_ATTENUATION_CONSTANTS.maxDt);
  const maxRate = Math.max(r1.beta, r2.beta, r1.removalRate, r2.removalRate);
  if (dt * maxRate > PATHOGEN_ATTENUATION_CONSTANTS.maxRk4CflProduct) {
    throw new RangeError(`RK4 stability bound exceeded: dt * maxRate = ${(dt * maxRate).toFixed(4)} > ${PATHOGEN_ATTENUATION_CONSTANTS.maxRk4CflProduct}.`);
  }
  const steps = raw.steps === undefined ? 2000 : assertSafeInt(raw.steps, 'steps', PATHOGEN_ATTENUATION_CONSTANTS.minSteps, PATHOGEN_ATTENUATION_CONSTANTS.maxSteps);
  const minStride = Math.max(1, Math.ceil(steps / (PATHOGEN_ATTENUATION_CONSTANTS.maxRecordedPoints - 1)));
  const stride = raw.recordStride === undefined ? minStride : assertSafeInt(raw.recordStride, 'recordStride', minStride, steps);

  let s = Math.max(0, s0), i1 = i10, i2 = i20, r = r0, d = d0;
  let cum1 = i10, cum2 = i20, peakI1 = i10, peakI2 = i20;
  let ext1 = i10 === 0, ext2 = i20 === 0;
  let extTime1: number | null = ext1 ? 0 : null, extTime2: number | null = ext2 ? 0 : null;
  let maxMassErr = Math.abs(s + i1 + i2 + r + d - 1);
  const traj: OdeTrajectoryPoint[] = [Object.freeze({ t: 0, s: z0(s), i1: z0(i1), i2: z0(i2), r: z0(r), d: z0(d) })];

  const deriv = (ss: number, a1: number, a2: number): [number, number, number, number, number, number, number] => {
    const inf1 = r1.beta * ss * a1, inf2 = r2.beta * ss * a2;
    return [-(inf1 + inf2), inf1 - r1.removalRate * a1, inf2 - r2.removalRate * a2, r1.gamma * a1 + r2.gamma * a2, r1.alpha * a1 + r2.alpha * a2, inf1, inf2];
  };

  for (let step = 1; step <= steps; step++) {
    const k1 = deriv(s, i1, i2);
    const k2 = deriv(s + 0.5 * dt * k1[0], i1 + 0.5 * dt * k1[1], i2 + 0.5 * dt * k1[2]);
    const k3 = deriv(s + 0.5 * dt * k2[0], i1 + 0.5 * dt * k2[1], i2 + 0.5 * dt * k2[2]);
    const k4 = deriv(s + dt * k3[0], i1 + dt * k3[1], i2 + dt * k3[2]);
    const w = dt / 6;
    s += w * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    i1 += w * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    i2 += w * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);
    r += w * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]);
    d += w * (k1[4] + 2 * k2[4] + 2 * k3[4] + k4[4]);
    cum1 += w * (k1[5] + 2 * k2[5] + 2 * k3[5] + k4[5]);
    cum2 += w * (k1[6] + 2 * k2[6] + 2 * k3[6] + k4[6]);

    const tNow = step * dt;
    // Conservative quasi-extinction cutoff: transfer residual I_k <= I_eps to R and D preserving exact total mass = 1.
    if (!ext1 && i1 <= eps) {
      r += i1 * (r1.gamma / r1.removalRate); d += i1 * (r1.alpha / r1.removalRate);
      i1 = 0; ext1 = true; extTime1 = z0(tNow);
    }
    if (!ext2 && i2 <= eps) {
      r += i2 * (r2.gamma / r2.removalRate); d += i2 * (r2.alpha / r2.removalRate);
      i2 = 0; ext2 = true; extTime2 = z0(tNow);
    }
    if (i1 > peakI1) peakI1 = i1;
    if (i2 > peakI2) peakI2 = i2;
    const massErr = Math.abs(s + i1 + i2 + r + d - 1);
    if (massErr > maxMassErr) maxMassErr = massErr;
    if (step % stride === 0 || step === steps) {
      traj.push(Object.freeze({ t: z0(tNow), s: z0(s), i1: z0(i1), i2: z0(i2), r: z0(r), d: z0(d) }));
    }
  }

  const finalAttackRate = z0((r - r0) + (d - d0));
  const caseFatalityRatio = finalAttackRate > 0 ? z0((d - d0) / finalAttackRate) : 0;
  const dominantStrain: DominantStrainLabel = Math.abs(cum1 - cum2) <= 1e-9 ? 'tie' : cum2 > cum1 ? 'strain2_pla_depleted' : 'strain1_high_pla';
  return Object.freeze({
    strain1Rates: r1, strain2Rates: r2, quasiExtinctionEps: eps, dt, steps, tMax: z0(steps * dt),
    maxMassConservationError: z0(maxMassErr), strain1Extinct: ext1, strain1ExtinctTime: extTime1,
    strain2Extinct: ext2, strain2ExtinctTime: extTime2, peakI1: z0(peakI1), peakI2: z0(peakI2),
    cumulativeIncidence1: z0(cum1), cumulativeIncidence2: z0(cum2), finalAttackRate, caseFatalityRatio,
    dominantStrain, trajectory: Object.freeze(traj), guard: PATHOGEN_ATTENUATION_GUARD,
  });
}

export const PATHOGEN_ATTENUATION_PRESETS: Readonly<Record<AttenuationPresetId, AttenuationPresetSpec>> = Object.freeze({
  lnba_pre_bubonic: Object.freeze({
    id: 'lnba_pre_bubonic' as const,
    label: 'LNBA Pre-Bubonic Y. pestis Baseline (Illustrative)',
    lineageContext: 'pre_bubonic_lnba' as const,
    illustrativeSensitivityOnly: true as const,
    clinicalOrBiosecurityGuidance: false as const,
    description: 'Illustrative pre-bubonic Late Neolithic/Bronze Age sensitivity regime lacking ymt flea-borne amplification (Sun et al. 2026); pla depletion confers no invasion advantage over ancestral baseline.',
    simulationInput: Object.freeze({
      strain1PlaCopyFraction: 1.0, strain2PlaCopyFraction: 0.30,
      tradeOff: Object.freeze({ betaMin: 0.08, betaMax: 0.24, etaBeta: 1.20, alphaMin: 0.05, alphaMax: 0.14, etaAlpha: 0.90, gamma: 0.08 }),
      initialI1: 0.005, initialI2: 0.005, quasiExtinctionEps: 1e-5, dt: 0.05, steps: 4000, recordStride: 40,
    }),
  }),
  first_pandemic_pla_depletion: Object.freeze({
    id: 'first_pandemic_pla_depletion' as const,
    label: 'First (Justinianic) Pandemic pPCP1 pla Depletion (Illustrative)',
    lineageContext: 'first_pandemic_bubonic_pla_depletion' as const,
    illustrativeSensitivityOnly: true as const,
    clinicalOrBiosecurityGuidance: false as const,
    description: 'Illustrative First Pandemic virulence-transmission sensitivity regime (Sidhu et al. 2025) where late-stage pla copy-number depletion lowers acute mortality faster than transmission, yielding positive lambda_inv and extended host persistence.',
    simulationInput: Object.freeze({
      strain1PlaCopyFraction: 1.0, strain2PlaCopyFraction: 0.25,
      tradeOff: Object.freeze({ betaMin: 0.20, betaMax: 0.55, etaBeta: 0.35, alphaMin: 0.04, alphaMax: 0.42, etaAlpha: 1.50, gamma: 0.08 }),
      initialI1: 0.005, initialI2: 0.005, quasiExtinctionEps: 1e-5, dt: 0.05, steps: 4000, recordStride: 40,
    }),
  }),
  second_pandemic_pla_depletion: Object.freeze({
    id: 'second_pandemic_pla_depletion' as const,
    label: 'Second Pandemic Convergent pPCP1 pla Depletion (Illustrative)',
    lineageContext: 'second_pandemic_bubonic_pla_depletion' as const,
    illustrativeSensitivityOnly: true as const,
    clinicalOrBiosecurityGuidance: false as const,
    description: 'Illustrative Second Pandemic convergent pla-depletion sensitivity regime (Sidhu et al. 2025) demonstrating strong positive invasion eigenvalue lambda_inv and prolonged persistence relative to acute high-pla burnout.',
    simulationInput: Object.freeze({
      strain1PlaCopyFraction: 1.0, strain2PlaCopyFraction: 0.20,
      tradeOff: Object.freeze({ betaMin: 0.22, betaMax: 0.60, etaBeta: 0.30, alphaMin: 0.03, alphaMax: 0.48, etaAlpha: 1.60, gamma: 0.08 }),
      initialI1: 0.005, initialI2: 0.005, quasiExtinctionEps: 1e-5, dt: 0.05, steps: 4000, recordStride: 40,
    }),
  }),
});

/** Runs one of the three illustrative sensitivity presets returning invasion eigenvalue and full RK4 trajectory. */
export function runAttenuationPreset(presetId: AttenuationPresetId): AttenuationPresetRunResult {
  if (typeof presetId !== 'string' || !Object.hasOwn(PATHOGEN_ATTENUATION_PRESETS, presetId)) {
    throw new RangeError('Unknown presetId. Expected "lnba_pre_bubonic", "first_pandemic_pla_depletion", or "second_pandemic_pla_depletion".');
  }
  const preset = PATHOGEN_ATTENUATION_PRESETS[presetId];
  const si = preset.simulationInput;
  const invasion = computeInvasionEigenvalue({
    residentPlaCopyFraction: si.strain1PlaCopyFraction,
    invaderPlaCopyFraction: si.strain2PlaCopyFraction,
    tradeOff: si.tradeOff,
  });
  const simulation = simulateTwoStrainPlaOde(si);
  return Object.freeze({ preset, invasion, simulation, guard: PATHOGEN_ATTENUATION_GUARD });
}
