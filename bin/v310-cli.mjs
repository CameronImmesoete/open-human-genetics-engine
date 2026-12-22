/**
 * Modular v3.1.0 CLI sub-router for the 5 strictly lazy G25-free modules:
 * herv-k-phylogeny, imputation-bias-lab, multi-ancestry-finemap,
 * radiocarbon-reservoir-bayes, and track-b-procrustes.
 */

export const V310_COMMAND_NAMES = Object.freeze([
  'herv-k-phylogeny',
  'imputation-bias-lab',
  'multi-ancestry-finemap',
  'radiocarbon-reservoir-bayes',
  'track-b-procrustes',
]);

export const V310_COMMAND_FLAGS = Object.freeze({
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

export const V310_HELP_LINES = Object.freeze([
  '  herv-k-phylogeny                  Lazy 99-provirus HERV-K (HML-2) LTR clock, solo-LTR excision, & 3-state HWE (--mode catalogue|age|excision|hwe ...)',
  '  imputation-bias-lab               Lazy low-coverage aDNA GLIMPSE2/QUILT2 imputation bias, coverage cliff, & -alpha_pull*f3 lab (--mode evaluate|compare|curve ...)',
  '  multi-ancestry-finemap            Lazy MultiSuSiE nonsingular Woodbury multi-ancestry fine-mapping & CS95 solver (--mode presets|preset|run ...)',
  '  radiocarbon-reservoir-bayes       Lazy Bayesian IntCal20/Marine20/SHCal20 Delta R + sigma_fm radiocarbon calibrator & chains (--mode calibrate|trophic|chain ...)',
  '  track-b-procrustes                Lazy Open-Basis Track B orthogonal Procrustes alignment & 10-fold CV RMSE < 0.0040 gate (--mode info|cv ...)',
]);

const MAX_JSON_FLAG_BYTES = 262_144;

function parseNum(v, def, flagName, CliError) {
  if (v === undefined) return def;
  if (typeof v === 'boolean' || (typeof v === 'string' && v.trim().length === 0)) {
    throw new CliError(`Flag "--${flagName}" requires a numeric value.`, 'INVALID_ARGUMENT');
  }
  const parsed = Number(v);
  if (!Number.isFinite(parsed)) {
    throw new CliError(`Flag "--${flagName}" must be a finite number.`, 'INVALID_ARGUMENT');
  }
  return parsed;
}

function parseJsonFlag(raw, flagName, CliError) {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new CliError(`Missing or empty --${flagName}.`, 'INVALID_ARGUMENT');
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_JSON_FLAG_BYTES) {
    throw new CliError(`Flag "--${flagName}" exceeds ${MAX_JSON_FLAG_BYTES} byte cap.`, 'INVALID_ARGUMENT');
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError(
      `Invalid JSON for --${flagName}: ${err instanceof Error ? err.message : String(err)}`,
      'INVALID_ARGUMENT',
    );
  }
}

async function runV310Command(command, flags, CliError) {
  if (command === 'herv-k-phylogeny') {
    const mod = await import('../dist/hervKPhylogeny.js');
    const mode = flags.mode ?? 'catalogue';
    if (mode === 'catalogue') {
      const data = { summary: mod.HERV_K_CATALOGUE_SUMMARY, loci: mod.HERV_K_KEY_LOCI, guard: mod.HERV_K_PHYLOGENY_GUARD };
      return { data, text: `HERV-K (HML-2) catalogue: ${data.summary.totalProviruses} proviruses (${data.loci.length} key loci)` };
    }
    if (mode === 'age') {
      const data = mod.estimateLtrInsertionAge({
        ltrLengthBp: parseNum(flags['ltr-length'], 968, 'ltr-length', CliError),
        transitions: parseNum(flags.transitions, 0, 'transitions', CliError),
        transversions: parseNum(flags.transversions, 0, 'transversions', CliError),
        model: flags.model ?? 'k2p',
        muPerSitePerYear: parseNum(flags.mu, 1.3e-9, 'mu', CliError),
      });
      return { data, text: `LTR insertion age (${data.model}): ${Math.round(data.ageYears)} yr (${data.ageMyr.toFixed(3)} Myr)` };
    }
    if (mode === 'excision') {
      const data = mod.simulateSoloLtrExcisionTrajectory({
        initialEmpty: parseNum(flags.empty, 0.2, 'empty', CliError),
        initialProvirus: parseNum(flags.provirus, 0.8, 'provirus', CliError),
        initialSoloLtr: parseNum(flags['solo-ltr'], 0, 'solo-ltr', CliError),
        excisionRatePerGen: parseNum(flags['excision-rate'], 0.001, 'excision-rate', CliError),
        generations: parseNum(flags.generations, 100, 'generations', CliError),
      });
      return { data, text: `Final solo-LTR share after ${data.generations} gen: ${data.finalStates.soloLtr.toFixed(4)}` };
    }
    if (mode === 'hwe') {
      const parsed = parseJsonFlag(flags['counts-json'], 'counts-json', CliError);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new CliError('--counts-json must be a JSON object.', 'INVALID_ARGUMENT');
      }
      const data = mod.evaluateThreeStateHwe({
        ploidy: 'autosomal',
        ...parsed,
        ...(flags.ploidy !== undefined ? { ploidy: flags.ploidy } : {}),
      });
      return { data, text: `3-state HWE (${data.ploidy}): chi2=${data.chiSquare.toFixed(4)}, df=${data.degreesOfFreedom}, p=${data.pValue.toFixed(4)}` };
    }
    throw new CliError(`Invalid mode "${mode}" for herv-k-phylogeny`, 'INVALID_ARGUMENT');
  }

  if (command === 'imputation-bias-lab') {
    const mod = await import('../dist/imputationBiasLab.js');
    const mode = flags.mode ?? 'evaluate';
    const base = {
      coverageX: parseNum(flags.coverage, 0.5, 'coverage', CliError),
      maf: parseNum(flags.maf, 0.05, 'maf', CliError),
      macroRegion: flags.region ?? 'europe',
      snpsPer10Mb: parseNum(flags['snps-per-10mb'], 45_000, 'snps-per-10mb', CliError),
      f3ReferenceOutgroupTarget: parseNum(flags.f3, 0.04, 'f3', CliError),
      ...(flags['target-freq'] !== undefined
        ? { targetAlleleFreq: parseNum(flags['target-freq'], undefined, 'target-freq', CliError) }
        : {}),
    };
    if (mode === 'evaluate') {
      const data = mod.evaluateImputationBias({ ...base, method: flags.method ?? 'glimpse2' });
      return { data, text: `Imputation (${data.method}, ${data.coverageX}x): r2=${data.rSquared.toFixed(4)}, rec=${data.recommendation}` };
    }
    if (mode === 'compare') {
      const data = mod.compareGlimpse2VsQuilt2(base);
      return { data, text: `Preferred method: ${data.preferredMethod} (delta r2=${data.rSquaredDeltaQuilt2MinusGlimpse2.toFixed(4)})` };
    }
    if (mode === 'curve') {
      const data = mod.buildCoverageCliffCurve(base.macroRegion, base.maf, flags.method ?? 'glimpse2');
      return { data, text: `Coverage curve (${data.macroRegion}, ${data.method}): first pass=${String(data.firstPassCoverageX)}x` };
    }
    throw new CliError(`Invalid mode "${mode}" for imputation-bias-lab`, 'INVALID_ARGUMENT');
  }

  if (command === 'multi-ancestry-finemap') {
    const mod = await import('../dist/multiAncestryFinemap.js');
    const mode = flags.mode ?? 'presets';
    if (mode === 'presets') {
      const data = { presets: mod.EVOLUTIONARY_FINEMAP_PRESETS.map(p => ({ id: p.id, locus: p.locus, summary: p.summary })) };
      return { data, text: `Evolutionary fine-mapping presets: ${data.presets.map(p => p.id).join(', ')}` };
    }
    if (mode === 'preset') {
      const p = mod.EVOLUTIONARY_FINEMAP_PRESETS.find(x => x.id === (flags.preset ?? 'OCA2_HERC2'));
      if (!p) throw new CliError(`Unknown preset "${flags.preset}"`, 'INVALID_ARGUMENT');
      const data = mod.runMultiAncestryFinemap(p.input);
      return { data, text: `MultiSuSiE ${p.id}: CS95 size=${data.multiAncestryPrimaryCsSize}, shrinkage=${data.csShrinkageRatio.toFixed(3)}` };
    }
    if (mode === 'run') {
      const data = mod.runMultiAncestryFinemap(parseJsonFlag(flags['input-json'], 'input-json', CliError));
      return { data, text: `MultiSuSiE run: ${data.credibleSets.length} CS95 sets, primary size=${data.multiAncestryPrimaryCsSize}` };
    }
    throw new CliError(`Invalid mode "${mode}" for multi-ancestry-finemap`, 'INVALID_ARGUMENT');
  }

  if (command === 'radiocarbon-reservoir-bayes') {
    const mod = await import('../dist/radiocarbonReservoirBayes.js');
    const mode = flags.mode ?? 'calibrate';
    if (mode === 'calibrate') {
      const data = mod.calibrateRadiocarbonDate({
        c14Bp: parseNum(flags['c14-bp'], 1000, 'c14-bp', CliError),
        c14Sigma: parseNum(flags['c14-sigma'], 25, 'c14-sigma', CliError),
        atmosphericCurve: flags.curve ?? 'intcal20',
        ...(flags['marine-fraction'] !== undefined
          ? { marineFraction: parseNum(flags['marine-fraction'], undefined, 'marine-fraction', CliError) }
          : {}),
        ...(flags['marine-sigma'] !== undefined
          ? { marineFractionSigma: parseNum(flags['marine-sigma'], undefined, 'marine-sigma', CliError) }
          : {}),
        deltaR: parseNum(flags['delta-r'], 0, 'delta-r', CliError),
        deltaRSigma: parseNum(flags['delta-r-sigma'], 0, 'delta-r-sigma', CliError),
        ...(flags.d13c !== undefined ? { delta13C: parseNum(flags.d13c, undefined, 'd13c', CliError) } : {}),
        ...(flags.d15n !== undefined ? { delta15N: parseNum(flags.d15n, undefined, 'd15n', CliError) } : {}),
        ...(flags['min-cal-bp'] !== undefined ? { minCalBp: parseNum(flags['min-cal-bp'], undefined, 'min-cal-bp', CliError) } : {}),
        ...(flags['max-cal-bp'] !== undefined ? { maxCalBp: parseNum(flags['max-cal-bp'], undefined, 'max-cal-bp', CliError) } : {}),
      });
      return { data, text: `Calibrated median: ${data.medianCalBp} cal BP (${data.medianYearCe} CE), 95.4% HPD span=${data.hpd95TotalSpanYears} yr` };
    }
    if (mode === 'trophic') {
      const data = mod.estimateDietaryMarineFraction({
        delta13C: parseNum(flags.d13c, -17.0, 'd13c', CliError),
        ...(flags.d15n !== undefined ? { delta15N: parseNum(flags.d15n, undefined, 'd15n', CliError) } : {}),
      });
      return { data, text: `Estimated marine fraction: ${(data.marineFraction * 100).toFixed(1)}% +/- ${(data.marineFractionSigma * 100).toFixed(1)}%` };
    }
    if (mode === 'chain') {
      const data = mod.calibrateOrderedStratigraphicChain(parseJsonFlag(flags['chain-json'], 'chain-json', CliError));
      return { data, text: `Ordered stratigraphic chain (${data.stratumCount} strata): agreement=${data.agreementIndex.toFixed(3)}` };
    }
    throw new CliError(`Invalid mode "${mode}" for radiocarbon-reservoir-bayes`, 'INVALID_ARGUMENT');
  }

  if (command === 'track-b-procrustes') {
    const mod = await import('../dist/trackBProcrustes.js');
    const mode = flags.mode ?? 'info';
    if (mode === 'info') {
      const data = mod.TRACK_B_PROCRUSTES_CONSTANTS;
      return { data, text: `Track B Procrustes: basisCode=${data.basisCode} (${data.basisLabel}), Q-11 CV RMSE < ${data.maxGlobalCvRmse}` };
    }
    if (mode === 'cv') {
      const data = mod.crossValidateTrackBProcrustes(parseJsonFlag(flags['anchors-json'], 'anchors-json', CliError), {
        folds: parseNum(flags.folds, 10, 'folds', CliError),
      });
      return { data, text: `Track B Procrustes ${data.folds}-fold CV RMSE=${data.globalCvRmse.toFixed(6)} (Q-11 pass=${data.passesQ11Gate})` };
    }
    throw new CliError(`Invalid mode "${mode}" for track-b-procrustes`, 'INVALID_ARGUMENT');
  }

  throw new CliError(`Unknown v3.1.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

export async function dispatchV310Cli(command, flags, CliError) {
  try {
    return await runV310Command(command, flags, CliError);
  } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}
