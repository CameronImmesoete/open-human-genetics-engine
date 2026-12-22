/**
 * Polymorphic Endogenous Retrovirus (HERV-K / HML-2) 99-provirus catalogue metadata,
 * Jukes-Cantor (JC69) and Kimura 2-Parameter (K2P) 5'/3' LTR molecular clock with exact
 * 95% Poisson confidence intervals, 3-state unidirectional solo-LTR excision trajectory
 * solver, and ploidy-aware 3-state Hardy-Weinberg equilibrium tester (`./herv-k-phylogeny`,
 * N21-GEN-05 / m87-s21-gen-hervk-phylogeny).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical evolutionary paleovirology.
 */

import type { CitationRecord } from './types.js';

export type HervKLtrModel = 'jc69' | 'k2p';
export type HervKPloidy = 'autosomal' | 'x_linked';
export type HervKLocusStatus =
  | 'confirmed_polymorphic_intact_orf'
  | 'confirmed_polymorphic'
  | 'confirmed_fixed_human_specific'
  | 'unconfirmed_solo_ltr_dimorphism';

export interface HervKLocusRecord {
  readonly id: string;
  readonly locus: string;
  readonly ltrClade: 'LTR5Hs' | 'LTR5A' | 'LTR5B';
  readonly ploidy: HervKPloidy;
  readonly status: HervKLocusStatus;
  readonly intactOrfCount: number;
  readonly confirmedSoloLtrDimorphism: boolean;
  readonly ltrLengthBp: number;
  readonly primaryDoi: string;
  readonly notes: string;
}

export interface LtrInsertionAgeInput {
  readonly ltrLengthBp?: number;
  readonly transitions: number;
  readonly transversions: number;
  readonly model?: HervKLtrModel;
  readonly muPerSitePerYear?: number;
  readonly geneConversionSuspected?: boolean;
}

export interface LtrInsertionAgeResult {
  readonly model: HervKLtrModel;
  readonly ltrLengthBp: number;
  readonly transitions: number;
  readonly transversions: number;
  readonly totalSubstitutions: number;
  readonly proportionDiffering: number;
  readonly transitionFraction: number;
  readonly transversionFraction: number;
  readonly divergence: number;
  readonly muPerSitePerYear: number;
  readonly ageYears: number;
  readonly ageMyr: number;
  readonly ageCi95Years: readonly [number, number];
  readonly ageCi95Myr: readonly [number, number];
  readonly poissonCountCi95: readonly [number, number];
  readonly geneConversionWarning: boolean;
  readonly geneConversionNote: string;
}

export interface SoloLtrExcisionInput {
  readonly initialEmpty: number;
  readonly initialProvirus: number;
  readonly initialSoloLtr: number;
  readonly excisionRatePerGen: number;
  readonly generations: number;
  readonly insertionRatePerGen?: number;
  readonly checkpoints?: number;
}

export interface SoloLtrStatePoint {
  readonly generation: number;
  readonly empty: number;
  readonly provirus: number;
  readonly soloLtr: number;
}

export interface SoloLtrExcisionResult {
  readonly generations: number;
  readonly excisionRatePerGen: number;
  readonly insertionRatePerGen: number;
  readonly initialStates: SoloLtrStatePoint;
  readonly finalStates: SoloLtrStatePoint;
  readonly provirusHalfLifeGenerations: number | null;
  readonly soloToProvirusRatio: number | null;
  readonly trajectory: readonly SoloLtrStatePoint[];
}

export interface ThreeStateAutosomalCounts {
  readonly EE: number;
  readonly EP: number;
  readonly ES: number;
  readonly PP: number;
  readonly PS: number;
  readonly SS: number;
}

export interface ThreeStateMaleXCounts {
  readonly E: number;
  readonly P: number;
  readonly S: number;
}

export type ThreeStateHweInput =
  | {
      readonly ploidy: 'autosomal';
      readonly genotypes: ThreeStateAutosomalCounts;
    }
  | {
      readonly ploidy: 'x_linked';
      readonly femaleGenotypes: ThreeStateAutosomalCounts;
      readonly maleGenotypes: ThreeStateMaleXCounts;
    };

export interface ThreeStateHweResult {
  readonly ploidy: HervKPloidy;
  readonly sampleCount: number;
  readonly chromosomeCount: number;
  readonly alleleFrequencies: {
    readonly empty: number;
    readonly provirus: number;
    readonly soloLtr: number;
  };
  readonly activeAlleleCount: number;
  readonly degreesOfFreedom: number;
  readonly chiSquare: number;
  readonly pValue: number;
  readonly inEquilibriumAtAlpha05: boolean;
  readonly expectedFemaleOrAutosomal: ThreeStateAutosomalCounts;
  readonly expectedMaleX: ThreeStateMaleXCounts | null;
}

const z0 = (v: number): number => (v === 0 ? 0 : v);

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

export const HERV_K_PHYLOGENY_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.kyriakou2025hervk = cit(
    'kyriakou2025hervk',
    'Kyriakou, E., & Magiorkinis, G.',
    2025,
    'Compilation of all known HERV-K HML-2 proviral integrations',
    'Mobile DNA 16:21',
    '10.1186/s13100-025-00359-8',
  );
  rec.wildschutte2016hervk = cit(
    'wildschutte2016hervk',
    'Wildschutte, J. H., Williams, Z. H., Montesion, M., Subramanian, R. P., Kidd, J. M., & Coffin, J. M.',
    2016,
    'Discovery of unfixed endogenous retrovirus insertions in diverse human populations',
    'Proceedings of the National Academy of Sciences 113(16):E2326-E2334',
    '10.1073/pnas.1602336113',
  );
  rec.johnson1999ltrclock = cit(
    'johnson1999ltrclock',
    'Johnson, W. E., & Coffin, J. M.',
    1999,
    'Constructing primate phylogenies from ancient retrovirus sequences',
    'Proceedings of the National Academy of Sciences 96(18):10254-10260',
    '10.1073/pnas.96.18.10254',
  );
  rec.belshaw2004hervk = cit(
    'belshaw2004hervk',
    'Belshaw, R., Pereira, V., Katzourakis, A., Talbot, G., Pačes, J., Burt, A., & Tristem, M.',
    2004,
    'Long-term reinfection of the human genome by endogenous retroviruses',
    'Proceedings of the National Academy of Sciences 101(14):4894-4899',
    '10.1073/pnas.0307800101',
  );
  rec.kimura1980k2p = cit(
    'kimura1980k2p',
    'Kimura, M.',
    1980,
    'A simple method for estimating evolutionary rates of base substitutions through comparative studies of nucleotide sequences',
    'Journal of Molecular Evolution 16(2):111-120',
    '10.1007/BF01731581',
  );
  return Object.freeze(rec);
})();

export const HERV_K_NON_CLINICAL_POLICY_NOTICE =
  'NON-CLINICAL EVOLUTIONARY PALEOVIROLOGY ONLY: HERV-K (HML-2) insertion clocks, solo-LTR excision dynamics, and population HWE statistics are strictly educational evolutionary biology models and make zero oncology, immunological, diagnostic, or clinical claims.';

export const HERV_K_PHYLOGENY_GUARD = deepFreeze({
  nonClinicalPaleovirologyOnly: true as const,
  clinicalClaimsPermitted: false as const,
  policyNotice: HERV_K_NON_CLINICAL_POLICY_NOTICE,
  embargoGuardRuleId: 'H8-B-01' as const,
  catalogProvirusCount: 99 as const,
  unconfirmedLoci: ['5q11.2'] as readonly string[],
  defaultMuLtrPerSitePerYear: 1.3e-9,
  defaultLtrLengthBp: 968,
});

export const HERV_K_CATALOGUE_SUMMARY = deepFreeze({
  sourceDoi: '10.1186/s13100-025-00359-8',
  totalProviruses: 99,
  humanSpecificCount: 28,
  polymorphicInsertionCount: 16,
  intactOrfPolymorphicIds: ['K113', 'K115', 'K119', 'De9'] as readonly string[],
  unconfirmedSoloLtrLoci: ['5q11.2'] as readonly string[],
  cladeBreakdown: {
    LTR5Hs: 57,
    LTR5A: 19,
    LTR5B: 23,
  },
});

export const HERV_K_KEY_LOCI: readonly HervKLocusRecord[] = deepFreeze([
  {
    id: 'K113',
    locus: '19p12b',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic_intact_orf',
    intactOrfCount: 4,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'Human-specific polymorphic full-length HML-2 provirus with intact ORFs; rare solo-LTR excision allele documented.',
  },
  {
    id: 'K115',
    locus: '8p23.1a',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic_intact_orf',
    intactOrfCount: 3,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'Human-specific polymorphic provirus with broad global frequency gradient across human populations.',
  },
  {
    id: 'K119',
    locus: '12q14.1',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic_intact_orf',
    intactOrfCount: 3,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'Polymorphic intact-ORF HML-2 integration catalogued in Kyriakou & Magiorkinis (2025).',
  },
  {
    id: 'De9',
    locus: 'Xq21.33',
    ltrClade: 'LTR5Hs',
    ploidy: 'x_linked',
    status: 'confirmed_polymorphic_intact_orf',
    intactOrfCount: 4,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'X-linked polymorphic HML-2 provirus requiring hemizygous male / diploid female HWE testing.',
  },
  {
    id: 'HERV-K_5q11.2',
    locus: '5q11.2',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'unconfirmed_solo_ltr_dimorphism',
    intactOrfCount: 0,
    confirmedSoloLtrDimorphism: false,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'Explicitly marked unconfirmed solo-LTR dimorphism in Kyriakou & Magiorkinis (2025); do not treat as confirmed polymorphic provirus.',
  },
  {
    id: 'K106',
    locus: '3q13.2',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_fixed_human_specific',
    intactOrfCount: 2,
    confirmedSoloLtrDimorphism: false,
    ltrLengthBp: 968,
    primaryDoi: '10.1073/pnas.1602336113',
    notes: 'Identical 5-prime and 3-prime LTRs illustrating zero-substitution gene-conversion vs recent-insertion ambiguity.',
  },
  {
    id: 'K108',
    locus: '7p22.1a',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic',
    intactOrfCount: 4,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1073/pnas.1602336113',
    notes: 'Tandem duplicated HML-2 locus with polymorphic provirus/solo-LTR copy states.',
  },
  {
    id: 'K109',
    locus: '6q14.1',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic',
    intactOrfCount: 2,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1073/pnas.1602336113',
    notes: 'Well-characterized polymorphic human-specific LTR5Hs provirus.',
  },
  {
    id: 'K118',
    locus: '11q22.1',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic',
    intactOrfCount: 1,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1073/pnas.1602336113',
    notes: 'Polymorphic 3-state locus exhibiting empty, full provirus, and solo-LTR alleles.',
  },
  {
    id: 'K_1q21.3',
    locus: '1q21.3',
    ltrClade: 'LTR5Hs',
    ploidy: 'autosomal',
    status: 'confirmed_polymorphic',
    intactOrfCount: 0,
    confirmedSoloLtrDimorphism: true,
    ltrLengthBp: 968,
    primaryDoi: '10.1186/s13100-025-00359-8',
    notes: 'Unfixed human-specific provirus/solo-LTR polymorphism documented across diverse human cohorts.',
  },
]);

function logGamma(z: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** Regularized upper incomplete gamma Q(a, x) = Gamma(a, x) / Gamma(a) for exact chi-square / Poisson tails. */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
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
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - logGamma(a)) * h));
}

/** Exact two-sided 95% Poisson CI [lo, hi] for count k using gammaQ bisection. */
function exactPoissonCi95(k: number): readonly [number, number] {
  const solveUpper = (a: number, targetQ: number): number => {
    let lo = 0;
    let hi = Math.max(10, a + 10 * Math.sqrt(a + 1));
    while (gammaQ(a, hi) > targetQ) hi *= 2;
    for (let iter = 0; iter < 80; iter++) {
      const mid = 0.5 * (lo + hi);
      if (gammaQ(a, mid) > targetQ) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  };
  const lo = k === 0 ? 0 : solveUpper(k, 0.975);
  const hi = k === 0 ? -Math.log(0.025) : solveUpper(k + 1, 0.025);
  return Object.freeze([z0(lo), z0(hi)]);
}

function calcDivergence(p: number, P: number, Q: number, model: HervKLtrModel): number {
  if (model === 'jc69') {
    const arg = 1 - (4 / 3) * p;
    if (arg <= 0) throw new RangeError('LTR divergence reaches Jukes-Cantor (JC69) log-domain saturation (p >= 0.75)');
    return -0.75 * Math.log(arg);
  }
  const arg1 = 1 - 2 * P - Q;
  const arg2 = 1 - 2 * Q;
  if (arg1 <= 0 || arg2 <= 0) {
    throw new RangeError('LTR divergence reaches Kimura 2-Parameter (K2P) log-domain saturation');
  }
  return -0.5 * Math.log(arg1) - 0.25 * Math.log(arg2);
}

/**
 * Estimate HERV-K (HML-2) proviral insertion age from 5'/3' LTR nucleotide divergence
 * using exact JC69 or Kimura 2-Parameter (K2P) correction, `T = d_LTR / (2 * mu_LTR)`,
 * with exact 95% Poisson confidence intervals and gene-conversion / log-domain guards.
 */
export function estimateLtrInsertionAge(input: LtrInsertionAgeInput): LtrInsertionAgeResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  const L = input.ltrLengthBp ?? HERV_K_PHYLOGENY_GUARD.defaultLtrLengthBp;
  const ti = input.transitions;
  const tv = input.transversions;
  const model: HervKLtrModel = input.model ?? 'k2p';
  const mu = input.muPerSitePerYear ?? HERV_K_PHYLOGENY_GUARD.defaultMuLtrPerSitePerYear;
  if (model !== 'jc69' && model !== 'k2p') throw new RangeError(`Invalid substitution model "${String(model)}"`);
  if (!Number.isInteger(L) || L < 100 || L > 10_000) throw new RangeError('ltrLengthBp must be an integer in [100, 10000]');
  if (!Number.isInteger(ti) || ti < 0 || !Number.isInteger(tv) || tv < 0) {
    throw new RangeError('transitions and transversions must be non-negative integers');
  }
  if (ti + tv > L) throw new RangeError('transitions + transversions cannot exceed ltrLengthBp');
  if (!Number.isFinite(mu) || mu < 1e-15 || mu > 1e-5) throw new RangeError('muPerSitePerYear must be finite in [1e-15, 1e-5]');

  const k = ti + tv;
  const p = k / L;
  const P = ti / L;
  const Q = tv / L;
  const d = calcDivergence(p, P, Q, model);
  const ageYears = d / (2 * mu);

  const [kLo, kHi] = exactPoissonCi95(k);
  const tiFrac = k > 0 ? ti / k : 2 / 3;
  const tvFrac = k > 0 ? tv / k : 1 / 3;
  const ciDiv = (kVal: number): number => {
    const pk = Math.min(0.749999, kVal / L);
    if (model === 'jc69') return -0.75 * Math.log(1 - (4 / 3) * pk);
    const Pk = pk * tiFrac;
    const Qk = pk * tvFrac;
    const a1 = Math.max(1e-7, 1 - 2 * Pk - Qk);
    const a2 = Math.max(1e-7, 1 - 2 * Qk);
    return -0.5 * Math.log(a1) - 0.25 * Math.log(a2);
  };
  const ageLo = kLo === 0 ? 0 : Math.min(ageYears, ciDiv(kLo) / (2 * mu));
  const ageHi = Math.max(ageYears, ciDiv(kHi) / (2 * mu));
  const gcWarn = input.geneConversionSuspected === true || (k === 0 && L >= 500);

  return deepFreeze({
    model,
    ltrLengthBp: L,
    transitions: ti,
    transversions: tv,
    totalSubstitutions: k,
    proportionDiffering: z0(p),
    transitionFraction: z0(P),
    transversionFraction: z0(Q),
    divergence: z0(d),
    muPerSitePerYear: z0(mu),
    ageYears: z0(ageYears),
    ageMyr: z0(ageYears / 1e6),
    ageCi95Years: [z0(ageLo), z0(ageHi)] as readonly [number, number],
    ageCi95Myr: [z0(ageLo / 1e6), z0(ageHi / 1e6)] as readonly [number, number],
    poissonCountCi95: [z0(kLo), z0(kHi)] as readonly [number, number],
    geneConversionWarning: gcWarn,
    geneConversionNote: gcWarn
      ? 'Zero or homogenized 5-prime/3-prime LTR divergence may reflect ectopic LTR-LTR gene conversion rather than recent insertion.'
      : 'No gene-conversion flag triggered; interpret molecular clock alongside flanking orthologous primate outgroup sites.',
  });
}

/**
 * Simulate unidirectional 3-state `{Empty, Provirus, Solo-LTR}` homologous-recombination
 * excision dynamics over discrete generations while conserving total allele frequency === 1.
 */
export function simulateSoloLtrExcisionTrajectory(input: SoloLtrExcisionInput): SoloLtrExcisionResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  const { initialEmpty: e0, initialProvirus: p0, initialSoloLtr: s0, excisionRatePerGen: rExc, generations } = input;
  const rIns = input.insertionRatePerGen ?? 0;
  const ck = input.checkpoints ?? 10;
  for (const [k, v] of [['initialEmpty', e0], ['initialProvirus', p0], ['initialSoloLtr', s0], ['excisionRatePerGen', rExc], ['insertionRatePerGen', rIns]] as const) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new RangeError(`${k} must be finite >= 0`);
  }
  if (Math.abs(e0 + p0 + s0 - 1) > 1e-6) throw new RangeError('Initial states must sum to 1');
  if (rExc > 0.5 || rIns > 0.5) throw new RangeError('Per-generation rates must be <= 0.5');
  if (!Number.isInteger(generations) || generations < 0 || generations > 100_000) {
    throw new RangeError('generations must be an integer in [0, 100000]');
  }
  if (!Number.isInteger(ck) || ck < 1 || ck > 200) throw new RangeError('checkpoints must be an integer in [1, 200]');

  const sampleSteps = new Set<number>([0, generations]);
  for (let i = 1; i < ck; i++) sampleSteps.add(Math.round((generations * i) / ck));

  const trajectory: SoloLtrStatePoint[] = [];
  let e = e0;
  let p = p0;
  let s = s0;
  const pushPoint = (g: number): void => {
    trajectory.push({ generation: g, empty: z0(e), provirus: z0(p), soloLtr: z0(s) });
  };
  pushPoint(0);

  if (rIns === 0) {
    const sorted = [...sampleSteps].filter(g => g > 0).sort((a, b) => a - b);
    for (const g of sorted) {
      const surv = Math.pow(1 - rExc, g);
      e = e0;
      p = p0 * surv;
      s = s0 + p0 * (1 - surv);
      pushPoint(g);
    }
  } else {
    for (let g = 1; g <= generations; g++) {
      const nextE = e * (1 - rIns);
      const nextP = p * (1 - rExc) + e * rIns;
      const nextS = 1 - nextE - nextP;
      e = nextE;
      p = nextP;
      s = Math.max(0, nextS);
      if (sampleSteps.has(g)) pushPoint(g);
    }
  }

  const rawHalfLife = rExc > 0 ? Math.log(2) / -Math.log1p(-rExc) : null;
  const halfLife = rawHalfLife !== null && Number.isFinite(rawHalfLife) ? rawHalfLife : null;
  const ratio = p > 1e-15 ? s / p : null;

  return deepFreeze({
    generations,
    excisionRatePerGen: z0(rExc),
    insertionRatePerGen: z0(rIns),
    initialStates: trajectory[0],
    finalStates: trajectory[trajectory.length - 1],
    provirusHalfLifeGenerations: halfLife === null ? null : z0(halfLife),
    soloToProvirusRatio: ratio === null ? null : z0(ratio),
    trajectory,
  });
}

function reqNonNegInt(v: unknown, label: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100_000_000) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return v;
}

/**
 * Evaluate exact 3-state `{Empty (E), Provirus (P), Solo-LTR (S)}` Hardy-Weinberg equilibrium:
 * autosomal 6-genotype Pearson chi-square (`df = 3`) and X-linked hemizygous male / diploid
 * female testing (`df = 5`, e.g., `De9` at Xq21.33).
 */
export function evaluateThreeStateHwe(input: ThreeStateHweInput): ThreeStateHweResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  if (input.ploidy !== 'autosomal' && input.ploidy !== 'x_linked') {
    throw new RangeError(`Invalid ploidy "${String((input as { ploidy?: unknown }).ploidy)}"`);
  }
  const f = input.ploidy === 'autosomal' ? input.genotypes : input.femaleGenotypes;
  if (!f || typeof f !== 'object') throw new RangeError('Missing diploid genotype counts');
  const EE = reqNonNegInt(f.EE, 'EE');
  const EP = reqNonNegInt(f.EP, 'EP');
  const ES = reqNonNegInt(f.ES, 'ES');
  const PP = reqNonNegInt(f.PP, 'PP');
  const PS = reqNonNegInt(f.PS, 'PS');
  const SS = reqNonNegInt(f.SS, 'SS');
  const nDip = EE + EP + ES + PP + PS + SS;

  let mE = 0;
  let mP = 0;
  let mS = 0;
  let nMale = 0;
  if (input.ploidy === 'x_linked') {
    const m = input.maleGenotypes;
    if (!m || typeof m !== 'object') throw new RangeError('Missing male X-linked genotype counts');
    mE = reqNonNegInt(m.E, 'E');
    mP = reqNonNegInt(m.P, 'P');
    mS = reqNonNegInt(m.S, 'S');
    nMale = mE + mP + mS;
  }

  const totalSamples = nDip + nMale;
  const totalChroms = 2 * nDip + nMale;
  if (totalChroms === 0) throw new RangeError('Total genotype count must be >= 1');

  const pE = (2 * EE + EP + ES + mE) / totalChroms;
  const pP = (2 * PP + EP + PS + mP) / totalChroms;
  const pS = (2 * SS + ES + PS + mS) / totalChroms;

  const expDip: ThreeStateAutosomalCounts = {
    EE: z0(nDip * pE * pE),
    EP: z0(2 * nDip * pE * pP),
    ES: z0(2 * nDip * pE * pS),
    PP: z0(nDip * pP * pP),
    PS: z0(2 * nDip * pP * pS),
    SS: z0(nDip * pS * pS),
  };
  const expMale: ThreeStateMaleXCounts | null =
    input.ploidy === 'x_linked'
      ? { E: z0(nMale * pE), P: z0(nMale * pP), S: z0(nMale * pS) }
      : null;

  let chi2 = 0;
  const addTerm = (obs: number, exp: number): void => {
    if (exp > 0) chi2 += ((obs - exp) * (obs - exp)) / exp;
  };
  if (nDip > 0) {
    addTerm(EE, expDip.EE);
    addTerm(EP, expDip.EP);
    addTerm(ES, expDip.ES);
    addTerm(PP, expDip.PP);
    addTerm(PS, expDip.PS);
    addTerm(SS, expDip.SS);
  }
  if (expMale !== null && nMale > 0) {
    addTerm(mE, expMale.E);
    addTerm(mP, expMale.P);
    addTerm(mS, expMale.S);
  }

  const activeAlleles = (pE > 0 ? 1 : 0) + (pP > 0 ? 1 : 0) + (pS > 0 ? 1 : 0);
  let df = 0;
  if (activeAlleles >= 2) {
    if (input.ploidy === 'autosomal') {
      df = (activeAlleles * (activeAlleles - 1)) / 2;
    } else if (nDip > 0 && nMale > 0) {
      const dipCells = (activeAlleles * (activeAlleles + 1)) / 2;
      df = dipCells + activeAlleles - 2 - (activeAlleles - 1);
    } else if (nDip > 0) {
      df = (activeAlleles * (activeAlleles - 1)) / 2;
    }
  }
  const pVal = df > 0 ? gammaQ(df / 2, chi2 / 2) : 1;

  return deepFreeze({
    ploidy: input.ploidy,
    sampleCount: totalSamples,
    chromosomeCount: totalChroms,
    alleleFrequencies: { empty: z0(pE), provirus: z0(pP), soloLtr: z0(pS) },
    activeAlleleCount: activeAlleles,
    degreesOfFreedom: df,
    chiSquare: z0(chi2),
    pValue: z0(pVal),
    inEquilibriumAtAlpha05: pVal >= 0.05,
    expectedFemaleOrAutosomal: expDip,
    expectedMaleX: expMale,
  });
}
