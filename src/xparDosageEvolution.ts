/**
 * Human extended pseudoautosomal region 1 (`ePAR`, ~115 kb LTR6B NAHR across
 * >= 18 independent origins and 9 Y-haplogroups) and unified X-chromosome
 * inactivation (XCI) escape dosage-compensation variance (`XI_combined(e)`)
 * engine (`./xpar-dosage-evolution`, N22-GEN-03 / m88-s22-gen-xpar-dosage-evolution).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical evolutionary genetics.
 */

import type { CitationRecord } from './types.js';

export interface SexRatioNeInput {
  readonly femaleNe: number;
  readonly maleNe: number;
}

export interface SexRatioNeResult {
  readonly femaleNe: number;
  readonly maleNe: number;
  readonly femaleToMaleRatio: number;
  readonly neAutosomal: number;
  readonly neX: number;
  readonly ratioNeXToNeA: number;
  readonly lowerAsymptote: number;
  readonly upperAsymptote: number;
}

export interface XciDosageInput {
  readonly escapeFraction: number;
  readonly alleleFreq?: number;
  readonly ohnoUpregulation?: number;
  readonly chrXVariantFraction?: number;
  readonly observedXi?: number;
}

export interface XciDosageResult {
  readonly escapeFraction: number;
  readonly femaleHomozygoteDosage: number;
  readonly alleleFreq: number;
  readonly ohnoUpregulation: number;
  readonly chrXVariantFraction: number;
  readonly maleGeneticVariance: number;
  readonly femaleGeneticVariance: number;
  readonly maleToFemalePerSnpVarianceRatio: number;
  readonly xiMale: number;
  readonly xiFemale: number;
  readonly xiCombined: number;
  readonly estimatedOhnoUpregulation: number | null;
}

export interface EparCrossoverInput {
  readonly canonicalPar1Mb?: number;
  readonly extensionKb?: number;
  readonly yHaplogroup?: string;
}

export interface EparCrossoverResult {
  readonly yHaplogroup: string;
  readonly canonicalPar1Mb: number;
  readonly extensionKb: number;
  readonly extendedPar1Mb: number;
  readonly canonicalDensityCmPerMb: number;
  readonly extendedDensityCmPerMb: number;
  readonly fractionalDensityDilution: number;
  readonly extensionRecombinationProb: number;
  readonly extensionExpectedCm: number;
  readonly uniformCrossoverNullBaseline: true;
  readonly hotspotCaveat: string;
}

export interface XparNeutralPreset {
  readonly id: string;
  readonly label: string;
  readonly traitType: 'anthropometric' | 'demographic';
  readonly femaleNe: number;
  readonly maleNe: number;
  readonly escapeFraction: number;
  readonly observedXi: number;
  readonly notes: string;
}

const z = (x: number): number => (x === 0 ? 0 : x);

function reqFinite(v: number, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const XPAR_DOSAGE_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalEvolutionaryGenomicsOnly: true,
  individualXciSkewingOrFertilityCounselingPermitted: false,
  neutralAnthropometricAndDemographicPresetsOnly: true,
  notice:
    'Strictly non-clinical population-genetics and evolutionary dosage-compensation modeling. Hard-forbids individual XX XCI skewing diagnosis, X-linked disease risk, or male fertility counseling.',
});

export const XPAR_DOSAGE_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.poriswanish2025ajhg = cit(
    'poriswanish2025ajhg',
    'Poriswanish, N., Eales, J., Xu, X., Scannali, D., et al.',
    2025,
    'Multiple origins and phenotypic implications of an extended human pseudoautosomal region shown by analysis of the UK Biobank',
    'The American Journal of Human Genetics',
    '10.1016/j.ajhg.2025.01.026',
  );
  rec.fu2025ajhg = cit(
    'fu2025ajhg',
    'Fu, Y., Kenttamies, A., Ruotsalainen, S., Pirinen, M., Tukiainen, T.',
    2025,
    'Role of X chromosome and dosage-compensation mechanisms in complex trait genetics',
    'The American Journal of Human Genetics',
    '10.1016/j.ajhg.2025.04.004',
  );
  return Object.freeze(rec);
})();

export const XPAR_DOSAGE_CONSTANTS = Object.freeze({
  canonicalPar1Mb: 2.7,
  eparExtensionKb: 115,
  eparTotalMb: 2.815,
  ukbMenSampled: 218000,
  eparIncidencePct: 0.77,
  eparDeletionPct: 0.02,
  minIndependentOrigins: 18,
  distinctYHaplogroups: 9,
  i2aDominantSharePct: 90,
  fu2025TraitCount: 48,
  fu2025ObservedMedianXi: 0.034,
  fu2025ObservedXiCi95: Object.freeze([0.029, 0.041] as const),
  fu2025ExpectedXiXeqA: 0.013,
  fu2025ExpectedXiXeqAA: 0.052,
  fu2025HeightChrXH2UkbPct: 2.89,
  fu2025HeightChrXH2FinnGenPct: 3.04,
  defaultChrXVariantFractionPhi: (0.013 * 8) / 3,
});

export const EPAR_Y_HAPLOGROUP_ORIGINS: readonly string[] = Object.freeze([
  'I2a', 'R1b', 'R1a', 'E1b', 'G2a', 'J1', 'J2', 'N1a', 'Q1',
]);

export const XPAR_NEUTRAL_PRESETS: readonly XparNeutralPreset[] = Object.freeze([
  Object.freeze({
    id: 'height_ukb_finngen',
    label: 'Standing Height (UKB / FinnGen Neutral Anthropometric Benchmark)',
    traitType: 'anthropometric',
    femaleNe: 10000,
    maleNe: 10000,
    escapeFraction: 0.15,
    observedXi: 0.034,
    notes: 'Neutral quantitative-trait chrX heritability benchmark (2.89% UKB, 3.04% FinnGen; Fu et al. 2025).',
  }),
  Object.freeze({
    id: 'equal_sex_ratio_demography',
    label: 'Equal Effective Sex Ratio (1:1)',
    traitType: 'demographic',
    femaleNe: 5000,
    maleNe: 5000,
    escapeFraction: 0,
    observedXi: 0.013,
    notes: 'Canonical Wright-Caballero R_XA = 3/4 = 0.7500 baseline.',
  }),
  Object.freeze({
    id: 'male_reproductive_skew_4to1',
    label: 'Female-Biased Effective Breeding Ratio (4:1)',
    traitType: 'demographic',
    femaleNe: 8000,
    maleNe: 2000,
    escapeFraction: 0,
    observedXi: 0.034,
    notes: 'Elevated X-to-autosome effective size ratio R_XA = 0.9375 under stronger male reproductive variance.',
  }),
]);

export function computeSexRatioNeXToNeA(input: SexRatioNeInput): SexRatioNeResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const nf = reqFinite(input.femaleNe, 'femaleNe');
  const nm = reqFinite(input.maleNe, 'maleNe');
  if (nf <= 0 || nm <= 0) throw new RangeError('femaleNe and maleNe must both be > 0.');
  const maxN = Math.max(nf, nm);
  const rf = nf / maxN;
  const rm = nm / maxN;
  const neA = reqFinite(maxN * ((4 * rf * rm) / (rf + rm)), 'neAutosomal');
  const neX = reqFinite(maxN * ((9 * rf * rm) / (2 * (2 * rm + rf))), 'neX');
  const ratio = reqFinite((9 * (rf + rm)) / (8 * (2 * rm + rf)), 'ratioNeXToNeA');
  const fToM = reqFinite(nf / nm, 'femaleToMaleRatio');
  return Object.freeze({
    femaleNe: z(nf),
    maleNe: z(nm),
    femaleToMaleRatio: z(fToM),
    neAutosomal: z(neA),
    neX: z(neX),
    ratioNeXToNeA: z(ratio),
    lowerAsymptote: 9 / 16,
    upperAsymptote: 9 / 8,
  });
}

export function evaluateXciDosageVariance(input: XciDosageInput): XciDosageResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const e = reqFinite(input.escapeFraction, 'escapeFraction');
  if (e < 0 || e > 1) throw new RangeError('escapeFraction must lie in [0, 1].');
  const p = reqFinite(input.alleleFreq ?? 0.5, 'alleleFreq');
  if (p <= 0 || p >= 1) throw new RangeError('alleleFreq must lie strictly in (0, 1).');
  const u = reqFinite(input.ohnoUpregulation ?? 1.0, 'ohnoUpregulation');
  if (u <= 0) throw new RangeError('ohnoUpregulation must be > 0.');
  const phi = reqFinite(input.chrXVariantFraction ?? XPAR_DOSAGE_CONSTANTS.defaultChrXVariantFractionPhi, 'chrXVariantFraction');
  if (phi <= 0) throw new RangeError('chrXVariantFraction must be > 0.');

  const d = 1 + e;
  const d2 = d * d;
  const varM = p * (1 - p);
  const varF = (d2 / 2) * varM;
  const ratioMF = 2 / d2;
  const u2 = reqFinite(u * u, 'ohnoUpregulation^2');
  const xiMale = reqFinite(u2 * (phi / 2), 'xiMale');
  const xiFemale = reqFinite(u2 * ((d2 * phi) / 4), 'xiFemale');
  const xiCombined = reqFinite(u2 * phi * ((2 + d2) / 8), 'xiCombined');

  let uHat: number | null = null;
  if (input.observedXi !== undefined) {
    const obs = reqFinite(input.observedXi, 'observedXi');
    if (obs < 0) throw new RangeError('observedXi must be >= 0.');
    uHat = reqFinite(Math.sqrt(obs / ((phi * (2 + d2)) / 8)), 'estimatedOhnoUpregulation');
  }

  return Object.freeze({
    escapeFraction: z(e),
    femaleHomozygoteDosage: z(d),
    alleleFreq: z(p),
    ohnoUpregulation: z(u),
    chrXVariantFraction: z(phi),
    maleGeneticVariance: z(varM),
    femaleGeneticVariance: z(varF),
    maleToFemalePerSnpVarianceRatio: z(ratioMF),
    xiMale: z(xiMale),
    xiFemale: z(xiFemale),
    xiCombined: z(xiCombined),
    estimatedOhnoUpregulation: uHat,
  });
}

export function evaluateEparCrossoverShift(input?: EparCrossoverInput): EparCrossoverResult {
  const lPar = reqFinite(input?.canonicalPar1Mb ?? XPAR_DOSAGE_CONSTANTS.canonicalPar1Mb, 'canonicalPar1Mb');
  const extKb = reqFinite(input?.extensionKb ?? XPAR_DOSAGE_CONSTANTS.eparExtensionKb, 'extensionKb');
  if (lPar <= 0) throw new RangeError('canonicalPar1Mb must be > 0.');
  if (extKb < 0) throw new RangeError('extensionKb must be >= 0.');
  const yHap = typeof input?.yHaplogroup === 'string' && input.yHaplogroup.trim().length > 0 ? input.yHaplogroup.trim() : 'I2a';
  const deltaMb = extKb / 1000;
  const lExt = reqFinite(lPar + deltaMb, 'extendedPar1Mb');
  const canonDens = reqFinite(50 / lPar, 'canonicalDensityCmPerMb');
  const extDens = reqFinite(50 / lExt, 'extendedDensityCmPerMb');
  const dilution = -deltaMb / lExt;
  const pRec = 0.5 * (deltaMb / lExt);
  const expCm = 50 * (deltaMb / lExt);
  return Object.freeze({
    yHaplogroup: yHap,
    canonicalPar1Mb: z(lPar),
    extensionKb: z(extKb),
    extendedPar1Mb: z(lExt),
    canonicalDensityCmPerMb: z(canonDens),
    extendedDensityCmPerMb: z(extDens),
    fractionalDensityDilution: z(dilution),
    extensionRecombinationProb: z(pRec),
    extensionExpectedCm: z(expCm),
    uniformCrossoverNullBaseline: true,
    hotspotCaveat:
      'Uniform-crossover null baseline across PAR1/ePAR; empirical male crossovers concentrate toward subtelomeric hotspots rather than uniformly in proximal PAR1.',
  });
}
