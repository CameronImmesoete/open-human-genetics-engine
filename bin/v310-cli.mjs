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
    'delta-r', 'delta-r-sigma', 'd13c', 'd15n', 'chain-json',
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

const num = (v, def) => (v === undefined ? def : Number(v));

export async function dispatchV310Cli(command, flags, CliError) {
  if (command === 'herv-k-phylogeny') {
    const mod = await import('../dist/hervKPhylogeny.js');
    const mode = flags.mode ?? 'catalogue';
    if (mode === 'catalogue') {
      const data = { summary: mod.HERV_K_CATALOGUE_SUMMARY, loci: mod.HERV_K_KEY_LOCI, guard: mod.HERV_K_PHYLOGENY_GUARD };
      return { data, text: `HERV-K (HML-2) catalogue: ${data.summary.totalProviruses} proviruses (${data.loci.length} key loci)` };
    }
    if (mode === 'age') {
      const data = mod.estimateLtrInsertionAge({
        ltrLengthBp: num(flags['ltr-length'], 968),
        transitions: num(flags.transitions, 0),
        transversions: num(flags.transversions, 0),
        model: flags.model ?? 'k2p',
        muPerSitePerYear: num(flags.mu, 1.3e-9),
      });
      return { data, text: `LTR insertion age (${data.model}): ${Math.round(data.ageYears)} yr (${data.ageMyr.toFixed(3)} Myr)` };
    }
    if (mode === 'excision') {
      const data = mod.simulateSoloLtrExcisionTrajectory({
        initialEmpty: num(flags.empty, 0.2),
        initialProvirus: num(flags.provirus, 0.8),
        initialSoloLtr: num(flags['solo-ltr'], 0),
        excisionRatePerGen: num(flags['excision-rate'], 0.001),
        generations: num(flags.generations, 100),
      });
      return { data, text: `Final solo-LTR share after ${data.generations} gen: ${data.finalStates.soloLtr.toFixed(4)}` };
    }
    if (mode === 'hwe') {
      if (!flags['counts-json']) throw new CliError('Missing --counts-json for herv-k-phylogeny --mode hwe', 'INVALID_ARGUMENT');
      const parsed = JSON.parse(flags['counts-json']);
      const data = mod.evaluateThreeStateHwe({ ploidy: flags.ploidy ?? 'autosomal', ...parsed });
      return { data, text: `3-state HWE (${data.ploidy}): chi2=${data.chiSquare.toFixed(4)}, df=${data.degreesOfFreedom}, p=${data.pValue.toFixed(4)}` };
    }
    throw new CliError(`Invalid mode "${mode}" for herv-k-phylogeny`, 'INVALID_ARGUMENT');
  }

  if (command === 'imputation-bias-lab') {
    const mod = await import('../dist/imputationBiasLab.js');
    const mode = flags.mode ?? 'evaluate';
    const base = {
      coverageX: num(flags.coverage, 0.5),
      maf: num(flags.maf, 0.05),
      macroRegion: flags.region ?? 'europe',
      snpsPer10Mb: num(flags['snps-per-10mb'], 45_000),
      f3ReferenceOutgroupTarget: num(flags.f3, 0.04),
      ...(flags['target-freq'] !== undefined ? { targetAlleleFreq: Number(flags['target-freq']) } : {}),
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
      if (!flags['input-json']) throw new CliError('Missing --input-json for multi-ancestry-finemap --mode run', 'INVALID_ARGUMENT');
      const data = mod.runMultiAncestryFinemap(JSON.parse(flags['input-json']));
      return { data, text: `MultiSuSiE run: ${data.credibleSets.length} CS95 sets, primary size=${data.multiAncestryPrimaryCsSize}` };
    }
    throw new CliError(`Invalid mode "${mode}" for multi-ancestry-finemap`, 'INVALID_ARGUMENT');
  }

  if (command === 'radiocarbon-reservoir-bayes') {
    const mod = await import('../dist/radiocarbonReservoirBayes.js');
    const mode = flags.mode ?? 'calibrate';
    if (mode === 'calibrate') {
      const data = mod.calibrateRadiocarbonDate({
        c14Bp: num(flags['c14-bp'], 1000),
        c14Sigma: num(flags['c14-sigma'], 25),
        atmosphericCurve: flags.curve ?? 'intcal20',
        marineFraction: num(flags['marine-fraction'], 0),
        marineFractionSigma: num(flags['marine-sigma'], 0),
        deltaR: num(flags['delta-r'], 0),
        deltaRSigma: num(flags['delta-r-sigma'], 0),
      });
      return { data, text: `Calibrated median: ${data.medianCalBp} cal BP (${data.medianYearCe} CE), 95.4% HPD span=${data.hpd95TotalSpanYears} yr` };
    }
    if (mode === 'trophic') {
      const data = mod.estimateDietaryMarineFraction({
        delta13C: num(flags.d13c, -17.0),
        ...(flags.d15n !== undefined ? { delta15N: Number(flags.d15n) } : {}),
      });
      return { data, text: `Estimated marine fraction: ${(data.marineFraction * 100).toFixed(1)}% +/- ${(data.marineFractionSigma * 100).toFixed(1)}%` };
    }
    if (mode === 'chain') {
      if (!flags['chain-json']) throw new CliError('Missing --chain-json for radiocarbon-reservoir-bayes --mode chain', 'INVALID_ARGUMENT');
      const data = mod.calibrateOrderedStratigraphicChain(JSON.parse(flags['chain-json']));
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
      if (!flags['anchors-json']) throw new CliError('Missing --anchors-json for track-b-procrustes --mode cv', 'INVALID_ARGUMENT');
      const data = mod.crossValidateTrackBProcrustes(JSON.parse(flags['anchors-json']), {
        folds: num(flags.folds, 10),
      });
      return { data, text: `Track B Procrustes ${data.folds}-fold CV RMSE=${data.globalCvRmse.toFixed(6)} (Q-11 pass=${data.passesQ11Gate})` };
    }
    throw new CliError(`Invalid mode "${mode}" for track-b-procrustes`, 'INVALID_ARGUMENT');
  }

  throw new CliError(`Unknown v3.1.0 command "${command}"`, 'UNKNOWN_COMMAND');
}
