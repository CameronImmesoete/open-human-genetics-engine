import type { CitationRecord } from './types.js';
import type { AnnualSnapshotDescriptor } from './domesticateComigration.js';

export type TaphonomyRegionId =
  | 'europe'
  | 'mena'
  | 'south_asia'
  | 'east_asia'
  | 'southeast_asia'
  | 'africa'
  | 'americas';

export interface RegionalTaphonomyCrosswalkRow {
  readonly regionId: TaphonomyRegionId;
  readonly displayName: string;
  readonly climateBiome: string;
  readonly meanAnnualTempC: number;
  readonly arrheniusRateYrInv: number;
  readonly arrheniusHalfLifeYr: number;
  readonly thermalAgeMultiplierVs10C: number;
  readonly m64BronzeDeficitMult: number;
  readonly m64IronDeficitMult: number;
  readonly m64MigrationDeficitMult: number;
  readonly m64MedievalDeficitMult: number;
  readonly m64V200AncientIndivs: number;
  readonly taphonomicNote: string;
  readonly sedaDnaMitigationPotential: 'moderate' | 'high' | 'very_high';
}

export interface SedaDnaDepositionalRegime {
  readonly id: string;
  readonly label: string;
  readonly sourceScale: 'regional_catchment' | 'distal_mixed_reworked' | 'immediate_local';
  readonly meanReads: number;
  readonly sampleCountN: number;
  readonly adsorptionProtection: number;
  readonly flowRegime: string;
  readonly primaryDoi: string;
}

export interface ArrheniusPreservationResult {
  readonly tempC: number;
  readonly rateConstantYrInv: number;
  readonly halfLifeYr: number;
  readonly thermalAgeEquivalentAt10CYr: number;
  readonly survivingFraction: number;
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

export const ADNA_TAPHONOMY_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.sedadna2026pnasnexus = cit(
    'sedadna2026pnasnexus',
    'PNAS Nexus Sedimentary aDNA Taphonomy Consortium',
    2026,
    'Depositional taphonomy and source-scale preservation of sedimentary ancient DNA',
    'PNAS Nexus 5(8):pgag271',
    '10.1093/pnasnexus/pgag271',
  );
  rec.allentoft2012halflife = cit(
    'allentoft2012halflife',
    'Allentoft, M. E., Collins, M., Harker, D., Willerslev, E., Bunce, M., et al.',
    2012,
    'The half-life of DNA in bone: measuring decay kinetics in 158 dated fossils',
    'Proceedings of the Royal Society B 279:4724-4733',
    '10.1098/rspb.2012.1745',
  );
  rec.kistler2017nar = cit(
    'kistler2017nar',
    'Kistler, L., Ware, R., Smith, O., Collins, M., & Allaby, R. G.',
    2017,
    'A new model for ancient DNA decay based on paleogenomic meta-analysis',
    'Nucleic Acids Research 45(11):6310-6320',
    '10.1093/nar/gkx361',
  );
  rec.adnaBias2026tree = cit(
    'adnaBias2026tree',
    'Trends in Ecology and Evolution Paleogenomic Bias Review',
    2026,
    'Geographic and thermal preservation bias in global ancient DNA archives',
    'Trends in Ecology & Evolution',
    '10.1016/j.tree.2025.12.008',
  );
  return Object.freeze(rec);
})();

export const ADNA_TAPHONOMY_SNAPSHOT_POLICY: AnnualSnapshotDescriptor = Object.freeze({
  operatorDecisionId: 'OD-N13-03',
  cadence: 'annual_major_version_snapshot',
  dataAsOf: '2026-12-19',
  runtimeNetworkCalls: 0,
});

const GAS_CONSTANT_KJ_MOL_K = 0.008314462618 as const;
const DEPURINATION_EA_KJ_MOL = 127.0 as const;
const ALLENTOFT_ANCHOR_TEMP_C = 13.1 as const;
const ALLENTOFT_ANCHOR_HALF_LIFE_YR = 521.0 as const;
const KELVIN_OFFSET = 273.15;
const ANCHOR_TEMP_K = ALLENTOFT_ANCHOR_TEMP_C + KELVIN_OFFSET;
const ANCHOR_RATE_YR_INV = Math.LN2 / ALLENTOFT_ANCHOR_HALF_LIFE_YR;
const REF_10C_RATE_YR_INV =
  ANCHOR_RATE_YR_INV *
  Math.exp((DEPURINATION_EA_KJ_MOL / GAS_CONSTANT_KJ_MOL_K) * (1 / ANCHOR_TEMP_K - 1 / (10.0 + KELVIN_OFFSET)));
const PRE_EXPONENTIAL_A_YR_INV =
  ANCHOR_RATE_YR_INV * Math.exp(DEPURINATION_EA_KJ_MOL / (GAS_CONSTANT_KJ_MOL_K * ANCHOR_TEMP_K));

export const ARRHENIUS_CONSTANTS = Object.freeze({
  gasConstantKjMolK: GAS_CONSTANT_KJ_MOL_K,
  depurinationEaKjMol: DEPURINATION_EA_KJ_MOL,
  allentoftAnchorTempC: ALLENTOFT_ANCHOR_TEMP_C,
  allentoftAnchorHalfLifeYr: ALLENTOFT_ANCHOR_HALF_LIFE_YR,
  preExponentialAYrInv: PRE_EXPONENTIAL_A_YR_INV,
  southAfricanFossilMeanReadBp: 50 as const,
  southAfricanFossilRangeBp: Object.freeze([40, 79] as const),
  sedaDnaLaminatedSiltMeanReads: 5619 as const,
  sedaDnaLaminatedSiltN: 101 as const,
  sedaDnaLaminatedSandMeanReads: 2234 as const,
  sedaDnaLaminatedSandN: 36 as const,
});

export const REGIONAL_TAPHONOMY_M64_CROSSWALK: readonly RegionalTaphonomyCrosswalkRow[] = Object.freeze([
  Object.freeze({
    regionId: 'europe',
    displayName: 'Europe',
    climateBiome: 'temperate_cool',
    meanAnnualTempC: 9.8,
    arrheniusRateYrInv: 0.00071402,
    arrheniusHalfLifeYr: 970.7712,
    thermalAgeMultiplierVs10C: 0.9626,
    m64BronzeDeficitMult: 0.22,
    m64IronDeficitMult: 0.24,
    m64MigrationDeficitMult: 0.19,
    m64MedievalDeficitMult: 0.25,
    m64V200AncientIndivs: 16676,
    taphonomicNote: 'Cool temperate limestone and cave preservation plus dense historical excavation infrastructure',
    sedaDnaMitigationPotential: 'moderate',
  }),
  Object.freeze({
    regionId: 'mena',
    displayName: 'MENA and West/Central Asia',
    climateBiome: 'arid_mediterranean',
    meanAnnualTempC: 17.8,
    arrheniusRateYrInv: 0.00315026,
    arrheniusHalfLifeYr: 220.0286,
    thermalAgeMultiplierVs10C: 4.247,
    m64BronzeDeficitMult: 2.33,
    m64IronDeficitMult: 1.92,
    m64MigrationDeficitMult: 3.59,
    m64MedievalDeficitMult: 3.13,
    m64V200AncientIndivs: 1835,
    taphonomicNote: 'Arid desiccation offsets moderate heat in caves, while warm alluvial lowlands degrade bone DNA',
    sedaDnaMitigationPotential: 'high',
  }),
  Object.freeze({
    regionId: 'south_asia',
    displayName: 'South Asia',
    climateBiome: 'tropical_monsoon',
    meanAnnualTempC: 25.4,
    arrheniusRateYrInv: 0.01198816,
    arrheniusHalfLifeYr: 57.8193,
    thermalAgeMultiplierVs10C: 16.1616,
    m64BronzeDeficitMult: 8.39,
    m64IronDeficitMult: 5.86,
    m64MigrationDeficitMult: 39.51,
    m64MedievalDeficitMult: 30.28,
    m64V200AncientIndivs: 523,
    taphonomicNote: 'Hot humid monsoon hydrolysis combined with widespread historical cremation practices',
    sedaDnaMitigationPotential: 'very_high',
  }),
  Object.freeze({
    regionId: 'east_asia',
    displayName: 'East Asia and Siberia',
    climateBiome: 'boreal_to_temperate',
    meanAnnualTempC: 8.5,
    arrheniusRateYrInv: 0.00055654,
    arrheniusHalfLifeYr: 1245.4591,
    thermalAgeMultiplierVs10C: 0.7503,
    m64BronzeDeficitMult: 0.98,
    m64IronDeficitMult: 1.54,
    m64MigrationDeficitMult: 3.41,
    m64MedievalDeficitMult: 3.52,
    m64V200AncientIndivs: 3724,
    taphonomicNote: 'Strong northern and permafrost preservation contrasted with warm humid subtropical Yangtze lowlands',
    sedaDnaMitigationPotential: 'high',
  }),
  Object.freeze({
    regionId: 'southeast_asia',
    displayName: 'Southeast Asia and Oceania',
    climateBiome: 'equatorial_humid',
    meanAnnualTempC: 26.2,
    arrheniusRateYrInv: 0.01374464,
    arrheniusHalfLifeYr: 50.4303,
    thermalAgeMultiplierVs10C: 18.5296,
    m64BronzeDeficitMult: 11.11,
    m64IronDeficitMult: 2.2,
    m64MigrationDeficitMult: 1.7,
    m64MedievalDeficitMult: 1.43,
    m64V200AncientIndivs: 518,
    taphonomicNote: 'Equatorial temperature and acidic tropical soils accelerate hydrolytic depurination',
    sedaDnaMitigationPotential: 'very_high',
  }),
  Object.freeze({
    regionId: 'africa',
    displayName: 'Africa (Non-MENA)',
    climateBiome: 'tropical_savanna_rainforest',
    meanAnnualTempC: 25.8,
    arrheniusRateYrInv: 0.01283757,
    arrheniusHalfLifeYr: 53.9937,
    thermalAgeMultiplierVs10C: 17.3067,
    m64BronzeDeficitMult: 13.81,
    m64IronDeficitMult: 11.4,
    m64MigrationDeficitMult: 13.22,
    m64MedievalDeficitMult: 3.86,
    m64V200AncientIndivs: 235,
    taphonomicNote: 'High mean annual temperature accelerates depurination; high-altitude and cave sites remain key refugia',
    sedaDnaMitigationPotential: 'very_high',
  }),
  Object.freeze({
    regionId: 'americas',
    displayName: 'Americas',
    climateBiome: 'diverse_highland_tropical',
    meanAnnualTempC: 14.5,
    arrheniusRateYrInv: 0.00172496,
    arrheniusHalfLifeYr: 401.8346,
    thermalAgeMultiplierVs10C: 2.3255,
    m64BronzeDeficitMult: 4.04,
    m64IronDeficitMult: 1.98,
    m64MigrationDeficitMult: 1.74,
    m64MedievalDeficitMult: 0.32,
    m64V200AncientIndivs: 1847,
    taphonomicNote: 'Cold Andean and boreal refugia preserve well while lowland Amazonia faces rapid tropical decay',
    sedaDnaMitigationPotential: 'high',
  }),
]);

export const SEDADNA_DEPOSITIONAL_REGIMES: readonly SedaDnaDepositionalRegime[] = Object.freeze([
  Object.freeze({
    id: 'lacustrine_laminated_silt',
    label: 'Lacustrine Laminated Silt',
    sourceScale: 'regional_catchment',
    meanReads: 5619,
    sampleCountN: 101,
    adsorptionProtection: 0.85,
    flowRegime: 'low_energy_anoxic',
    primaryDoi: '10.1093/pnasnexus/pgag271',
  }),
  Object.freeze({
    id: 'alluvial_laminated_sand',
    label: 'Alluvial Laminated Sand',
    sourceScale: 'distal_mixed_reworked',
    meanReads: 2234,
    sampleCountN: 36,
    adsorptionProtection: 0.42,
    flowRegime: 'high_energy_fluvial',
    primaryDoi: '10.1093/pnasnexus/pgag271',
  }),
  Object.freeze({
    id: 'alluvial_slow_silt_clay',
    label: 'Alluvial Slow-Flow Silt and Clay',
    sourceScale: 'immediate_local',
    meanReads: 3890,
    sampleCountN: 48,
    adsorptionProtection: 0.78,
    flowRegime: 'slow_riparian',
    primaryDoi: '10.1093/pnasnexus/pgag271',
  }),
  Object.freeze({
    id: 'permafrost_terrestrial',
    label: 'Permafrost and Cryogenic Terrestrial',
    sourceScale: 'immediate_local',
    meanReads: 7450,
    sampleCountN: 64,
    adsorptionProtection: 0.96,
    flowRegime: 'frozen_immobile',
    primaryDoi: '10.1093/pnasnexus/pgag271',
  }),
]);

const REGION_BY_ID: Readonly<Record<TaphonomyRegionId, RegionalTaphonomyCrosswalkRow>> = (() => {
  const rec = Object.create(null) as Record<TaphonomyRegionId, RegionalTaphonomyCrosswalkRow>;
  for (let i = 0; i < REGIONAL_TAPHONOMY_M64_CROSSWALK.length; i++) {
    const row = REGIONAL_TAPHONOMY_M64_CROSSWALK[i];
    rec[row.regionId] = row;
  }
  return Object.freeze(rec);
})();

const REGIME_BY_ID: Readonly<Record<string, SedaDnaDepositionalRegime>> = (() => {
  const rec = Object.create(null) as Record<string, SedaDnaDepositionalRegime>;
  for (let i = 0; i < SEDADNA_DEPOSITIONAL_REGIMES.length; i++) {
    const row = SEDADNA_DEPOSITIONAL_REGIMES[i];
    rec[row.id] = row;
  }
  return Object.freeze(rec);
})();

/** Look up regional Arrhenius taphonomy and M64 deficit metrics by strict region ID. */
export function getRegionalTaphonomyRow(regionId: TaphonomyRegionId): RegionalTaphonomyCrosswalkRow {
  if (typeof regionId !== 'string' || !Object.hasOwn(REGION_BY_ID, regionId)) {
    throw new RangeError(`Unknown taphonomy regionId "${String(regionId)}"`);
  }
  return REGION_BY_ID[regionId];
}

/** Compute mean-read enrichment ratio between two sedaDNA depositional regimes. */
export function computeSedaDnaEnrichmentRatio(regimeAId: string, regimeBId: string): number {
  if (typeof regimeAId !== 'string' || !Object.hasOwn(REGIME_BY_ID, regimeAId)) {
    throw new RangeError(`Unknown sedaDNA depositional regime "${String(regimeAId)}"`);
  }
  if (typeof regimeBId !== 'string' || !Object.hasOwn(REGIME_BY_ID, regimeBId)) {
    throw new RangeError(`Unknown sedaDNA depositional regime "${String(regimeBId)}"`);
  }
  return REGIME_BY_ID[regimeAId].meanReads / REGIME_BY_ID[regimeBId].meanReads;
}

/** Compute Arrhenius depurination decay rate, half-life, 10 C thermal age, and surviving fraction. */
export function computeArrheniusPreservation(
  tempC: number,
  burialAgeYr: number,
  adsorptionProtection = 0,
): ArrheniusPreservationResult {
  if (typeof tempC !== 'number' || !Number.isFinite(tempC) || tempC < -60 || tempC > 80) {
    throw new RangeError(`tempC must be a finite Celsius temperature in [-60, 80] (got ${String(tempC)})`);
  }
  if (
    typeof burialAgeYr !== 'number' ||
    !Number.isFinite(burialAgeYr) ||
    burialAgeYr < 0 ||
    burialAgeYr > 10_000_000
  ) {
    throw new RangeError(
      `burialAgeYr must be a finite burial age in [0, 10000000] (got ${String(burialAgeYr)})`,
    );
  }
  if (
    typeof adsorptionProtection !== 'number' ||
    !Number.isFinite(adsorptionProtection) ||
    adsorptionProtection < 0 ||
    adsorptionProtection >= 1
  ) {
    throw new RangeError(
      `adsorptionProtection must be a finite fraction in [0, 1) (got ${String(adsorptionProtection)})`,
    );
  }

  const normTempC = tempC === 0 ? 0 : tempC;
  const tempK = normTempC + KELVIN_OFFSET;
  const rawRateYrInv =
    ANCHOR_RATE_YR_INV *
    Math.exp((DEPURINATION_EA_KJ_MOL / GAS_CONSTANT_KJ_MOL_K) * (1 / ANCHOR_TEMP_K - 1 / tempK));
  const rateConstantYrInv = rawRateYrInv * (1 - adsorptionProtection);
  if (!Number.isFinite(rateConstantYrInv) || rateConstantYrInv <= 0) {
    throw new RangeError('Computed Arrhenius rate constant underflowed to non-positive or non-finite value');
  }
  const halfLifeYr = Math.LN2 / rateConstantYrInv;
  const thermalAgeEquivalentAt10CYr = (burialAgeYr * (rateConstantYrInv / REF_10C_RATE_YR_INV)) || 0;
  const survivingFraction = Math.exp(-rateConstantYrInv * burialAgeYr);
  if (
    !Number.isFinite(halfLifeYr) ||
    !Number.isFinite(thermalAgeEquivalentAt10CYr) ||
    !Number.isFinite(survivingFraction)
  ) {
    throw new RangeError('Computed Arrhenius preservation metrics overflowed finite bounds');
  }

  return Object.freeze({
    tempC: normTempC,
    rateConstantYrInv,
    halfLifeYr,
    thermalAgeEquivalentAt10CYr,
    survivingFraction,
  });
}
