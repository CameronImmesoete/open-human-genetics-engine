import type { CitationRecord } from './types.js';

export interface GhostAncestorGenerationPoint {
  readonly generation: number;
  readonly yearsAgo28y: number;
  readonly genealogicalSlots: number;
  readonly expectedAutosomalBlocks: number;
  readonly expectedGeneticAncestors: number;
  readonly ghostProbability: number;
  readonly meanSegmentCm: number;
  readonly xAncestorsXX: number;
  readonly xAncestorsXY: number;
  readonly uniparentalLineageAncestors: 1;
}

export interface SuperGhostBenchmarkRow {
  readonly id: string;
  readonly effectivePopN: number;
  readonly autosomesC: number;
  readonly mapLengthMorgans: number;
  readonly tMrcaGen: number;
  readonly tIdenticalAncestorsGen: number;
  readonly changUniversalFraction: number;
  readonly fragmentationRegime: string;
}

export interface SuperGhostEquilibriumParams {
  readonly effectivePopN: number;
  readonly autosomesC?: number;
  readonly mapLengthMorgans?: number;
}

export interface SuperGhostEquilibriumResult {
  readonly effectivePopN: number;
  readonly tMrcaGen: number;
  readonly tIdenticalAncestorsGen: number;
  readonly changUniversalAncestorFraction: number;
  readonly expectedBlocksAtTIa: number;
  readonly singleIndividualGhostFractionAtTIa: number;
}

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

export const GHOST_ANCESTORS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.gravel2015ghost = cit(
    'gravel2015ghost',
    'Gravel, S., & Steel, M.',
    2015,
    'The existence and abundance of ghost ancestors in biparental populations',
    'Theoretical Population Biology 103:11-22',
    '10.1016/j.tpb.2015.02.002',
  );
  rec.chang1999recent = cit(
    'chang1999recent',
    'Chang, J. T.',
    1999,
    'Recent common ancestors of all present-day individuals',
    'Advances in Applied Probability 31(4):1002-1026',
    '10.1239/aap/1029955256',
  );
  return Object.freeze(rec);
})();

/** Solve Chang (1999) fixed-point equation 1 - s = exp(-2 * s) via Newton-Raphson iteration. */
export function solveChangUniversalAncestorFraction(iterations = 40): number {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1000) {
    throw new RangeError(`iterations must be an integer in [1, 1000] (got ${String(iterations)})`);
  }
  let s = 0.8;
  for (let i = 0; i < iterations; i++) {
    const expTerm = Math.exp(-2 * s);
    const f = 1 - s - expTerm;
    const df = -1 + 2 * expTerm;
    const next = s - f / df;
    if (Math.abs(next - s) < 1e-15) {
      s = next;
      break;
    }
    s = next;
  }
  return s;
}

export const GHOST_ANCESTORS_CONSTANTS = Object.freeze({
  humanAutosomes: 22 as const,
  autosomalMapLengthCm: 3537 as const,
  autosomalMapLengthMorgans: 35.37 as const,
  defaultGenerationYears: 28 as const,
  changUniversalAncestorFraction: solveChangUniversalAncestorFraction(40),
  changIdenticalAncestorsFactor: 1.77 as const,
});

/** Compute autosomal recombination block count, ghost probability, and Fibonacci X-ancestor curve. */
export function computeGhostAncestorCurve(
  maxGeneration: number,
  options?: Readonly<{
    readonly autosomesC?: number;
    readonly mapLengthMorgans?: number;
    readonly generationYears?: number;
  }>,
): readonly GhostAncestorGenerationPoint[] {
  if (!Number.isInteger(maxGeneration) || maxGeneration < 1 || maxGeneration > 50) {
    throw new RangeError(`maxGeneration must be an integer in [1, 50] (got ${String(maxGeneration)})`);
  }
  const autosomesC = options?.autosomesC ?? GHOST_ANCESTORS_CONSTANTS.humanAutosomes;
  const mapLengthMorgans = options?.mapLengthMorgans ?? GHOST_ANCESTORS_CONSTANTS.autosomalMapLengthMorgans;
  const generationYears = options?.generationYears ?? GHOST_ANCESTORS_CONSTANTS.defaultGenerationYears;
  if (!Number.isInteger(autosomesC) || autosomesC < 1 || autosomesC > 200) {
    throw new RangeError(`autosomesC must be an integer in [1, 200] (got ${String(autosomesC)})`);
  }
  if (
    typeof mapLengthMorgans !== 'number' ||
    !Number.isFinite(mapLengthMorgans) ||
    mapLengthMorgans <= 0 ||
    mapLengthMorgans > 500
  ) {
    throw new RangeError(
      `mapLengthMorgans must be a finite number in (0, 500] (got ${String(mapLengthMorgans)})`,
    );
  }
  if (
    typeof generationYears !== 'number' ||
    !Number.isFinite(generationYears) ||
    generationYears <= 0 ||
    generationYears > 100
  ) {
    throw new RangeError(`generationYears must be a finite number in (0, 100] (got ${String(generationYears)})`);
  }

  const out: GhostAncestorGenerationPoint[] = [];
  let fibPrev = 1; // F(2) = 1 -> X_XY(1)
  let fibCurr = 2; // F(3) = 2 -> X_XX(1)

  for (let g = 1; g <= maxGeneration; g++) {
    const genealogicalSlots = 2 ** g;
    const expectedAutosomalBlocks = 2 * (autosomesC + (g - 1) * mapLengthMorgans);
    const ghostProbability = g === 1 ? 0 : Math.exp(-expectedAutosomalBlocks / genealogicalSlots);
    const expectedGeneticAncestors =
      g === 1 ? 2 : genealogicalSlots * (-Math.expm1(-expectedAutosomalBlocks / genealogicalSlots));
    const meanSegmentCm = (2 * mapLengthMorgans * 100) / expectedAutosomalBlocks;

    out.push(
      Object.freeze({
        generation: g,
        yearsAgo28y: g * generationYears,
        genealogicalSlots,
        expectedAutosomalBlocks,
        expectedGeneticAncestors,
        ghostProbability,
        meanSegmentCm,
        xAncestorsXX: fibCurr,
        xAncestorsXY: fibPrev,
        uniparentalLineageAncestors: 1 as const,
      }),
    );

    const fibNext = fibPrev + fibCurr;
    fibPrev = fibCurr;
    fibCurr = fibNext;
  }

  return Object.freeze(out);
}

/** Compute Chang T_MRCA, T_IA, and single-individual autosomal ghost fraction at identical ancestors time. */
export function computeSuperGhostEquilibrium(
  params: SuperGhostEquilibriumParams,
): SuperGhostEquilibriumResult {
  if (!params || typeof params !== 'object') {
    throw new RangeError('params must be an object containing effectivePopN');
  }
  const { effectivePopN } = params;
  const autosomesC = params.autosomesC ?? GHOST_ANCESTORS_CONSTANTS.humanAutosomes;
  const mapLengthMorgans = params.mapLengthMorgans ?? GHOST_ANCESTORS_CONSTANTS.autosomalMapLengthMorgans;
  if (
    typeof effectivePopN !== 'number' ||
    !Number.isFinite(effectivePopN) ||
    effectivePopN < 2 ||
    effectivePopN > 1e12
  ) {
    throw new RangeError(`effectivePopN must be a finite number in [2, 1e12] (got ${String(effectivePopN)})`);
  }
  if (!Number.isInteger(autosomesC) || autosomesC < 1 || autosomesC > 200) {
    throw new RangeError(`autosomesC must be an integer in [1, 200] (got ${String(autosomesC)})`);
  }
  if (
    typeof mapLengthMorgans !== 'number' ||
    !Number.isFinite(mapLengthMorgans) ||
    mapLengthMorgans <= 0 ||
    mapLengthMorgans > 500
  ) {
    throw new RangeError(
      `mapLengthMorgans must be a finite number in (0, 500] (got ${String(mapLengthMorgans)})`,
    );
  }
  const tMrcaGen = Math.log2(effectivePopN);
  const tIdenticalAncestorsGen = GHOST_ANCESTORS_CONSTANTS.changIdenticalAncestorsFactor * tMrcaGen;
  const changUniversalAncestorFraction = GHOST_ANCESTORS_CONSTANTS.changUniversalAncestorFraction;
  const expectedBlocksAtTIa =
    2 * (autosomesC + Math.max(0, tIdenticalAncestorsGen - 1) * mapLengthMorgans);
  const universalCount = Math.max(1, changUniversalAncestorFraction * effectivePopN);
  const singleIndividualGhostFractionAtTIa = Math.exp(-expectedBlocksAtTIa / universalCount);

  return Object.freeze({
    effectivePopN,
    tMrcaGen,
    tIdenticalAncestorsGen,
    changUniversalAncestorFraction,
    expectedBlocksAtTIa,
    singleIndividualGhostFractionAtTIa,
  });
}

export const GHOST_ANCESTOR_CURVE_25: readonly GhostAncestorGenerationPoint[] =
  computeGhostAncestorCurve(25);

export const SUPER_GHOST_BENCHMARKS: readonly SuperGhostBenchmarkRow[] = Object.freeze([
  Object.freeze({
    id: 'pop_1e4_c22',
    effectivePopN: 10000,
    autosomesC: 22,
    mapLengthMorgans: 35.37,
    tMrcaGen: 13.2877,
    tIdenticalAncestorsGen: 23.5193,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'human_diploid_22chr',
  }),
  Object.freeze({
    id: 'pop_1e6_c22',
    effectivePopN: 1000000,
    autosomesC: 22,
    mapLengthMorgans: 35.37,
    tMrcaGen: 19.9316,
    tIdenticalAncestorsGen: 35.2789,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'human_diploid_22chr',
  }),
  Object.freeze({
    id: 'pop_1e9_c22',
    effectivePopN: 1000000000,
    autosomesC: 22,
    mapLengthMorgans: 35.37,
    tMrcaGen: 29.8974,
    tIdenticalAncestorsGen: 52.9183,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'global_scale_22chr',
  }),
  Object.freeze({
    id: 'frag_c1_unfragmented',
    effectivePopN: 10000,
    autosomesC: 1,
    mapLengthMorgans: 35.37,
    tMrcaGen: 13.2877,
    tIdenticalAncestorsGen: 23.5193,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'single_chr_higher_superghost',
  }),
  Object.freeze({
    id: 'frag_c5_low',
    effectivePopN: 10000,
    autosomesC: 5,
    mapLengthMorgans: 35.37,
    tMrcaGen: 13.2877,
    tIdenticalAncestorsGen: 23.5193,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'low_fragmentation',
  }),
  Object.freeze({
    id: 'frag_c46_high',
    effectivePopN: 10000,
    autosomesC: 46,
    mapLengthMorgans: 35.37,
    tMrcaGen: 13.2877,
    tIdenticalAncestorsGen: 23.5193,
    changUniversalFraction: 0.796812,
    fragmentationRegime: 'high_fragmentation_fewer_superghost',
  }),
]);
