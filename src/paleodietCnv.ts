import type { CitationRecord } from './types.js';

export type StarchTierId = 'very_low' | 'low' | 'low_moderate' | 'high' | 'very_high';

export interface PaleodietIsotopeEnvelope {
  readonly id: string;
  readonly label: string;
  readonly subsistence: string;
  readonly meanD13C: number;
  readonly sdD13C: number;
  readonly meanD15N: number;
  readonly sdD15N: number;
  readonly starchTier: StarchTierId;
  readonly primaryDoi: string;
}

export interface Amy1TrajectoryRow {
  readonly id: string;
  readonly population: string;
  readonly midBp: number;
  readonly meanDiploidCopies: number;
  readonly iqrCopies: readonly [q25: number, q75: number];
  readonly dominantHaplotype: string;
  readonly starchTier: string;
  readonly primaryDoi: string;
}

export interface MicroarrayCnvBlindSpotRow {
  readonly vendor: string;
  readonly rawFileFormat: string;
  readonly retainsLrrBaf: boolean;
  readonly canCallAmy1Cnv: boolean;
  readonly reason: string;
}

export interface EnvelopeAffinityResult {
  readonly envelopeId: string;
  readonly mahalanobisDistance: number;
  readonly estimatedC4Fraction: number;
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

export const PALEODIET_CNV_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.scheer2026amy1 = cit(
    'scheer2026amy1',
    'Scheer, E., Landau, L., Bigham, A., & Gokcumen, O.',
    2026,
    'Global AMY1 structural copy-number variation across 3,723 individuals and 85 populations',
    'Nature Communications 17:3822',
    '10.1038/s41467-026-71450-8',
  );
  rec.salesse2022isoarch = cit(
    'salesse2022isoarch',
    'Salesse, K., Fernandes, R., de Rochefort, X., Bruzek, J., Castex, D., & Dufour, E.',
    2022,
    'IsoArcH.eu: An open-access and collaborative isotope database for bioarchaeological samples',
    'Data in Brief 44:108595',
    '10.1016/j.dib.2022.108595',
  );
  rec.isoarch2025eurasia = cit(
    'isoarch2025eurasia',
    'IsoArcH Consortium',
    2025,
    'IsoArcH Eurasian Neolithic and Steppe Bone Collagen Isotope Synthesis',
    'IsoArcH Open Database',
    '10.48530/isoarch.2025.011',
  );
  rec.isoarch2026eastasia = cit(
    'isoarch2026eastasia',
    'IsoArcH Consortium',
    2026,
    'IsoArcH East Asian Millet and Holocene Collagen Isotope Dataset',
    'IsoArcH Open Database',
    '10.48530/isoarch.2026.031',
  );
  rec.yilmaz2024amy1 = cit(
    'yilmaz2024amy1',
    'Yilmaz, F., Karageorgiou, C., Kim, K., Lee, C., & Gokcumen, O.',
    2024,
    'Reconstruction of the human amylase locus reveals ancient duplications seeding modern-day variation',
    'Science 386:eadn0609',
    '10.1126/science.adn0609',
  );
  return Object.freeze(rec);
})();

export const PALEODIET_CNV_CONSTANTS = Object.freeze({
  scheer2026Individuals: 3723,
  scheer2026Populations: 85,
  c3CollagenEndmemberPermil: -20.5,
  c4CollagenEndmemberPermil: -8.5,
  trophicStepDelta15NPermil: 3.5,
  eurasianAmy1ExpansionSpanYr: Object.freeze([4000, 9000] as const),
} as const);

export const PALEODIET_ISOTOPE_ENVELOPES: readonly PaleodietIsotopeEnvelope[] = Object.freeze([
  Object.freeze({
    id: 'euro_mesolithic_forager',
    label: 'European Mesolithic Terrestrial Forager',
    subsistence: 'forager_terrestrial',
    meanD13C: -20.2,
    sdD13C: 0.8,
    meanD15N: 9.8,
    sdD15N: 1.2,
    starchTier: 'low',
    primaryDoi: '10.1016/j.dib.2022.108595',
  }),
  Object.freeze({
    id: 'atlantic_marine_forager',
    label: 'Atlantic Coastal Marine Forager',
    subsistence: 'forager_marine',
    meanD13C: -14.1,
    sdD13C: 1.5,
    meanD15N: 15.2,
    sdD15N: 1.6,
    starchTier: 'very_low',
    primaryDoi: '10.1016/j.dib.2022.108595',
  }),
  Object.freeze({
    id: 'neolithic_c3_cereal',
    label: 'Neolithic C3 Cereal Farmer (Wheat and Barley)',
    subsistence: 'farmer_c3',
    meanD13C: -20.0,
    sdD13C: 0.7,
    meanD15N: 8.9,
    sdD15N: 1.0,
    starchTier: 'high',
    primaryDoi: '10.48530/isoarch.2025.011',
  }),
  Object.freeze({
    id: 'steppe_pastoralist_dairy',
    label: 'Eurasian Steppe Pastoralist (Dairying and Meat)',
    subsistence: 'pastoralist',
    meanD13C: -18.8,
    sdD13C: 1.1,
    meanD15N: 12.1,
    sdD15N: 1.4,
    starchTier: 'low_moderate',
    primaryDoi: '10.48530/isoarch.2025.011',
  }),
  Object.freeze({
    id: 'east_asian_c4_millet',
    label: 'East Asian Neolithic and Bronze Age C4 Millet Farmer',
    subsistence: 'farmer_c4_millet',
    meanD13C: -10.5,
    sdD13C: 1.8,
    meanD15N: 8.6,
    sdD15N: 1.1,
    starchTier: 'high',
    primaryDoi: '10.48530/isoarch.2026.031',
  }),
  Object.freeze({
    id: 'mesoamerican_c4_maize',
    label: 'Mesoamerican C4 Maize Agriculturalist',
    subsistence: 'farmer_c4_maize',
    meanD13C: -9.2,
    sdD13C: 1.4,
    meanD15N: 8.8,
    sdD15N: 1.2,
    starchTier: 'high',
    primaryDoi: '10.1016/j.dib.2022.108595',
  }),
  Object.freeze({
    id: 'andean_highland_tuber',
    label: 'Indigenous Andean Highland Tuber and Quinoa Starch Regime',
    subsistence: 'farmer_tuber_starch',
    meanD13C: -16.8,
    sdD13C: 1.9,
    meanD15N: 9.4,
    sdD15N: 1.3,
    starchTier: 'very_high',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
  Object.freeze({
    id: 'circumpolar_marine_apex',
    label: 'Circumpolar Marine Apex Forager',
    subsistence: 'forager_arctic_marine',
    meanD13C: -13.2,
    sdD13C: 1.2,
    meanD15N: 18.4,
    sdD15N: 1.7,
    starchTier: 'very_low',
    primaryDoi: '10.1016/j.dib.2022.108595',
  }),
]);

function freezeAmy1(row: Amy1TrajectoryRow): Amy1TrajectoryRow {
  return Object.freeze({
    ...row,
    iqrCopies: Object.freeze([row.iqrCopies[0], row.iqrCopies[1]] as const),
  });
}

export const AMY1_COPY_TRAJECTORIES: readonly Amy1TrajectoryRow[] = Object.freeze([
  freezeAmy1({
    id: 'eurasia_pre_ag_12k',
    population: 'Pre-Agricultural Eurasia (~12,000 BP)',
    midBp: 12000,
    meanDiploidCopies: 4.0,
    iqrCopies: [3.0, 5.0],
    dominantHaplotype: 'H1a',
    starchTier: 'low',
    primaryDoi: '10.1126/science.adn0609',
  }),
  freezeAmy1({
    id: 'europe_early_neolithic_7k',
    population: 'Early Neolithic Europe (~7,000 BP)',
    midBp: 7000,
    meanDiploidCopies: 5.8,
    iqrCopies: [4.0, 7.0],
    dominantHaplotype: 'H3r_emerging',
    starchTier: 'high',
    primaryDoi: '10.1126/science.adn0609',
  }),
  freezeAmy1({
    id: 'eurasia_bronze_medieval_3k',
    population: 'Bronze to Medieval Eurasia (~4,000 to 1,000 BP)',
    midBp: 3000,
    meanDiploidCopies: 7.2,
    iqrCopies: [6.0, 9.0],
    dominantHaplotype: 'H3r_and_H5',
    starchTier: 'high',
    primaryDoi: '10.1126/science.adn0609',
  }),
  freezeAmy1({
    id: 'modern_west_eurasian_ag',
    population: 'Modern European and West Eurasian Agricultural',
    midBp: 0,
    meanDiploidCopies: 7.0,
    iqrCopies: [6.0, 8.0],
    dominantHaplotype: 'H3r_H5_H7',
    starchTier: 'high',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
  freezeAmy1({
    id: 'modern_east_asian_ag',
    population: 'Modern East Asian Agricultural',
    midBp: 0,
    meanDiploidCopies: 7.8,
    iqrCopies: [6.0, 10.0],
    dominantHaplotype: 'H3r_H5_H7',
    starchTier: 'high',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
  freezeAmy1({
    id: 'modern_arctic_low_starch',
    population: 'Modern Arctic and Boreal Low-Starch',
    midBp: 0,
    meanDiploidCopies: 5.2,
    iqrCopies: [4.0, 6.0],
    dominantHaplotype: 'H1a_H3r',
    starchTier: 'very_low',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
  freezeAmy1({
    id: 'modern_peruvian_andean',
    population: 'Indigenous Peruvian Andean (Global Peak)',
    midBp: 0,
    meanDiploidCopies: 9.4,
    iqrCopies: [8.0, 11.0],
    dominantHaplotype: 'multi_copy_expanded',
    starchTier: 'very_high',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
  freezeAmy1({
    id: 'modern_african_diverse',
    population: 'Modern African Agricultural and Pastoralist Span',
    midBp: 0,
    meanDiploidCopies: 6.6,
    iqrCopies: [5.0, 8.0],
    dominantHaplotype: 'ancestral_diverse',
    starchTier: 'mixed',
    primaryDoi: '10.1038/s41467-026-71450-8',
  }),
]);

export const MICROARRAY_CNV_BLIND_SPOTS: readonly MicroarrayCnvBlindSpotRow[] = Object.freeze([
  Object.freeze({
    vendor: '23andMe_v5',
    rawFileFormat: 'TSV_rsid_genotype',
    retainsLrrBaf: false,
    canCallAmy1Cnv: false,
    reason: 'Text export drops probe signal intensities required for tandem-repeat copy-number dosage',
  }),
  Object.freeze({
    vendor: 'AncestryDNA_v2',
    rawFileFormat: 'TSV_rsid_allele1_allele2',
    retainsLrrBaf: false,
    canCallAmy1Cnv: false,
    reason: 'Discrete diploid SNP genotypes cannot distinguish 2 vs 10 identical AMY1 tandem repeats',
  }),
  Object.freeze({
    vendor: 'MyHeritage_FTDNA',
    rawFileFormat: 'CSV_rsid_result',
    retainsLrrBaf: false,
    canCallAmy1Cnv: false,
    reason: 'Unphased point-SNP calls omit read-depth and long-read structural haplotype dosage',
  }),
  Object.freeze({
    vendor: 'LongRead_WGS_Benchmark',
    rawFileFormat: 'HiFi_ONT_Assembly',
    retainsLrrBaf: true,
    canCallAmy1Cnv: true,
    reason: 'Ultra-long reads span the entire multi-copy AMY1A/B/C structural locus unambiguously',
  }),
]);

/** Estimate C4 dietary fraction in [0, 1] from bone-collagen delta13C via two-endmember mixing. */
export function computeC4DietFraction(
  delta13C: number,
  c3Endmember: number = PALEODIET_CNV_CONSTANTS.c3CollagenEndmemberPermil,
  c4Endmember: number = PALEODIET_CNV_CONSTANTS.c4CollagenEndmemberPermil,
): number {
  if (typeof delta13C !== 'number' || !Number.isFinite(delta13C) || delta13C < -40 || delta13C > 5) {
    throw new RangeError(`delta13C must be a finite permil value in [-40, 5] (got ${String(delta13C)})`);
  }
  if (
    typeof c3Endmember !== 'number' ||
    !Number.isFinite(c3Endmember) ||
    c3Endmember < -40 ||
    c3Endmember > 5
  ) {
    throw new RangeError(`c3Endmember must be a finite permil value in [-40, 5] (got ${String(c3Endmember)})`);
  }
  if (
    typeof c4Endmember !== 'number' ||
    !Number.isFinite(c4Endmember) ||
    c4Endmember < -40 ||
    c4Endmember > 5 ||
    c4Endmember <= c3Endmember
  ) {
    throw new RangeError(
      `c4Endmember (${String(c4Endmember)}) must be a finite permil value in [-40, 5] greater than c3Endmember (${c3Endmember})`,
    );
  }
  const span = c4Endmember - c3Endmember;
  if (!Number.isFinite(span) || span <= 0) {
    throw new RangeError(`Endmember span c4Endmember - c3Endmember must be finite and positive (got ${String(span)})`);
  }
  const raw = (delta13C - c3Endmember) / span;
  return Math.max(0, Math.min(1, raw));
}

/** Rank IsoArcH bone-collagen paleodiet envelopes by 2D standardized Mahalanobis distance. */
export function rankPaleodietEnvelopes(
  delta13C: number,
  delta15N: number,
): readonly EnvelopeAffinityResult[] {
  if (typeof delta13C !== 'number' || !Number.isFinite(delta13C) || delta13C < -40 || delta13C > 5) {
    throw new RangeError(`delta13C must be a finite permil value in [-40, 5] (got ${String(delta13C)})`);
  }
  if (typeof delta15N !== 'number' || !Number.isFinite(delta15N) || delta15N < -5 || delta15N > 30) {
    throw new RangeError(`delta15N must be a finite permil value in [-5, 30] (got ${String(delta15N)})`);
  }
  const estimatedC4Fraction = computeC4DietFraction(delta13C);
  const scored: EnvelopeAffinityResult[] = PALEODIET_ISOTOPE_ENVELOPES.map(env => {
    const zC = (delta13C - env.meanD13C) / env.sdD13C;
    const zN = (delta15N - env.meanD15N) / env.sdD15N;
    return Object.freeze({
      envelopeId: env.id,
      mahalanobisDistance: Math.hypot(zC, zN),
      estimatedC4Fraction,
    });
  });
  scored.sort((a, b) =>
    a.mahalanobisDistance !== b.mahalanobisDistance
      ? a.mahalanobisDistance - b.mahalanobisDistance
      : a.envelopeId.localeCompare(b.envelopeId),
  );
  return Object.freeze(scored);
}

/** Compute mean diploid AMY1 copy-number expansion rate per generation over a BP interval. */
export function computeAmy1ExpansionRatePerGen(
  cnStart: number,
  cnEnd: number,
  tStartBp: number,
  tEndBp: number,
  generationYears = 28,
): number {
  if (typeof cnStart !== 'number' || !Number.isFinite(cnStart) || cnStart <= 0 || cnStart > 50) {
    throw new RangeError(`cnStart must be a finite number in (0, 50] (got ${String(cnStart)})`);
  }
  if (typeof cnEnd !== 'number' || !Number.isFinite(cnEnd) || cnEnd <= 0 || cnEnd > 50) {
    throw new RangeError(`cnEnd must be a finite number in (0, 50] (got ${String(cnEnd)})`);
  }
  if (typeof tStartBp !== 'number' || !Number.isFinite(tStartBp) || tStartBp <= 0) {
    throw new RangeError(`tStartBp must be a finite positive age BP (got ${String(tStartBp)})`);
  }
  if (typeof tEndBp !== 'number' || !Number.isFinite(tEndBp) || tEndBp < 0 || tEndBp >= tStartBp) {
    throw new RangeError(`tEndBp (${String(tEndBp)}) must be in [0, tStartBp)`);
  }
  if (
    typeof generationYears !== 'number' ||
    !Number.isFinite(generationYears) ||
    generationYears <= 0 ||
    generationYears > 100
  ) {
    throw new RangeError(`generationYears must be a finite number in (0, 100] (got ${String(generationYears)})`);
  }
  const generations = (tStartBp - tEndBp) / generationYears;
  if (!Number.isFinite(generations) || generations <= 0) {
    throw new RangeError('Time interval underflowed to non-positive generation count');
  }
  const rate = (cnEnd - cnStart) / generations;
  if (!Number.isFinite(rate)) {
    throw new RangeError('Computed AMY1 expansion rate overflowed finite bounds');
  }
  return rate;
}
