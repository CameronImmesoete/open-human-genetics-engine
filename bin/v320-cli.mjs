/** Modular v3.2.0 CLI sub-router for the 6 strictly lazy G25-free Studio 22/23 modules. */

export const V320_COMMAND_NAMES = Object.freeze([
  'centromere-hor-dynamics', 'xpar-dosage-evolution', 'mitonuclear-disequilibrium',
  'roh-endogamy-lab', 'pca-missingness-lab', 'qpadm-fdr-ssl-auditor',
]);

export const V320_COMMAND_FLAGS = Object.freeze({
  'centromere-hor-dynamics': new Set(['mode', 'paternal-age', 'maternal-age', 'initial-monomers', 'min-barrier', 'uxo-rate', 'step-monomers', 'generations', 'lambda']),
  'xpar-dosage-evolution': new Set(['mode', 'female-ne', 'male-ne', 'escape', 'ohno-u', 'observed-xi', 'par1-mb', 'extension-kb', 'y-haplogroup']),
  'mitonuclear-disequilibrium': new Set(['mode', 'table-json', 'permutations', 'seed', 'female-a', 'male-a', 'mt-a', 'mt-b', 'nuc-a', 'nuc-b', 'generations']),
  'roh-endogamy-lab': new Set(['mode', 'ne', 'loop-m', 'shared-ancestors', 'counts-json', 'context', 'segments-json', 'snps']),
  'pca-missingness-lab': new Set(['mode', 'd-eff', 'missing-rate', 'lambda-json', 'f-out', 'input-json']),
  'qpadm-fdr-ssl-auditor': new Set(['mode', 'odds', 'proxies-m', 'sources-k', 'true-models', 'fpr', 'fnr', 'power', 'rings', 'migration-rate', 'ne', 'generations', 'input-json']),
});

export const V320_HELP_LINES = Object.freeze([
  '  centromere-hor-dynamics           Lazy T2T/HPRC2 centromeric HOR diffusion, Garwood CI, & Yq12 mutability (--mode mutability|parental|diffusion|ci ...)',
  '  xpar-dosage-evolution             Lazy 115 kb ePAR (>=18 origins / 9 Y-haplogroups) & unified XCI XI(e) dosage model (--mode sex-ratio|xci|epar|presets ...)',
  '  mitonuclear-disequilibrium        Lazy ploidy-aware mitonuclear Goodman-Kruskal tau permutation & admixed discordance (--mode tau|discordance ...)',
  '  roh-endogamy-lab                  Lazy single-genome ROH length-class deconvolution, F_ROH/Ne, & 22-autosome ideogram (--mode spectrum|deconvolve|ideogram ...)',
  '  pca-missingness-lab               Lazy Zabel 2025 Eq. 15/24 SmartPCA missing-data Sigma_P & 68/95/99% ellipses (--mode benchmarks|expected|exact ...)',
  '  qpadm-fdr-ssl-auditor             Lazy Flegontova 2025 Eq. 1 qpAdm FDR, Box 2 geometry, Sigma_block, & 2D hex SSL (--mode fdr|box2|propagate|ssl ...)',
]);

const MAX_JSON_FLAG_BYTES = 262_144;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const assertSafeJson = (val, flag, CliError, depth = 0) => {
  if (depth > 24) throw new CliError(`Flag "--${flag}" exceeds JSON nesting depth limit.`, 'INVALID_ARGUMENT');
  if (val === null || typeof val !== 'object') return;
  if (Array.isArray(val)) { for (let i = 0; i < val.length; i++) assertSafeJson(val[i], flag, CliError, depth + 1); return; }
  for (const k of Object.getOwnPropertyNames(val)) {
    if (FORBIDDEN_JSON_KEYS.has(k)) throw new CliError(`Forbidden key "${k}" in --${flag}.`, 'INVALID_ARGUMENT');
    assertSafeJson(val[k], flag, CliError, depth + 1);
  }
};
export const numFlag = (v, def, flag, CliError) => {
  if (v === undefined) return def;
  if (typeof v === 'boolean' || (typeof v === 'string' && v.trim().length === 0)) throw new CliError(`Flag "--${flag}" requires a numeric value.`, 'INVALID_ARGUMENT');
  const n = Number(v);
  if (!Number.isFinite(n)) throw new CliError(`Flag "--${flag}" must be a finite number.`, 'INVALID_ARGUMENT');
  return n;
};
export const jsonFlag = (raw, flag, CliError) => {
  if (typeof raw !== 'string' || raw.trim().length === 0) throw new CliError(`Missing or empty --${flag}.`, 'INVALID_ARGUMENT');
  if (Buffer.byteLength(raw, 'utf8') > MAX_JSON_FLAG_BYTES) throw new CliError(`Flag "--${flag}" exceeds ${MAX_JSON_FLAG_BYTES} B cap.`, 'INVALID_ARGUMENT');
  let parsed;
  try { parsed = JSON.parse(raw); } catch (err) { throw new CliError(`Invalid JSON for --${flag}: ${err instanceof Error ? err.message : String(err)}`, 'INVALID_ARGUMENT'); }
  assertSafeJson(parsed, flag, CliError);
  return parsed;
};

async function runV320Command(command, f, CliError) {
  const n = (k, d) => numFlag(f[k], d, k, CliError);
  const j = k => jsonFlag(f[k], k, CliError);
  const mode = f.mode;
  if (command === 'centromere-hor-dynamics') {
    const m = await import('../dist/centromereHorDynamics.js');
    const md = mode ?? 'mutability';
    if (md === 'mutability') { const d = m.evaluateCompartmentMutability(); return { data: d, text: `DNM mutability: total=${d.totalExpectedDnmsPerGen.toFixed(2)} DNMs/gen` }; }
    if (md === 'parental') { const d = m.evaluateParentalAgeDnmSplit({ paternalAge: n('paternal-age', 32), maternalAge: n('maternal-age', 29) }); return { data: d, text: `Parental DNM: total=${d.expectedTotal.toFixed(2)}, paternal=${(d.paternalShare * 100).toFixed(1)}%` }; }
    if (md === 'diffusion') { const d = m.evaluateHorArrayDiffusion({ initialMonomers: n('initial-monomers', 2000), minBarrierMonomers: n('min-barrier', 200), uxoRatePerGen: n('uxo-rate', 0.02), stepMonomers: n('step-monomers', 12), generations: n('generations', 5000) }); return { data: d, text: `HOR diffusion: mean=${d.reflectedMeanMonomers.toFixed(1)}, SD=${d.reflectedSdKb.toFixed(2)} kb` }; }
    if (md === 'ci') { const d = m.exactPoissonCi95(n('lambda', 4.4)); return { data: d, text: `Poisson 95% CI (${d.method}): [${d.lower.toFixed(4)}, ${d.upper.toFixed(4)}]` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'xpar-dosage-evolution') {
    const m = await import('../dist/xparDosageEvolution.js');
    const md = mode ?? 'epar';
    if (md === 'sex-ratio') { const d = m.computeSexRatioNeXToNeA({ femaleNe: n('female-ne', 1000), maleNe: n('male-ne', 1000) }); return { data: d, text: `Ne,X/Ne,A=${d.ratioNeXToNeA.toFixed(4)}` }; }
    if (md === 'xci') { const d = m.evaluateXciDosageVariance({ escapeFraction: n('escape', 0), ohnoUpregulation: n('ohno-u', 1), ...(f['observed-xi'] !== undefined ? { observedXi: n('observed-xi') } : {}) }); return { data: d, text: `XCI XI_combined=${d.xiCombined.toFixed(5)}` }; }
    if (md === 'epar') { const d = m.evaluateEparCrossoverShift({ canonicalPar1Mb: n('par1-mb', 2.7), extensionKb: n('extension-kb', 115), yHaplogroup: f['y-haplogroup'] ?? 'I2a' }); return { data: d, text: `ePAR (${d.yHaplogroup}): ${d.extendedDensityCmPerMb.toFixed(2)} cM/Mb` }; }
    if (md === 'presets') { const d = { constants: m.XPAR_DOSAGE_CONSTANTS, presets: m.XPAR_NEUTRAL_PRESETS, origins: m.EPAR_Y_HAPLOGROUP_ORIGINS }; return { data: d, text: `ePAR/XCI presets: ${d.presets.length}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'mitonuclear-disequilibrium') {
    const m = await import('../dist/mitonuclearDisequilibrium.js');
    const md = mode ?? 'discordance';
    if (md === 'tau') { const d = m.evaluateMitonuclearTau({ table: j('table-json'), permutations: n('permutations', 500), seed: n('seed', 20261222) }); return { data: d, text: `Mitonuclear tau=${d.tauNuclearGivenMt.toFixed(5)}, p=${d.permutationPValue.toFixed(4)}` }; }
    if (md === 'discordance') { const d = m.evaluateAdmixedSexBiasedDiscordance({ femaleAdmixtureFraction: n('female-a', 0.7), maleAdmixtureFraction: n('male-a', 0.3), sourceAMtFreq: n('mt-a', 0.85), sourceBMtFreq: n('mt-b', 0.15), sourceANuclearFreq: n('nuc-a', 0.75), sourceBNuclearFreq: n('nuc-b', 0.25), generationsSinceAdmixture: n('generations', 1) }); return { data: d, text: `Discordance=${d.discordanceMtMinusAuto.toFixed(4)} (${d.sexBiasDirection})` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'roh-endogamy-lab') {
    const m = await import('../dist/rohEndogamyLab.js');
    const md = mode ?? 'spectrum';
    if (md === 'spectrum') { const d = m.computeExpectedRohSpectrum({ effectiveSizeNe: n('ne', 500), ...(f['loop-m'] !== undefined ? { loopMeiosesM: n('loop-m') } : {}), ...(f['shared-ancestors'] !== undefined ? { sharedAncestors: n('shared-ancestors') } : {}) }); return { data: d, text: `ROH spectrum (Ne=${d.effectiveSizeNe}, F=${d.wrightInbreedingF.toFixed(4)})` }; }
    if (md === 'deconvolve') { const d = m.deconvolveRohSpectrum({ binCounts: j('counts-json'), context: f.context ?? 'ancient_benchmark', ...(f['shared-ancestors'] !== undefined ? { sharedAncestors: n('shared-ancestors') } : {}) }); return { data: d, text: `ROH deconvolution (${d.context}): Ne=${Math.round(d.panmicticModel.effectiveSizeNe)}` }; }
    if (md === 'ideogram') { const d = m.summarizeRohIdeogram({ segments: j('segments-json'), ...(f.snps !== undefined ? { autosomalSnpsEvaluated: n('snps') } : {}) }); return { data: d, text: `ROH ideogram: F_ROH=${d.fRoh.toFixed(4)}, ${d.totalRohCm.toFixed(1)} cM` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'pca-missingness-lab') {
    const m = await import('../dist/pcaMissingnessLab.js');
    const md = mode ?? 'benchmarks';
    if (md === 'benchmarks') { const d = { constants: m.PCA_MISSINGNESS_CONSTANTS, benchmarks: m.AADR_TABLE1_PCA_BENCHMARKS, guard: m.PCA_MISSINGNESS_GUARD }; return { data: d, text: `SmartPCA benchmarks: ${d.benchmarks.length} AADR samples` }; }
    if (md === 'expected') { const d = m.computeExpectedPcaMissingness({ effectiveIndependentLoci: n('d-eff', 60), missingRate: n('missing-rate', 0.5), lambdaQ: f['lambda-json'] !== undefined ? j('lambda-json') : [10, 5, 3.3333, 2.5], fOut: n('f-out', 1.86) }); return { data: d, text: `Expected Sigma_P diag=${d.expectedDiagVariance.toFixed(4)}` }; }
    if (md === 'exact') { const d = m.computeExactPcaMissingness(j('input-json')); return { data: d, text: `Exact Sigma_P (M=${d.observedLociM}, cond=${d.gramConditionNumber.toFixed(2)})` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'qpadm-fdr-ssl-auditor') {
    const m = await import('../dist/qpadmFdrSslAuditor.js');
    const md = mode ?? 'fdr';
    if (md === 'fdr') {
      const hasModelParams = f.odds !== undefined || f['proxies-m'] !== undefined || f['sources-k'] !== undefined || f['true-models'] !== undefined;
      const d = m.evaluateQpAdmRotatingFdr({ ...(f.odds !== undefined ? { preStudyOdds: n('odds') } : !hasModelParams ? { preStudyOdds: m.QPADM_FDR_SSL_CONSTANTS.empiricalPreStudyOddsBenchmark } : {}), ...(f['proxies-m'] !== undefined ? { candidateProxiesM: n('proxies-m') } : {}), ...(f['sources-k'] !== undefined ? { sourceCountK: n('sources-k') } : {}), ...(f['true-models'] !== undefined ? { trueModelCount: n('true-models') } : {}), fpr: n('fpr', 0.026), ...(f.fnr !== undefined ? { fnr: n('fnr') } : { power: n('power', 0.12) }) });
      return { data: d, text: `qpAdm FDR=${d.fdrPct.toFixed(2)}%` };
    }
    if (md === 'box2') { const d = m.evaluateBox2SpatialOptimality(j('input-json')); return { data: d, text: `Box 2: ${d.optimalityClass} (maxST=${d.maxStDistance.toFixed(3)})` }; }
    if (md === 'propagate') { const d = m.propagateQpAdmResidualCovariance(j('input-json')); return { data: d, text: `qpAdm Q=${d.chiSquareQ.toFixed(4)}, df=${d.degreesOfFreedom}, p=${d.pValue.toFixed(4)}` }; }
    if (md === 'ssl') { const d = m.simulateHexagonalSslCoancestry({ rings: n('rings', 1), migrationRate: n('migration-rate', 0.1), effectiveSizeNe: n('ne', 200), generations: n('generations', 50) }); return { data: d, text: `2D Hex SSL (${d.demeCount} demes): minEig=${d.minEigenvalueC.toFixed(6)}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  throw new CliError(`Unknown v3.2.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

export async function dispatchV320Cli(command, flags, CliError) {
  try { return await runV320Command(command, flags, CliError); }
  catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError || err instanceof TypeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}
