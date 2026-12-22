import type { CitationRecord } from './types.js';

export type ReferenceBuildEraId = 'GRCh37' | 'GRCh38' | 'HPRC1' | 'HPRC2';
export type SuperpopulationCode = 'AFR' | 'AMR' | 'EAS' | 'SAS' | 'EUR';

export interface ReferenceEraBenchmark {
  readonly id: ReferenceBuildEraId;
  readonly label: string;
  readonly haplotypes: number;
  readonly commonVariantCapturePct: number;
  readonly unreliableRegionPct: number;
  readonly multiallelicSvPct: number;
  readonly difficultRegionsPct: number;
  readonly dtcCompatibility: string;
}

export interface SuperpopulationAscertainmentRow {
  readonly code: SuperpopulationCode;
  readonly label: string;
  readonly hprc2NovelSeqMbPerHap: number;
  readonly rareMeiNoveltyIndex: number;
  readonly linearRefBiasScore: number;
  readonly array1240kCaptureRatio: number;
  readonly hoArrayHetDistortionRatio: number;
  readonly hprc2GainNote: string;
}

export interface ChallengingStructuralLocus {
  readonly locus: string;
  readonly chr: string;
  readonly svClass: string;
  readonly missedByLinearRef: true;
  readonly educationalSummary: string;
}

export interface CoordinatePolicyDescriptor {
  readonly operatorDecisionId: 'OD-N13-02';
  readonly rsidExplorerBuild: 'GRCh37/hg19';
  readonly educationalBiasComparatorOnly: true;
  readonly personalWgsUpload: false;
}

export interface AscertainmentGapResult {
  readonly codeA: SuperpopulationCode;
  readonly codeB: SuperpopulationCode;
  readonly captureGap: number;
  readonly hetDistortionSpread: number;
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

export const PANGENOME_BIAS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.allofus2024genomics = cit(
    'allofus2024genomics',
    'All of Us Research Program Genomics Investigators',
    2024,
    'Genomic data in the All of Us Research Program',
    'Nature 627:340-346',
    '10.1038/s41586-023-06957-x',
  );
  rec.liao2023hprc1 = cit(
    'liao2023hprc1',
    'Liao, W.-W., Asri, M., Ebler, J., Marschall, T., Hall, I. M., Li, H., Paten, B., et al.',
    2023,
    'A draft human pangenome reference',
    'Nature 617:312-324',
    '10.1038/s41586-023-05896-x',
  );
  rec.igrs2015phase3 = cit(
    'igrs2015phase3',
    '1000 Genomes Project Consortium',
    2015,
    'A global reference for human genetic variation',
    'Nature 526:68-74',
    '10.1038/nature15393',
  );
  return Object.freeze(rec);
})();

export const PANGENOME_COORDINATE_POLICY: CoordinatePolicyDescriptor = Object.freeze({
  operatorDecisionId: 'OD-N13-02',
  rsidExplorerBuild: 'GRCh37/hg19',
  educationalBiasComparatorOnly: true,
  personalWgsUpload: false,
});

export const PANGENOME_BIAS_CONSTANTS = Object.freeze({
  hprc2Haplotypes: 460,
  hprc1Haplotypes: 94,
  allOfUsV8CommonSmallVariantsCovered: 7233162,
  allOfUsV8CommonCoveragePct: 99.43,
  hprc2UnreliableRegionPct: 3.1,
  hprc1UnreliableRegionPct: 6.9,
  medianReferenceDivergentGenesPerHaplotype: 53,
  novelIsoformsDiscovered: 74897,
  pangenomeSpecificLeadEqtlPct: 20.3,
  hprc2MultiallelicSvPct: 2.5,
  thousandGenomesMultiallelicSvPct: 0.6,
  hprc2DifficultRegionsPct: 28.1,
  linearDifficultRegionsPct: 21.7,
} as const);

export const REFERENCE_ERA_BENCHMARKS: readonly ReferenceEraBenchmark[] = Object.freeze([
  Object.freeze({
    id: 'GRCh37',
    label: 'GRCh37 / hg19 (2009 Linear Mosaic)',
    haplotypes: 1,
    commonVariantCapturePct: 78.5,
    unreliableRegionPct: 11.4,
    multiallelicSvPct: 0.4,
    difficultRegionsPct: 18.2,
    dtcCompatibility: 'Primary DTC microarray coordinate baseline',
  }),
  Object.freeze({
    id: 'GRCh38',
    label: 'GRCh38 / hg38 (2013 Linear Reference)',
    haplotypes: 1,
    commonVariantCapturePct: 84.2,
    unreliableRegionPct: 8.9,
    multiallelicSvPct: 0.6,
    difficultRegionsPct: 21.7,
    dtcCompatibility: 'Modern clinical and research linear reference',
  }),
  Object.freeze({
    id: 'HPRC1',
    label: 'HPRC Release 1 (2023 Draft Pangenome)',
    haplotypes: 94,
    commonVariantCapturePct: 94.1,
    unreliableRegionPct: 6.9,
    multiallelicSvPct: 1.8,
    difficultRegionsPct: 25.4,
    dtcCompatibility: 'First multi-ancestry pangenome graph',
  }),
  Object.freeze({
    id: 'HPRC2',
    label: 'HPRC Release 2 (Jul 2026 Pangenome)',
    haplotypes: 460,
    commonVariantCapturePct: 99.43,
    unreliableRegionPct: 3.1,
    multiallelicSvPct: 2.5,
    difficultRegionsPct: 28.1,
    dtcCompatibility: 'Near-complete common variation graph benchmark',
  }),
]);

export const SUPERPOPULATION_ASCERTAINMENT: readonly SuperpopulationAscertainmentRow[] = Object.freeze([
  Object.freeze({
    code: 'AFR',
    label: 'African Superpopulation',
    hprc2NovelSeqMbPerHap: 18.4,
    rareMeiNoveltyIndex: 1.0,
    linearRefBiasScore: 0.92,
    array1240kCaptureRatio: 0.74,
    hoArrayHetDistortionRatio: 0.86,
    hprc2GainNote: 'Highest non-reference structural, mobile-element, and rare-variant diversity',
  }),
  Object.freeze({
    code: 'AMR',
    label: 'Americas Superpopulation',
    hprc2NovelSeqMbPerHap: 13.1,
    rareMeiNoveltyIndex: 0.68,
    linearRefBiasScore: 0.66,
    array1240kCaptureRatio: 0.82,
    hoArrayHetDistortionRatio: 0.94,
    hprc2GainNote: 'Multi-continental admixture and Indigenous American structural alleles',
  }),
  Object.freeze({
    code: 'EAS',
    label: 'East Asian Superpopulation',
    hprc2NovelSeqMbPerHap: 12.6,
    rareMeiNoveltyIndex: 0.62,
    linearRefBiasScore: 0.61,
    array1240kCaptureRatio: 0.86,
    hoArrayHetDistortionRatio: 0.96,
    hprc2GainNote: 'Resolved East Asian segmental duplications and regulatory SVs',
  }),
  Object.freeze({
    code: 'SAS',
    label: 'South Asian Superpopulation',
    hprc2NovelSeqMbPerHap: 13.8,
    rareMeiNoveltyIndex: 0.65,
    linearRefBiasScore: 0.64,
    array1240kCaptureRatio: 0.84,
    hoArrayHetDistortionRatio: 0.95,
    hprc2GainNote: 'Endogamous founder structural variants under-sampled on legacy arrays',
  }),
  Object.freeze({
    code: 'EUR',
    label: 'European Superpopulation',
    hprc2NovelSeqMbPerHap: 10.9,
    rareMeiNoveltyIndex: 0.51,
    linearRefBiasScore: 0.34,
    array1240kCaptureRatio: 0.93,
    hoArrayHetDistortionRatio: 1.06,
    hprc2GainNote: 'Closest baseline to legacy GRCh37/GRCh38 linear assembly backbone',
  }),
]);

export const CHALLENGING_STRUCTURAL_LOCI: readonly ChallengingStructuralLocus[] = Object.freeze([
  Object.freeze({
    locus: 'AMY1',
    chr: '1p21.1',
    svClass: 'tandem_cnv',
    missedByLinearRef: true,
    educationalSummary: 'Multi-copy salivary amylase repeat array invisible to consumer point-SNP arrays',
  }),
  Object.freeze({
    locus: 'MHC_HLA',
    chr: '6p21.3',
    svClass: 'hypervariable_haplotype',
    missedByLinearRef: true,
    educationalSummary: 'Extreme balancing-selection haplotype divergence causing linear alignment drops',
  }),
  Object.freeze({
    locus: 'RH_LOCUS',
    chr: '1p36.11',
    svClass: 'paralogous_deletion_conversion',
    missedByLinearRef: true,
    educationalSummary: 'RHD/RHCE segmental duplication and gene-conversion architecture',
  }),
  Object.freeze({
    locus: 'LPA_KIV2',
    chr: '6q25.3',
    svClass: 'vntr_copy_number',
    missedByLinearRef: true,
    educationalSummary: 'Kringle-IV type 2 variable tandem repeat spanning tens of kilobases',
  }),
  Object.freeze({
    locus: 'KIR',
    chr: '19q13.4',
    svClass: 'gene_content_haplotype',
    missedByLinearRef: true,
    educationalSummary: 'Natural-killer receptor cluster varying in total gene count across haplotypes',
  }),
  Object.freeze({
    locus: 'CYP2D6_CLUSTER',
    chr: '22q13.2',
    svClass: 'pseudogene_rearrangement',
    missedByLinearRef: true,
    educationalSummary:
      'Educational structural-mapping exemplar of CYP2D6/CYP2D7 paralogous recombination (non-clinical)',
  }),
]);

const SUPERPOP_BY_CODE: Readonly<Record<SuperpopulationCode, SuperpopulationAscertainmentRow>> = (() => {
  const rec = Object.create(null) as Record<SuperpopulationCode, SuperpopulationAscertainmentRow>;
  for (let i = 0; i < SUPERPOPULATION_ASCERTAINMENT.length; i++) {
    const row = SUPERPOPULATION_ASCERTAINMENT[i];
    rec[row.code] = row;
  }
  return Object.freeze(rec);
})();

/** Look up superpopulation ascertainment metrics by strict 3-letter code. */
export function getSuperpopulationAscertainment(
  code: SuperpopulationCode,
): SuperpopulationAscertainmentRow {
  if (typeof code !== 'string' || !Object.hasOwn(SUPERPOP_BY_CODE, code)) {
    throw new RangeError(`Unknown superpopulation code "${String(code)}"`);
  }
  return SUPERPOP_BY_CODE[code];
}

/** Compute the blind-spot fraction 1 - (linearCoveragePct / pangenomeCoveragePct). */
export function computeLinearReferenceBlindSpot(
  linearCoveragePct: number,
  pangenomeCoveragePct: number = PANGENOME_BIAS_CONSTANTS.allOfUsV8CommonCoveragePct,
): number {
  if (
    typeof linearCoveragePct !== 'number' ||
    !Number.isFinite(linearCoveragePct) ||
    linearCoveragePct < 0 ||
    linearCoveragePct > 100
  ) {
    throw new RangeError(`linearCoveragePct must be a finite percentage in [0, 100] (got ${String(linearCoveragePct)})`);
  }
  if (
    typeof pangenomeCoveragePct !== 'number' ||
    !Number.isFinite(pangenomeCoveragePct) ||
    pangenomeCoveragePct <= 0 ||
    pangenomeCoveragePct > 100
  ) {
    throw new RangeError(
      `pangenomeCoveragePct must be a finite percentage in (0, 100] (got ${String(pangenomeCoveragePct)})`,
    );
  }
  if (linearCoveragePct > pangenomeCoveragePct) {
    throw new RangeError(
      `linearCoveragePct (${linearCoveragePct}) cannot exceed pangenomeCoveragePct (${pangenomeCoveragePct})`,
    );
  }
  const blindSpot = 1 - linearCoveragePct / pangenomeCoveragePct;
  if (!Number.isFinite(blindSpot)) {
    throw new RangeError('Computed linear-reference blind spot overflowed finite bounds');
  }
  return blindSpot;
}

/** Compute relative reduction in unreliable haplotype regions: (baseline - improved) / baseline. */
export function computeUnreliableReductionRatio(
  baselineUnreliablePct: number,
  improvedUnreliablePct: number,
): number {
  if (
    typeof baselineUnreliablePct !== 'number' ||
    !Number.isFinite(baselineUnreliablePct) ||
    baselineUnreliablePct <= 0 ||
    baselineUnreliablePct > 100
  ) {
    throw new RangeError(
      `baselineUnreliablePct must be a finite percentage in (0, 100] (got ${String(baselineUnreliablePct)})`,
    );
  }
  if (
    typeof improvedUnreliablePct !== 'number' ||
    !Number.isFinite(improvedUnreliablePct) ||
    improvedUnreliablePct < 0 ||
    improvedUnreliablePct > 100
  ) {
    throw new RangeError(
      `improvedUnreliablePct must be a finite percentage in [0, 100] (got ${String(improvedUnreliablePct)})`,
    );
  }
  const reduction = (baselineUnreliablePct - improvedUnreliablePct) / baselineUnreliablePct;
  if (!Number.isFinite(reduction)) {
    throw new RangeError('Computed unreliable-region reduction ratio overflowed finite bounds');
  }
  return reduction;
}

/** Compare 1240k capture ratio gap and Human Origins heterozygosity distortion spread between two superpopulations. */
export function computeAscertainmentGap(
  codeA: SuperpopulationCode,
  codeB: SuperpopulationCode,
): AscertainmentGapResult {
  const rowA = getSuperpopulationAscertainment(codeA);
  const rowB = getSuperpopulationAscertainment(codeB);
  return Object.freeze({
    codeA: rowA.code,
    codeB: rowB.code,
    captureGap: rowA.array1240kCaptureRatio - rowB.array1240kCaptureRatio,
    hetDistortionSpread: rowA.hoArrayHetDistortionRatio - rowB.hoArrayHetDistortionRatio,
  });
}
