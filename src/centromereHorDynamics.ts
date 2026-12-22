/**
 * Complete human centromeric alpha-satellite higher-order repeat (HOR) array
 * diffusion, exact Garwood/Byar Poisson confidence intervals, parental-age
 * de novo mutation (DNM) split, and Yq12 heterochromatin mutability lab
 * (`./centromere-hor-dynamics`, N22-GEN-02 / m88-s22-gen-centromere-hor-dynamics).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical evolutionary chromosome-structure physics.
 */

import type { CitationRecord } from './types.js';

export interface GenomicCompartmentInput {
  readonly id: string;
  readonly label: string;
  readonly callableLengthBp: number;
  readonly ratePerBpPerGen: number;
}

export interface GenomicCompartmentResult extends GenomicCompartmentInput {
  readonly expectedDnmsPerGen: number;
  readonly foldEnrichment: number;
  readonly shareOfTotal: number;
  readonly ci95: PoissonCiResult;
}

export interface PoissonCiResult {
  readonly lambda: number;
  readonly lower: number;
  readonly upper: number;
  readonly alpha: number;
  readonly method: 'garwood' | 'byar';
}

export interface CompartmentMutabilityResult {
  readonly baselineEuchromatinRate: number;
  readonly totalExpectedDnmsPerGen: number;
  readonly totalCi95: PoissonCiResult;
  readonly compartments: readonly GenomicCompartmentResult[];
}

export interface ParentalAgeDnmInput {
  readonly paternalAge: number;
  readonly maternalAge: number;
  readonly beta0Paternal?: number;
  readonly beta0Maternal?: number;
  readonly betaPaternal?: number;
  readonly betaMaternal?: number;
}

export interface ParentalAgeDnmResult {
  readonly paternalAge: number;
  readonly maternalAge: number;
  readonly expectedPaternal: number;
  readonly expectedMaternal: number;
  readonly expectedTotal: number;
  readonly paternalShare: number;
  readonly maternalShare: number;
  readonly ci95Total: PoissonCiResult;
}

export interface HorDiffusionInput {
  readonly initialMonomers: number;
  readonly minBarrierMonomers: number;
  readonly uxoRatePerGen: number;
  readonly stepMonomers: number;
  readonly generations: number;
  readonly monomersPerHor?: number;
  readonly queryMonomers?: readonly number[];
}

export interface HorDensityPoint {
  readonly monomers: number;
  readonly kb: number;
  readonly reflectedDensity: number;
}

export interface HorDiffusionResult {
  readonly initialMonomers: number;
  readonly minBarrierMonomers: number;
  readonly generations: number;
  readonly monomersPerHor: number;
  readonly unboundedSdMonomers: number;
  readonly unboundedSdKb: number;
  readonly barrierDistanceSigmas: number;
  readonly barrierEngaged: boolean;
  readonly reflectedMeanMonomers: number;
  readonly reflectedMeanKb: number;
  readonly reflectedSdMonomers: number;
  readonly reflectedSdKb: number;
  readonly densityProfile: readonly HorDensityPoint[];
}

const z = (x: number): number => (x === 0 ? 0 : x); const denseMap = <T, U>(a: readonly T[], f: (v: T, i: number) => U): U[] => { const o = new Array<U>(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], i); return o; };

function reqFinite(v: number, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const CENTROMERE_HOR_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalEvolutionaryGenomicsOnly: true,
  clinicalAneuploidyOrReproductiveClaimsPermitted: false,
  notice:
    'Strictly non-clinical evolutionary chromosome-structure and germline mutability physics. Not for clinical aneuploidy, diagnostic, or reproductive counseling.',
});

export const CENTROMERE_HOR_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.logsdon2025nature = cit(
    'logsdon2025nature',
    'Logsdon, G. A., Ebert, P., Audano, P. A., Loftus, M., et al.',
    2025,
    'Complex genetic variation in nearly complete human genomes',
    'Nature',
    '10.1038/s41586-025-09140-6',
  );
  rec.logsdon2024nature = cit(
    'logsdon2024nature',
    'Logsdon, G. A., Rozanski, A. N., Ryabov, F., Potapova, T., et al.',
    2024,
    'The variation and evolution of complete human centromeres',
    'Nature 629:136-145',
    '10.1038/s41586-024-07278-3',
  );
  rec.porubsky2025nature = cit(
    'porubsky2025nature',
    'Porubsky, D., Dashnow, H., Sasani, T. A., Logsdon, G. A., et al.',
    2025,
    'Human de novo mutation rates from a four-generation pedigree reference',
    'Nature',
    '10.1038/s41586-025-08922-2',
  );
  return Object.freeze(rec);
})();

export const CENTROMERE_HOR_CONSTANTS = Object.freeze({
  alphaSatelliteMonomerBp: 171,
  logsdon2025Genomes: 65,
  logsdon2025Haplotypes: 130,
  logsdon2025CompleteCentromeres: 1246,
  logsdon2025MaxHorFoldRangeChr10: 37,
  logsdon2024UnalignablePct: 45.8,
  logsdon2024MinSnvFoldIncrease: 4.1,
  porubsky2025EuchromatinRate: 1.2e-8,
  porubsky2025SdRate: 2.2e-8,
  porubsky2025CentromereSnvRate: 4.94e-8,
  porubsky2025Yq12Rate: 3.86e-7,
  porubsky2025PaternalSvFraction: 28 / 41,
  garwoodThresholdLambda: 10,
});

export const DEFAULT_GENOMIC_COMPARTMENTS: readonly GenomicCompartmentInput[] = Object.freeze([
  Object.freeze({ id: 'autosomal_euchromatin', label: 'Autosomal Euchromatin', callableLengthBp: 5_500_000_000, ratePerBpPerGen: 1.2e-8 }),
  Object.freeze({ id: 'segmental_duplications', label: 'Segmental Duplications (SD)', callableLengthBp: 340_000_000, ratePerBpPerGen: 2.2e-8 }),
  Object.freeze({ id: 'centromeric_alpha_satellite', label: 'Centromeric Alpha-Satellite HOR', callableLengthBp: 90_000_000, ratePerBpPerGen: 4.94e-8 }),
  Object.freeze({ id: 'yq12_heterochromatin', label: 'Yq12 DYZ1/DYZ2 Heterochromatin', callableLengthBp: 32_000_000, ratePerBpPerGen: 3.86e-7 }),
]);

function logGamma(xx: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.001208650973866179, -0.000005395239384953,
  ];
  let x = xx;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++x;
  return -tmp + Math.log((2.5066282746310005 * ser) / xx);
}

function regularizedGammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 300; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    return Math.min(1, Math.max(0, sum * Math.exp(-x + a * Math.log(x) - gln)));
  }
  let b = x + 1 - a;
  let c = 1e30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 300; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  const q = Math.exp(-x + a * Math.log(x) - gln) * h;
  return Math.min(1, Math.max(0, 1 - q));
}

function gammaQuantile(shape: number, prob: number): number {
  if (prob <= 0) return 0;
  if (shape === 1) return -Math.log(1 - prob);
  const gln = logGamma(shape);
  if (shape < 1) {
    const logX0 = (Math.log(prob) + logGamma(shape + 1)) / shape;
    if (logX0 < -700) return 0;
    let uLo = logX0 - 1;
    while (uLo > -705 && regularizedGammaP(shape, Math.exp(uLo)) > prob) uLo -= 2;
    if (uLo <= -705 && regularizedGammaP(shape, Math.exp(-705)) >= prob) return 0;
    let uHi = logX0 + 1;
    while (uHi < 30 && regularizedGammaP(shape, Math.exp(uHi)) < prob) uHi += Math.max(1, Math.abs(uHi) * 0.25);
    let u = Math.min(uHi, Math.max(uLo, logX0));
    for (let it = 0; it < 64; it++) {
      const x = Math.exp(u);
      const err = regularizedGammaP(shape, x) - prob;
      if (err < 0) uLo = u;
      else uHi = u;
      if (Math.abs(err) <= 1e-13 * prob || uHi - uLo <= 1e-13) break;
      const du = Math.exp(shape * u - x - gln);
      const cand = du > 1e-300 ? u - err / du : 0.5 * (uLo + uHi);
      u = cand > uLo && cand < uHi ? cand : 0.5 * (uLo + uHi);
    }
    return z(Math.max(0, Math.exp(u)));
  }
  // Bracketed bisection + Newton refinement for shape > 1 with relative convergence
  let lo = 0;
  let hi = Math.max(shape + 10 * Math.sqrt(shape) + 12, 20);
  while (regularizedGammaP(shape, hi) < prob && hi < 1e9) hi *= 2;
  let x = 0.5 * (lo + hi);
  for (let it = 0; it < 64; it++) {
    const cdf = regularizedGammaP(shape, x);
    const err = cdf - prob;
    if (err < 0) lo = x;
    else hi = x;
    if (Math.abs(err) < 1e-13 || hi - lo <= 1e-13 * Math.max(x, 1e-300)) break;
    const pdf = Math.exp((shape - 1) * Math.log(Math.max(x, 1e-300)) - x - gln);
    const cand = pdf > 1e-300 ? x - err / pdf : 0.5 * (lo + hi);
    x = cand > lo && cand < hi ? cand : 0.5 * (lo + hi);
  }
  return z(Math.max(0, x));
}

function stdNormalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function erfApprox(x: number): number {
  const s = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
  return s * (1 - poly * Math.exp(-ax * ax));
}

function stdNormalCdf(x: number): number {
  return 0.5 * (1 + erfApprox(x / Math.SQRT2));
}

export function exactPoissonCi95(lambda: number): PoissonCiResult {
  const lam = reqFinite(lambda, 'lambda');
  if (lam < 0) throw new RangeError('lambda must be >= 0.');
  const alpha = 0.05;
  if (lam < CENTROMERE_HOR_CONSTANTS.garwoodThresholdLambda) {
    const lower = lam === 0 ? 0 : gammaQuantile(lam, alpha / 2);
    const upper = gammaQuantile(lam + 1, 1 - alpha / 2);
    return Object.freeze({ lambda: z(lam), lower: z(lower), upper: z(upper), alpha, method: 'garwood' });
  }
  const z975 = 1.959963984540054;
  const loBase = 1 - 1 / (9 * lam) - z975 / (3 * Math.sqrt(lam));
  const hiBase = 1 - 1 / (9 * (lam + 1)) + z975 / (3 * Math.sqrt(lam + 1));
  const lower = loBase > 0 ? lam * loBase * loBase * loBase : 0;
  const upper = reqFinite((lam + 1) * hiBase * hiBase * hiBase, 'upper');
  return Object.freeze({ lambda: z(lam), lower: z(lower), upper: z(upper), alpha, method: 'byar' });
}

export function evaluateCompartmentMutability(input?: {
  readonly compartments?: readonly GenomicCompartmentInput[];
  readonly baselineEuchromatinRate?: number;
}): CompartmentMutabilityResult {
  const list = input?.compartments ?? DEFAULT_GENOMIC_COMPARTMENTS;
  if (!Array.isArray(list) || list.length === 0) throw new RangeError('compartments must be a non-empty array.');
  const muEuch = reqFinite(input?.baselineEuchromatinRate ?? CENTROMERE_HOR_CONSTANTS.porubsky2025EuchromatinRate, 'baselineEuchromatinRate');
  if (muEuch <= 0) throw new RangeError('baselineEuchromatinRate must be > 0.');
  let total = 0;
  const prelim = denseMap(list, (c, idx) => {
    if (!c || typeof c !== 'object') throw new RangeError(`compartments[${idx}] must be an object.`);
    const len = reqFinite(c.callableLengthBp, `compartments[${idx}].callableLengthBp`);
    const rate = reqFinite(c.ratePerBpPerGen, `compartments[${idx}].ratePerBpPerGen`);
    if (len < 0 || rate < 0) throw new RangeError(`compartments[${idx}] length and rate must be >= 0.`);
    const exp = reqFinite(len * rate, `compartments[${idx}].expectedDnmsPerGen`);
    const fold = reqFinite(rate / muEuch, `compartments[${idx}].foldEnrichment`);
    total = reqFinite(total + exp, 'totalExpectedDnmsPerGen');
    return { id: String(c.id), label: String(c.label), callableLengthBp: z(len), ratePerBpPerGen: z(rate), exp, fold };
  });
  const results = prelim.map(p =>
    Object.freeze({
      id: p.id,
      label: p.label,
      callableLengthBp: p.callableLengthBp,
      ratePerBpPerGen: p.ratePerBpPerGen,
      expectedDnmsPerGen: z(p.exp),
      foldEnrichment: z(p.fold),
      shareOfTotal: total > 0 ? z(p.exp / total) : 0,
      ci95: exactPoissonCi95(p.exp),
    }),
  );
  return Object.freeze({
    baselineEuchromatinRate: z(muEuch),
    totalExpectedDnmsPerGen: z(total),
    totalCi95: exactPoissonCi95(total),
    compartments: Object.freeze(results),
  });
}

export function evaluateParentalAgeDnmSplit(input: ParentalAgeDnmInput): ParentalAgeDnmResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const ageP = reqFinite(input.paternalAge, 'paternalAge');
  const ageM = reqFinite(input.maternalAge, 'maternalAge');
  if (ageP < 12 || ageP > 85 || ageM < 12 || ageM > 85) {
    throw new RangeError('paternalAge and maternalAge must lie in [12, 85] years.');
  }
  const b0p = reqFinite(input.beta0Paternal ?? 56.0, 'beta0Paternal');
  const b0m = reqFinite(input.beta0Maternal ?? 18.5, 'beta0Maternal');
  const bp = reqFinite(input.betaPaternal ?? 1.5, 'betaPaternal');
  const bm = reqFinite(input.betaMaternal ?? 0.37, 'betaMaternal');
  if (b0p < 0 || b0m < 0) throw new RangeError('beta0Paternal and beta0Maternal must be >= 0.');
  const ep = Math.max(0, b0p + bp * (ageP - 30));
  const em = Math.max(0, b0m + bm * (ageM - 27));
  const tot = reqFinite(ep + em, 'expectedTotal');
  if (tot <= 0) throw new RangeError('Total expected DNMs (E_p + E_m) must be > 0.');
  return Object.freeze({
    paternalAge: z(ageP),
    maternalAge: z(ageM),
    expectedPaternal: z(ep),
    expectedMaternal: z(em),
    expectedTotal: z(tot),
    paternalShare: z(ep / tot),
    maternalShare: z(em / tot),
    ci95Total: exactPoissonCi95(tot),
  });
}

export function evaluateHorArrayDiffusion(input: HorDiffusionInput): HorDiffusionResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const x0 = reqFinite(input.initialMonomers, 'initialMonomers');
  const xMin = reqFinite(input.minBarrierMonomers, 'minBarrierMonomers');
  const rUxo = reqFinite(input.uxoRatePerGen, 'uxoRatePerGen');
  const dk = reqFinite(input.stepMonomers, 'stepMonomers');
  const t = reqFinite(input.generations, 'generations');
  const mHor = reqFinite(input.monomersPerHor ?? 12, 'monomersPerHor');
  if (xMin <= 0 || x0 < xMin) throw new RangeError('Require 0 < minBarrierMonomers <= initialMonomers.');
  if (rUxo < 0 || dk <= 0 || t < 0 || mHor <= 0) throw new RangeError('Invalid HOR diffusion parameters.');
  if (input.queryMonomers !== undefined && !Array.isArray(input.queryMonomers)) {
    throw new RangeError('queryMonomers must be an array.');
  }
  const kbPerMonomer = CENTROMERE_HOR_CONSTANTS.alphaSatelliteMonomerBp / 1000;
  const s = reqFinite(Math.sqrt(t * rUxo) * dk, 'unboundedSdMonomers');
  let meanRef = x0;
  let sdRef = 0;
  let distSigmas = 0;
  const barrierEngaged = s > 0 && x0 - xMin < 3 * s;
  if (s > 0) {
    const a = reqFinite((x0 - xMin) / s, 'barrierDistanceSigmas');
    distSigmas = a;
    if (a >= 9) {
      meanRef = x0;
      sdRef = s;
    } else {
      const meanShift = s * (a * (2 * stdNormalCdf(a) - 1) + 2 * stdNormalPdf(a));
      meanRef = reqFinite(xMin + meanShift, 'reflectedMeanMonomers');
      const msRatio = meanShift / s;
      sdRef = reqFinite(s * Math.sqrt(Math.max(0, 1 + a * a - msRatio * msRatio)), 'reflectedSdMonomers');
    }
  } else {
    distSigmas = x0 === xMin ? 0 : 1e6;
  }
  const queries = input.queryMonomers ?? [xMin, x0, reqFinite(x0 + Math.max(s, dk), 'defaultQueryMonomers')];
  const profile = denseMap(queries, qRaw => {
    const q = reqFinite(qRaw, 'queryMonomers[]');
    if (q < xMin) throw new RangeError('queryMonomers entries must be >= minBarrierMonomers.');
    const dens =
      s > 0
        ? (stdNormalPdf((q - x0) / s) + stdNormalPdf((q + x0 - 2 * xMin) / s)) / s
        : q === x0
          ? 1
          : 0;
    return Object.freeze({ monomers: z(q), kb: z(q * kbPerMonomer), reflectedDensity: reqFinite(dens, 'reflectedDensity') });
  });
  return Object.freeze({
    initialMonomers: z(x0),
    minBarrierMonomers: z(xMin),
    generations: z(t),
    monomersPerHor: z(mHor),
    unboundedSdMonomers: z(s),
    unboundedSdKb: z(s * kbPerMonomer),
    barrierDistanceSigmas: z(distSigmas),
    barrierEngaged,
    reflectedMeanMonomers: z(meanRef),
    reflectedMeanKb: z(meanRef * kbPerMonomer),
    reflectedSdMonomers: z(sdRef),
    reflectedSdKb: z(sdRef * kbPerMonomer),
    densityProfile: Object.freeze(profile),
  });
}

export function computeHorFoldRange(minArrayLength: number, maxArrayLength: number): number {
  const lo = reqFinite(minArrayLength, 'minArrayLength');
  const hi = reqFinite(maxArrayLength, 'maxArrayLength');
  if (lo <= 0 || hi < lo) throw new RangeError('Require 0 < minArrayLength <= maxArrayLength.');
  return reqFinite(hi / lo, 'horFoldRange');
}
