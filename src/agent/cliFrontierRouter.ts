/**
 * Pure TypeScript CLI frontier sub-routers for v3.1.0, v3.2.0, v3.3.0, and v4.8.5+
 * strictly lazy G25-free modules. Zero Node built-ins; uses pure-ES2022 utf8ByteLength for byte caps.
 */

import type { CliErrorCtor } from './cliRegistry.js';
import { utf8ByteLength } from './sharedEnums.js';
import { V5_CLI_COMMAND_FLAGS, V5_CLI_COMMAND_NAMES, V5_CLI_HELP_LINES, dispatchV5Cli } from '../toolRegistryV5.js';

export interface CliDispatchResult {
  readonly data: unknown;
  readonly text: string;
}

export type CliFlags = Record<string, string | boolean | undefined>;

const MAX_JSON_FLAG_BYTES = 262_144;
const FORBIDDEN_JSON_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export const V310_COMMAND_NAMES: readonly string[] = Object.freeze([
  'herv-k-phylogeny',
  'imputation-bias-lab',
  'multi-ancestry-finemap',
  'radiocarbon-reservoir-bayes',
  'track-b-procrustes',
]);

export const V310_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'herv-k-phylogeny': new Set([
    'mode', 'ltr-length', 'transitions', 'transversions', 'model', 'mu',
    'empty', 'provirus', 'solo-ltr', 'excision-rate', 'generations',
    'ploidy', 'counts-json',
  ]),
  'imputation-bias-lab': new Set([
    'mode', 'coverage', 'maf', 'region', 'method', 'snps-per-10mb', 'f3', 'target-freq',
  ]),
  'multi-ancestry-finemap': new Set(['mode', 'preset', 'input-json']),
  'radiocarbon-reservoir-bayes': new Set([
    'mode', 'c14-bp', 'c14-sigma', 'curve', 'marine-fraction', 'marine-sigma',
    'delta-r', 'delta-r-sigma', 'd13c', 'd15n', 'min-cal-bp', 'max-cal-bp', 'chain-json',
  ]),
  'track-b-procrustes': new Set(['mode', 'anchors-json', 'folds']),
});

export const V310_HELP_LINES: readonly string[] = Object.freeze([
  '  herv-k-phylogeny                  Lazy 99-provirus HERV-K (HML-2) LTR clock, solo-LTR excision, & 3-state HWE (--mode catalogue|age|excision|hwe ...)',
  '  imputation-bias-lab               Lazy low-coverage aDNA GLIMPSE2/QUILT2 imputation bias, coverage cliff, & -alpha_pull*f3 lab (--mode evaluate|compare|curve ...)',
  '  multi-ancestry-finemap            Lazy MultiSuSiE nonsingular Woodbury multi-ancestry fine-mapping & CS95 solver (--mode presets|preset|run ...)',
  '  radiocarbon-reservoir-bayes       Lazy Bayesian IntCal20/Marine20/SHCal20 Delta R + sigma_fm radiocarbon calibrator & chains (--mode calibrate|trophic|chain ...)',
  '  track-b-procrustes                Lazy Open-Basis Track B orthogonal Procrustes alignment & 10-fold CV RMSE < 0.0040 gate (--mode info|cv ...)',
]);

export const V320_COMMAND_NAMES: readonly string[] = Object.freeze([
  'centromere-hor-dynamics',
  'xpar-dosage-evolution',
  'mitonuclear-disequilibrium',
  'roh-endogamy-lab',
  'pca-missingness-lab',
  'qpadm-fdr-ssl-auditor',
]);

export const V320_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'centromere-hor-dynamics': new Set(['mode', 'paternal-age', 'maternal-age', 'initial-monomers', 'min-barrier', 'uxo-rate', 'step-monomers', 'generations', 'lambda']),
  'xpar-dosage-evolution': new Set(['mode', 'female-ne', 'male-ne', 'escape', 'ohno-u', 'observed-xi', 'par1-mb', 'extension-kb', 'y-haplogroup']),
  'mitonuclear-disequilibrium': new Set(['mode', 'table-json', 'permutations', 'seed', 'female-a', 'male-a', 'mt-a', 'mt-b', 'nuc-a', 'nuc-b', 'generations']),
  'roh-endogamy-lab': new Set(['mode', 'ne', 'loop-m', 'shared-ancestors', 'counts-json', 'context', 'segments-json', 'snps']),
  'pca-missingness-lab': new Set(['mode', 'd-eff', 'missing-rate', 'lambda-json', 'f-out', 'input-json']),
  'qpadm-fdr-ssl-auditor': new Set(['mode', 'odds', 'proxies-m', 'sources-k', 'true-models', 'fpr', 'fnr', 'power', 'rings', 'migration-rate', 'ne', 'generations', 'input-json']),
});

export const V320_HELP_LINES: readonly string[] = Object.freeze([
  '  centromere-hor-dynamics           Lazy T2T/HPRC2 centromeric HOR diffusion, Garwood CI, & Yq12 mutability (--mode mutability|parental|diffusion|ci ...)',
  '  xpar-dosage-evolution             Lazy 115 kb ePAR (>=18 origins / 9 Y-haplogroups) & unified XCI XI(e) dosage model (--mode sex-ratio|xci|epar|presets ...)',
  '  mitonuclear-disequilibrium        Lazy ploidy-aware mitonuclear Goodman-Kruskal tau permutation & admixed discordance (--mode tau|discordance ...)',
  '  roh-endogamy-lab                  Lazy single-genome ROH length-class deconvolution, F_ROH/Ne, & 22-autosome ideogram (--mode spectrum|deconvolve|ideogram ...)',
  '  pca-missingness-lab               Lazy Zabel 2025 Eq. 15/24 SmartPCA missing-data Sigma_P & 68/95/99% ellipses (--mode benchmarks|expected|exact ...)',
  '  qpadm-fdr-ssl-auditor             Lazy Flegontova 2025 Eq. 1 qpAdm FDR, Box 2 geometry, Sigma_block, & 2D hex SSL (--mode fdr|box2|propagate|ssl ...)',
]);

export const V330_COMMAND_NAMES: readonly string[] = Object.freeze([
  'structured-coalescent-iicr',
  'adna-capture-bias',
  'adna-pmd-authentication',
]);

export const V330_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'structured-coalescent-iicr': new Set(['mode', 'ne-post', 'ne-a', 'ne-b', 'ne-anc', 't1', 't2', 'gamma', 'm-ab', 'm-ba', 'gen-years', 'time', 'input-json']),
  'adna-capture-bias': new Set(['mode', 'pa', 'pb', 'pc', 'pd', 'delta-a', 'delta-b', 'delta-c', 'delta-d', 'se', 'scheme', 'hop-rate', 'target-endog', 'lane-endog', 'libraries', 'complexity', 'reads', 'threshold', 'target-loci', 'input-json']),
  'adna-pmd-authentication': new Set(['mode', 'treatment', 'sex', 'frag-len', 'seq-err', 'discordant', 'total', 'q-alt', 'threshold', 'input-json']),
});

export const V330_HELP_LINES: readonly string[] = Object.freeze([
  '  structured-coalescent-iicr        Lazy Cousins 2025 cobraa 3-epoch 4-state CTMC, exact IICR(t), & O(K) SMC-prime LRT (--mode ctmc|iicr|lrt ...)',
  '  adna-capture-bias                 Lazy clean-room aDNA capture Delta f4 linear/quadratic skew, cross-panel VIF, UDI hopping, & LW yield (--mode skew|vif|hopping|yield|panels ...)',
  '  adna-pmd-authentication           Lazy Briggs 2007 4-param PMD MLE, Skoglund 2014 PMDS scorer, & X/mtDNA contamination MLE (--mode briggs|pmds|contamination|authenticate ...)',
]);

export const FRONTIER_CLI_COMMAND_NAMES: readonly string[] = Object.freeze([
  ...V310_COMMAND_NAMES,
  ...V320_COMMAND_NAMES,
  ...V330_COMMAND_NAMES,
  ...V5_CLI_COMMAND_NAMES,
]);

export const FRONTIER_CLI_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  ...V310_COMMAND_FLAGS,
  ...V320_COMMAND_FLAGS,
  ...V330_COMMAND_FLAGS,
  ...V5_CLI_COMMAND_FLAGS,
});

export const FRONTIER_CLI_HELP_LINES: readonly string[] = Object.freeze([
  ...V310_HELP_LINES,
  ...V320_HELP_LINES,
  ...V330_HELP_LINES,
  ...V5_CLI_HELP_LINES,
]);

export function assertSafeJson(val: unknown, flag: string, CliError: CliErrorCtor, depth = 0): void {
  if (depth > 24) throw new CliError(`Flag "--${flag}" exceeds JSON nesting depth limit.`, 'INVALID_ARGUMENT');
  if (val === null || typeof val !== 'object') return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertSafeJson(val[i], flag, CliError, depth + 1);
    return;
  }
  const rec = val as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(rec)) {
    if (FORBIDDEN_JSON_KEYS.has(k)) throw new CliError(`Forbidden key "${k}" in --${flag}.`, 'INVALID_ARGUMENT');
    assertSafeJson(rec[k], flag, CliError, depth + 1);
  }
}

export function numFlag(v: unknown, def: number, flag: string, CliError: CliErrorCtor): number {
  if (v === undefined) return def;
  if (typeof v === 'boolean' || (typeof v === 'string' && v.trim().length === 0)) {
    throw new CliError(`Flag "--${flag}" requires a numeric value.`, 'INVALID_ARGUMENT');
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new CliError(`Flag "--${flag}" must be a finite number.`, 'INVALID_ARGUMENT');
  return n;
}

export function jsonFlag(raw: unknown, flag: string, CliError: CliErrorCtor): unknown {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new CliError(`Missing or empty --${flag}.`, 'INVALID_ARGUMENT');
  }
  if (utf8ByteLength(raw) > MAX_JSON_FLAG_BYTES) {
    throw new CliError(`Flag "--${flag}" exceeds ${MAX_JSON_FLAG_BYTES} B cap.`, 'INVALID_ARGUMENT');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new CliError(
      `Invalid JSON for --${flag}: ${err instanceof Error ? err.message : String(err)}`,
      'INVALID_ARGUMENT',
    );
  }
  assertSafeJson(parsed, flag, CliError);
  return parsed;
}

async function runV310Command(command: string, flags: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  const n = (k: string, d: number): number => numFlag(flags[k], d, k, CliError);
  const j = (k: string): unknown => jsonFlag(flags[k], k, CliError);

  if (command === 'herv-k-phylogeny') {
    const mod = await import('../hervKPhylogeny.js');
    const mode = String(flags.mode ?? 'catalogue');
    if (mode === 'catalogue') {
      const data = { summary: mod.HERV_K_CATALOGUE_SUMMARY, loci: mod.HERV_K_KEY_LOCI, guard: mod.HERV_K_PHYLOGENY_GUARD };
      return { data, text: `HERV-K (HML-2) catalogue: ${data.summary.totalProviruses} proviruses (${data.loci.length} key loci)` };
    }
    if (mode === 'age') {
      const data = mod.estimateLtrInsertionAge({
        ltrLengthBp: n('ltr-length', 968),
        transitions: n('transitions', 0),
        transversions: n('transversions', 0),
        model: String(flags.model ?? 'k2p') as Parameters<typeof mod.estimateLtrInsertionAge>[0]['model'],
        muPerSitePerYear: n('mu', 1.3e-9),
      });
      return { data, text: `LTR insertion age (${data.model}): ${Math.round(data.ageYears)} yr (${data.ageMyr.toFixed(3)} Myr)` };
    }
    if (mode === 'excision') {
      const data = mod.simulateSoloLtrExcisionTrajectory({
        initialEmpty: n('empty', 0.2),
        initialProvirus: n('provirus', 0.8),
        initialSoloLtr: n('solo-ltr', 0),
        excisionRatePerGen: n('excision-rate', 0.001),
        generations: n('generations', 100),
      });
      return { data, text: `Final solo-LTR share after ${data.generations} gen: ${data.finalStates.soloLtr.toFixed(4)}` };
    }
    if (mode === 'hwe') {
      const parsed = j('counts-json');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new CliError('--counts-json must be a JSON object.', 'INVALID_ARGUMENT');
      }
      const data = mod.evaluateThreeStateHwe({
        ploidy: 'autosomal',
        ...(parsed as Record<string, unknown>),
        ...(flags.ploidy !== undefined ? { ploidy: flags.ploidy } : {}),
      } as unknown as Parameters<typeof mod.evaluateThreeStateHwe>[0]);
      return { data, text: `3-state HWE (${data.ploidy}): chi2=${data.chiSquare.toFixed(4)}, df=${data.degreesOfFreedom}, p=${data.pValue.toFixed(4)}` };
    }
    throw new CliError(`Invalid mode "${mode}" for herv-k-phylogeny`, 'INVALID_ARGUMENT');
  }

  if (command === 'imputation-bias-lab') {
    const mod = await import('../imputationBiasLab.js');
    const mode = String(flags.mode ?? 'evaluate');
    const macroRegion = String(flags.region ?? 'europe') as Parameters<typeof mod.buildCoverageCliffCurve>[0];
    const base = {
      coverageX: n('coverage', 0.5),
      maf: n('maf', 0.05),
      macroRegion,
      snpsPer10Mb: n('snps-per-10mb', 45_000),
      f3ReferenceOutgroupTarget: n('f3', 0.04),
      ...(flags['target-freq'] !== undefined ? { targetAlleleFreq: n('target-freq', 0) } : {}),
    };
    if (mode === 'evaluate') {
      const data = mod.evaluateImputationBias({
        ...base,
        method: String(flags.method ?? 'glimpse2') as Parameters<typeof mod.evaluateImputationBias>[0]['method'],
      });
      return { data, text: `Imputation (${data.method}, ${data.coverageX}x): r2=${data.rSquared.toFixed(4)}, rec=${data.recommendation}` };
    }
    if (mode === 'compare') {
      const data = mod.compareGlimpse2VsQuilt2(base);
      return { data, text: `Preferred method: ${data.preferredMethod} (delta r2=${data.rSquaredDeltaQuilt2MinusGlimpse2.toFixed(4)})` };
    }
    if (mode === 'curve') {
      const data = mod.buildCoverageCliffCurve(
        base.macroRegion,
        base.maf,
        String(flags.method ?? 'glimpse2') as Parameters<typeof mod.buildCoverageCliffCurve>[2],
      );
      return { data, text: `Coverage curve (${data.macroRegion}, ${data.method}): first pass=${String(data.firstPassCoverageX)}x` };
    }
    throw new CliError(`Invalid mode "${mode}" for imputation-bias-lab`, 'INVALID_ARGUMENT');
  }

  if (command === 'multi-ancestry-finemap') {
    const mod = await import('../multiAncestryFinemap.js');
    const mode = String(flags.mode ?? 'presets');
    if (mode === 'presets') {
      const data = { presets: mod.EVOLUTIONARY_FINEMAP_PRESETS.map(p => ({ id: p.id, locus: p.locus, summary: p.summary })) };
      return { data, text: `Evolutionary fine-mapping presets: ${data.presets.map(p => p.id).join(', ')}` };
    }
    if (mode === 'preset') {
      const p = mod.EVOLUTIONARY_FINEMAP_PRESETS.find(x => x.id === (flags.preset ?? 'OCA2_HERC2'));
      if (!p) throw new CliError(`Unknown preset "${String(flags.preset)}"`, 'INVALID_ARGUMENT');
      const data = mod.runMultiAncestryFinemap(p.input);
      return { data, text: `MultiSuSiE ${p.id}: CS95 size=${data.multiAncestryPrimaryCsSize}, shrinkage=${data.csShrinkageRatio.toFixed(3)}` };
    }
    if (mode === 'run') {
      const data = mod.runMultiAncestryFinemap(j('input-json') as Parameters<typeof mod.runMultiAncestryFinemap>[0]);
      return { data, text: `MultiSuSiE run: ${data.credibleSets.length} CS95 sets, primary size=${data.multiAncestryPrimaryCsSize}` };
    }
    throw new CliError(`Invalid mode "${mode}" for multi-ancestry-finemap`, 'INVALID_ARGUMENT');
  }

  if (command === 'radiocarbon-reservoir-bayes') {
    const mod = await import('../radiocarbonReservoirBayes.js');
    const mode = String(flags.mode ?? 'calibrate');
    if (mode === 'calibrate') {
      const data = mod.calibrateRadiocarbonDate({
        c14Bp: n('c14-bp', 1000),
        c14Sigma: n('c14-sigma', 25),
        atmosphericCurve: String(flags.curve ?? 'intcal20') as Parameters<typeof mod.calibrateRadiocarbonDate>[0]['atmosphericCurve'],
        ...(flags['marine-fraction'] !== undefined ? { marineFraction: n('marine-fraction', 0) } : {}),
        ...(flags['marine-sigma'] !== undefined ? { marineFractionSigma: n('marine-sigma', 0) } : {}),
        deltaR: n('delta-r', 0),
        deltaRSigma: n('delta-r-sigma', 0),
        ...(flags.d13c !== undefined ? { delta13C: n('d13c', 0) } : {}),
        ...(flags.d15n !== undefined ? { delta15N: n('d15n', 0) } : {}),
        ...(flags['min-cal-bp'] !== undefined ? { minCalBp: n('min-cal-bp', 0) } : {}),
        ...(flags['max-cal-bp'] !== undefined ? { maxCalBp: n('max-cal-bp', 0) } : {}),
      });
      return { data, text: `Calibrated median: ${data.medianCalBp} cal BP (${data.medianYearCe} CE), 95.4% HPD span=${data.hpd95TotalSpanYears} yr` };
    }
    if (mode === 'trophic') {
      const data = mod.estimateDietaryMarineFraction({
        delta13C: n('d13c', -17.0),
        ...(flags.d15n !== undefined ? { delta15N: n('d15n', 0) } : {}),
      });
      return { data, text: `Estimated marine fraction: ${(data.marineFraction * 100).toFixed(1)}% +/- ${(data.marineFractionSigma * 100).toFixed(1)}%` };
    }
    if (mode === 'chain') {
      const data = mod.calibrateOrderedStratigraphicChain(j('chain-json') as Parameters<typeof mod.calibrateOrderedStratigraphicChain>[0]);
      return { data, text: `Ordered stratigraphic chain (${data.stratumCount} strata): agreement=${data.agreementIndex.toFixed(3)}` };
    }
    throw new CliError(`Invalid mode "${mode}" for radiocarbon-reservoir-bayes`, 'INVALID_ARGUMENT');
  }

  if (command === 'track-b-procrustes') {
    const mod = await import('../trackBProcrustes.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = mod.TRACK_B_PROCRUSTES_CONSTANTS;
      return { data, text: `Track B Procrustes: basisCode=${data.basisCode} (${data.basisLabel}), Q-11 CV RMSE < ${data.maxGlobalCvRmse}` };
    }
    if (mode === 'cv') {
      const data = mod.crossValidateTrackBProcrustes(
        j('anchors-json') as Parameters<typeof mod.crossValidateTrackBProcrustes>[0],
        { folds: n('folds', 10) },
      );
      return { data, text: `Track B Procrustes ${data.folds}-fold CV RMSE=${data.globalCvRmse.toFixed(6)} (Q-11 pass=${data.passesQ11Gate})` };
    }
    throw new CliError(`Invalid mode "${mode}" for track-b-procrustes`, 'INVALID_ARGUMENT');
  }

  throw new CliError(`Unknown v3.1.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

async function runV320Command(command: string, f: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  const n = (k: string, d = 0): number => numFlag(f[k], d, k, CliError);
  const j = (k: string): unknown => jsonFlag(f[k], k, CliError);
  const mode = f.mode !== undefined ? String(f.mode) : undefined;

  if (command === 'centromere-hor-dynamics') {
    const m = await import('../centromereHorDynamics.js');
    const md = mode ?? 'mutability';
    if (md === 'mutability') { const d = m.evaluateCompartmentMutability(); return { data: d, text: `DNM mutability: total=${d.totalExpectedDnmsPerGen.toFixed(2)} DNMs/gen` }; }
    if (md === 'parental') { const d = m.evaluateParentalAgeDnmSplit({ paternalAge: n('paternal-age', 32), maternalAge: n('maternal-age', 29) }); return { data: d, text: `Parental DNM: total=${d.expectedTotal.toFixed(2)}, paternal=${(d.paternalShare * 100).toFixed(1)}%` }; }
    if (md === 'diffusion') { const d = m.evaluateHorArrayDiffusion({ initialMonomers: n('initial-monomers', 2000), minBarrierMonomers: n('min-barrier', 200), uxoRatePerGen: n('uxo-rate', 0.02), stepMonomers: n('step-monomers', 12), generations: n('generations', 5000) }); return { data: d, text: `HOR diffusion: mean=${d.reflectedMeanMonomers.toFixed(1)}, SD=${d.reflectedSdKb.toFixed(2)} kb` }; }
    if (md === 'ci') { const d = m.exactPoissonCi95(n('lambda', 4.4)); return { data: d, text: `Poisson 95% CI (${d.method}): [${d.lower.toFixed(4)}, ${d.upper.toFixed(4)}]` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'xpar-dosage-evolution') {
    const m = await import('../xparDosageEvolution.js');
    const md = mode ?? 'epar';
    if (md === 'sex-ratio') { const d = m.computeSexRatioNeXToNeA({ femaleNe: n('female-ne', 1000), maleNe: n('male-ne', 1000) }); return { data: d, text: `Ne,X/Ne,A=${d.ratioNeXToNeA.toFixed(4)}` }; }
    if (md === 'xci') { const d = m.evaluateXciDosageVariance({ escapeFraction: n('escape', 0), ohnoUpregulation: n('ohno-u', 1), ...(f['observed-xi'] !== undefined ? { observedXi: n('observed-xi') } : {}) }); return { data: d, text: `XCI XI_combined=${d.xiCombined.toFixed(5)}` }; }
    if (md === 'epar') { const d = m.evaluateEparCrossoverShift({ canonicalPar1Mb: n('par1-mb', 2.7), extensionKb: n('extension-kb', 115), yHaplogroup: String(f['y-haplogroup'] ?? 'I2a') }); return { data: d, text: `ePAR (${d.yHaplogroup}): ${d.extendedDensityCmPerMb.toFixed(2)} cM/Mb` }; }
    if (md === 'presets') { const d = { constants: m.XPAR_DOSAGE_CONSTANTS, presets: m.XPAR_NEUTRAL_PRESETS, origins: m.EPAR_Y_HAPLOGROUP_ORIGINS }; return { data: d, text: `ePAR/XCI presets: ${d.presets.length}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'mitonuclear-disequilibrium') {
    const m = await import('../mitonuclearDisequilibrium.js');
    const md = mode ?? 'discordance';
    if (md === 'tau') { const d = m.evaluateMitonuclearTau({ table: j('table-json') as Parameters<typeof m.evaluateMitonuclearTau>[0]['table'], permutations: n('permutations', 500), seed: n('seed', 20261222) }); return { data: d, text: `Mitonuclear tau=${d.tauNuclearGivenMt.toFixed(5)}, p=${d.permutationPValue.toFixed(4)}` }; }
    if (md === 'discordance') { const d = m.evaluateAdmixedSexBiasedDiscordance({ femaleAdmixtureFraction: n('female-a', 0.7), maleAdmixtureFraction: n('male-a', 0.3), sourceAMtFreq: n('mt-a', 0.85), sourceBMtFreq: n('mt-b', 0.15), sourceANuclearFreq: n('nuc-a', 0.75), sourceBNuclearFreq: n('nuc-b', 0.25), generationsSinceAdmixture: n('generations', 1) }); return { data: d, text: `Discordance=${d.discordanceMtMinusAuto.toFixed(4)} (${d.sexBiasDirection})` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'roh-endogamy-lab') {
    const m = await import('../rohEndogamyLab.js');
    const md = mode ?? 'spectrum';
    if (md === 'spectrum') { const d = m.computeExpectedRohSpectrum({ effectiveSizeNe: n('ne', 500), ...(f['loop-m'] !== undefined ? { loopMeiosesM: n('loop-m') } : {}), ...(f['shared-ancestors'] !== undefined ? { sharedAncestors: n('shared-ancestors') } : {}) }); return { data: d, text: `ROH spectrum (Ne=${d.effectiveSizeNe}, F=${d.wrightInbreedingF.toFixed(4)})` }; }
    if (md === 'deconvolve') { const d = m.deconvolveRohSpectrum({ binCounts: j('counts-json') as Parameters<typeof m.deconvolveRohSpectrum>[0]['binCounts'], context: String(f.context ?? 'ancient_benchmark') as Parameters<typeof m.deconvolveRohSpectrum>[0]['context'], ...(f['shared-ancestors'] !== undefined ? { sharedAncestors: n('shared-ancestors') } : {}) }); return { data: d, text: `ROH deconvolution (${d.context}): Ne=${Math.round(d.panmicticModel.effectiveSizeNe)}` }; }
    if (md === 'ideogram') { const d = m.summarizeRohIdeogram({ segments: j('segments-json') as Parameters<typeof m.summarizeRohIdeogram>[0]['segments'], ...(f.snps !== undefined ? { autosomalSnpsEvaluated: n('snps') } : {}) }); return { data: d, text: `ROH ideogram: F_ROH=${d.fRoh.toFixed(4)}, ${d.totalRohCm.toFixed(1)} cM` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'pca-missingness-lab') {
    const m = await import('../pcaMissingnessLab.js');
    const md = mode ?? 'benchmarks';
    if (md === 'benchmarks') { const d = { constants: m.PCA_MISSINGNESS_CONSTANTS, benchmarks: m.AADR_TABLE1_PCA_BENCHMARKS, guard: m.PCA_MISSINGNESS_GUARD }; return { data: d, text: `SmartPCA benchmarks: ${d.benchmarks.length} AADR samples` }; }
    if (md === 'expected') { const d = m.computeExpectedPcaMissingness({ effectiveIndependentLoci: n('d-eff', 60), missingRate: n('missing-rate', 0.5), lambdaQ: (f['lambda-json'] !== undefined ? j('lambda-json') : [10, 5, 3.3333, 2.5]) as number[], fOut: n('f-out', 1.86) }); return { data: d, text: `Expected Sigma_P diag=${d.expectedDiagVariance.toFixed(4)}` }; }
    if (md === 'exact') { const d = m.computeExactPcaMissingness(j('input-json') as Parameters<typeof m.computeExactPcaMissingness>[0]); return { data: d, text: `Exact Sigma_P (M=${d.observedLociM}, cond=${d.gramConditionNumber.toFixed(2)})` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'qpadm-fdr-ssl-auditor') {
    const m = await import('../qpadmFdrSslAuditor.js');
    const md = mode ?? 'fdr';
    if (md === 'fdr') {
      const hasModelParams = f.odds !== undefined || f['proxies-m'] !== undefined || f['sources-k'] !== undefined || f['true-models'] !== undefined;
      const d = m.evaluateQpAdmRotatingFdr({
        ...(f.odds !== undefined ? { preStudyOdds: n('odds') } : !hasModelParams ? { preStudyOdds: m.QPADM_FDR_SSL_CONSTANTS.empiricalPreStudyOddsBenchmark } : {}),
        ...(f['proxies-m'] !== undefined ? { candidateProxiesM: n('proxies-m') } : {}),
        ...(f['sources-k'] !== undefined ? { sourceCountK: n('sources-k') } : {}),
        ...(f['true-models'] !== undefined ? { trueModelCount: n('true-models') } : {}),
        fpr: n('fpr', 0.026),
        ...(f.fnr !== undefined ? { fnr: n('fnr') } : { power: n('power', 0.12) }),
      });
      return { data: d, text: `qpAdm FDR=${d.fdrPct.toFixed(2)}%` };
    }
    if (md === 'box2') { const d = m.evaluateBox2SpatialOptimality(j('input-json') as Parameters<typeof m.evaluateBox2SpatialOptimality>[0]); return { data: d, text: `Box 2: ${d.optimalityClass} (maxST=${d.maxStDistance.toFixed(3)})` }; }
    if (md === 'propagate') { const d = m.propagateQpAdmResidualCovariance(j('input-json') as Parameters<typeof m.propagateQpAdmResidualCovariance>[0]); return { data: d, text: `qpAdm Q=${d.chiSquareQ.toFixed(4)}, df=${d.degreesOfFreedom}, p=${d.pValue.toFixed(4)}` }; }
    if (md === 'ssl') { const d = m.simulateHexagonalSslCoancestry({ rings: n('rings', 1) as 1 | 2, migrationRate: n('migration-rate', 0.1), effectiveSizeNe: n('ne', 200), generations: n('generations', 50) }); return { data: d, text: `2D Hex SSL (${d.demeCount} demes): minEig=${d.minEigenvalueC.toFixed(6)}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  throw new CliError(`Unknown v3.2.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

async function runV330Command(command: string, f: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  const n = (k: string, d = 0): number => numFlag(f[k], d, k, CliError);
  const j = (k: string): unknown => jsonFlag(f[k], k, CliError);
  const mode = f.mode !== undefined ? String(f.mode) : undefined;

  if (command === 'structured-coalescent-iicr') {
    const m = await import('../structuredCoalescentIicr.js');
    const md = mode ?? 'ctmc';
    const demo = () => ({ nePostAdmixture: n('ne-post', 15000), nePopA: n('ne-a', 15000), nePopB: n('ne-b', 10000), neAncestral: n('ne-anc', 15000), admixtureTimeT1: n('t1', 10345), divergenceTimeT2: n('t2', 51724), admixtureFractionGamma: n('gamma', 0.2), migrationRateAtoB: n('m-ab', 0), migrationRateBtoA: n('m-ba', 0), generationTimeYears: n('gen-years', 29) });
    if (md === 'ctmc') { const d = m.evaluateCobraaCtmc((f['input-json'] !== undefined ? j('input-json') : demo()) as Parameters<typeof m.evaluateCobraaCtmc>[0]); return { data: d, text: `cobraa CTMC: peak IICR=${Math.round(d.peakIicrNe)}, E[TMRCA]=${Math.round(d.expectedTmrcaGenerations)} gen` }; }
    if (md === 'iicr') { const d = m.evaluateCobraaIicrAt((f['input-json'] !== undefined ? j('input-json') : demo()) as Parameters<typeof m.evaluateCobraaIicrAt>[0], n('time', 25000)); return { data: d, text: `IICR(t=${d.timeGenerations} gen)=${d.iicrNe.toFixed(1)} (epoch ${d.epoch})` }; }
    if (md === 'lrt') { const d = m.evaluateSmcPrimeStructuredLrt(j('input-json') as Parameters<typeof m.evaluateSmcPrimeStructuredLrt>[0]); return { data: d, text: `SMC-prime LRT=${d.lrtStatistic.toFixed(4)}, df=${d.degreesOfFreedom}, p=${d.pValue.toFixed(4)}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'adna-capture-bias') {
    const m = await import('../adnaCaptureBias.js');
    const md = mode ?? 'skew';
    if (md === 'skew') { const d = m.decomposeCaptureF4Skew((f['input-json'] !== undefined ? j('input-json') : { pA: n('pa', 0.5), pB: n('pb', 0.5), pC: n('pc', 0.5), pD: n('pd', 0.5), deltaA: n('delta-a', 0.05), deltaB: n('delta-b', 0), deltaC: n('delta-c', 0.05), deltaD: n('delta-d', 0), ...(f.se !== undefined ? { standardError: n('se') } : {}) }) as Parameters<typeof m.decomposeCaptureF4Skew>[0]); return { data: d, text: `Capture Delta f4=${d.deltaF4.toFixed(6)} (lin=${d.linearTerm.toFixed(6)}, quad=${d.quadraticTerm.toFixed(6)})` }; }
    if (md === 'vif') { const d = m.computeCrossPanelPoolingVif(j('input-json') as Parameters<typeof m.computeCrossPanelPoolingVif>[0]); return { data: d, text: `Cross-panel VIF=${d.combinedVif.toFixed(4)} (${d.poolingAdvisory})` }; }
    if (md === 'hopping') { const d = m.evaluateIndexHoppingAdvisory((f['input-json'] !== undefined ? j('input-json') : { indexingScheme: String(f.scheme ?? 'unique_dual_udi'), perReadHopRate: n('hop-rate', 0.01), targetEndogenousFraction: n('target-endog', 0.01), laneMeanEndogenousFraction: n('lane-endog', 0.2), multiplexedLibrariesM: n('libraries', 24) }) as Parameters<typeof m.evaluateIndexHoppingAdvisory>[0]); return { data: d, text: `Index-hopping (${d.indexingScheme}): contam=${(d.effectiveEndogenousContamination * 100).toFixed(4)}% (${d.riskLevel})` }; }
    if (md === 'yield') { const d = m.evaluateLanderWatermanYield((f['input-json'] !== undefined ? j('input-json') : { libraryComplexityMolecules: n('complexity', 1_000_000), sequencedTargetReads: n('reads', 500_000), marginalYieldThreshold: n('threshold', 0.1), ...(f['target-loci'] !== undefined ? { targetLociCount: n('target-loci') } : {}) }) as Parameters<typeof m.evaluateLanderWatermanYield>[0]); return { data: d, text: `Lander-Waterman: unique=${Math.round(d.expectedUniqueMolecules)}, dU/dR=${d.marginalYieldDerivative.toFixed(4)}` }; }
    if (md === 'panels') { const d = { constants: m.ADNA_CAPTURE_BIAS_CONSTANTS, panels: m.CAPTURE_PANEL_DESCRIPTORS, guard: m.ADNA_CAPTURE_BIAS_GUARD }; return { data: d, text: `Capture panels: ${d.panels.length}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'adna-pmd-authentication') {
    const m = await import('../adnaPmdAuthentication.js');
    const md = mode ?? 'authenticate';
    const thr = f.threshold !== undefined ? { pmdsThreshold: n('threshold') } : {};
    const demo = () => ({ fivePrimeCt: [{ pos: 1, mismatches: 310, total: 1000 }, { pos: 2, mismatches: 205, total: 1000 }, { pos: 3, mismatches: 138, total: 1000 }, { pos: 10, mismatches: 23, total: 1000 }, { pos: 20, mismatches: 16, total: 1000 }], threePrimeGa: [{ pos: 1, mismatches: 305, total: 1000 }, { pos: 2, mismatches: 202, total: 1000 }, { pos: 10, mismatches: 19, total: 1000 }], fragmentLength: n('frag-len', 60), seqError: n('seq-err', 0.001) });
    if (md === 'briggs') { const d = m.fitBriggsDeaminationModel((f['input-json'] !== undefined ? j('input-json') : demo()) as Parameters<typeof m.fitBriggsDeaminationModel>[0]); return { data: d, text: `Briggs MLE: deltaS=${d.parameters.deltaS.toFixed(4)}, diag=${d.libraryDiagnostic}` }; }
    if (md === 'pmds') {
      const p = j('input-json') as Record<string, unknown> | null;
      if (!p || typeof p !== 'object' || Array.isArray(p) || !p.options || typeof p.options !== 'object' || Array.isArray(p.options)) {
        throw new CliError('pmds --input-json must be an object with reads and options', 'INVALID_ARGUMENT');
      }
      const d = m.scoreReadsPmdsBatch(
        p.reads as Parameters<typeof m.scoreReadsPmdsBatch>[0],
        { ...(p.options as Record<string, unknown>), ...thr } as Parameters<typeof m.scoreReadsPmdsBatch>[1],
      );
      return { data: d, text: `PMDS: ${d.passingReadCount}/${d.readCount} >= ${d.pmdsThreshold}` };
    }
    if (md === 'contamination') {
      if (f.sex !== undefined && f.sex !== 'male' && f.sex !== 'female' && f.sex !== 'unknown') {
        throw new CliError(`Invalid sex "${String(f.sex)}"`, 'INVALID_ARGUMENT');
      }
      const d = m.estimateDiscordanceContamination(
        (f['input-json'] !== undefined ? j('input-json') : { discordantReads: n('discordant', 5), totalReads: n('total', 1000), seqError: n('seq-err', 0.001), expectedDiscordantFreq: n('q-alt', 1.0) }) as Parameters<typeof m.estimateDiscordanceContamination>[0],
        f.sex !== 'female',
      );
      return { data: d, text: `Contam MLE=${(d.mle * 100).toFixed(3)}% (${d.status})` };
    }
    if (md === 'authenticate') {
      const raw = f['input-json'] !== undefined ? j('input-json') : { libraryTreatment: f.treatment ?? 'non_udg', sex: f.sex ?? 'male', briggsInput: demo(), xChrContamination: { discordantReads: n('discordant', 4), totalReads: n('total', 1000) } };
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new CliError('authenticate --input-json must be an object', 'INVALID_ARGUMENT');
      }
      const d = m.authenticateAncientSample({ ...(raw as Record<string, unknown>), ...thr } as unknown as Parameters<typeof m.authenticateAncientSample>[0]);
      return { data: d, text: `aDNA Auth: ${d.verdict} (${d.reasons[0]})` };
    }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  throw new CliError(`Unknown v3.3.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

export async function dispatchV310Cli(command: string, flags: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  try {
    return await runV310Command(command, flags, CliError);
  } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}

export async function dispatchV320Cli(command: string, flags: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  try {
    return await runV320Command(command, flags, CliError);
  } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError || err instanceof TypeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}

export async function dispatchV330Cli(command: string, flags: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  try {
    return await runV330Command(command, flags, CliError);
  } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError || err instanceof TypeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}

export async function dispatchFrontierCli(command: string, flags: CliFlags, CliError: CliErrorCtor): Promise<CliDispatchResult> {
  if (V310_COMMAND_NAMES.includes(command)) return dispatchV310Cli(command, flags, CliError);
  if (V320_COMMAND_NAMES.includes(command)) return dispatchV320Cli(command, flags, CliError);
  if (V330_COMMAND_NAMES.includes(command)) return dispatchV330Cli(command, flags, CliError);
  if (V5_CLI_COMMAND_NAMES.includes(command)) return dispatchV5Cli(command, flags, CliError);
  throw new CliError(`Unknown frontier command "${command}"`, 'UNKNOWN_COMMAND');
}
