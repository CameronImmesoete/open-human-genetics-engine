/** Modular v3.2.0 MCP tool definitions and executor for the 6 strictly lazy G25-free Studio 22/23 modules. */

const mkSchema = (modes, props) => ({ type: 'object', additionalProperties: false, required: ['mode'], properties: { mode: { type: 'string', enum: modes }, ...props } });
const N = { type: 'number' }; const I = { type: 'integer' }; const A = { type: 'array' }; const S = { type: 'string' };

export const V320_MCP_TOOLS = Object.freeze([
  { name: 'ohge_centromere_hor_dynamics', description: 'Evaluate T2T/HPRC2 centromeric HOR array diffusion (method-of-images barrier), exact Garwood/Byar Poisson 95% CIs, parental DNM splits, and Yq12 mutability (non-clinical).', inputSchema: mkSchema(['mutability', 'parental', 'diffusion', 'ci'], { compartments: A, baselineEuchromatinRate: N, paternalAge: N, maternalAge: N, beta0Paternal: N, beta0Maternal: N, betaPaternal: N, betaMaternal: N, initialMonomers: N, minBarrierMonomers: N, uxoRatePerGen: N, stepMonomers: N, generations: N, monomersPerHor: N, lambda: N }) },
  { name: 'ohge_xpar_dosage_evolution', description: 'Compute Wright-Caballero Ne,X/Ne,A, unified XCI escape XI_combined(e) and Ohno u_hat, and 115 kb ePAR crossover shifts across >=18 origins and 9 Y-haplogroups (non-clinical).', inputSchema: mkSchema(['sex_ratio', 'xci', 'epar', 'presets'], { femaleNe: N, maleNe: N, escapeFraction: N, alleleFreq: N, ohnoUpregulation: N, chrXVariantFraction: N, observedXi: N, canonicalPar1Mb: N, extensionKb: N, yHaplogroup: S }) },
  { name: 'ohge_mitonuclear_disequilibrium', description: 'Compute ploidy-aware mitonuclear Goodman-Kruskal tau with authoritative seeded stratified Monte Carlo permutations and admixed sex-biased discordance (oocyte bottleneck severed; non-clinical).', inputSchema: mkSchema(['tau', 'discordance'], { table: A, strata: A, permutations: I, seed: I, alpha: N, femaleAdmixtureFraction: N, maleAdmixtureFraction: N, sourceAMtFreq: N, sourceBMtFreq: N, sourceANuclearFreq: N, sourceBNuclearFreq: N, generationsSinceAdmixture: I }) },
  { name: 'ohge_roh_endogamy_lab', description: 'Run probability-conserving (1-F)*lambda_bg + lambda_rec ROH deconvolution, F_ROH/Ne bottleneck vs mating-loop comparison (personal-upload m<=5 hard lock), and 22-autosome deCODE cM ideogram (non-clinical).', inputSchema: mkSchema(['spectrum', 'deconvolve', 'ideogram'], { effectiveSizeNe: N, loopMeiosesM: I, sharedAncestors: I, binCounts: A, context: { type: 'string', enum: ['personal_upload', 'ancient_benchmark', 'educational_simulation'] }, segments: A, autosomalSnpsEvaluated: N }) },
  { name: 'ohge_pca_missingness_lab', description: 'Evaluate Zabel et al. (2025) Eq. 15/24 SmartPCA missing-data Sigma_P, pseudohaploid f_out=1.86 scaling, 68/95/99% confidence ellipses (Wishart overshoot omitted), and 8 AADR Table 1 benchmarks (non-clinical).', inputSchema: mkSchema(['benchmarks', 'expected', 'exact'], { effectiveIndependentLoci: N, missingRate: N, lambdaQ: A, fOut: {}, fIn: A, displayedAxesP: I, mahalanobisDistance: N, vP: A, vQ: A }) },
  { name: 'ohge_qpadm_fdr_ssl_auditor', description: 'Audit qpAdm rotating-screen FDR (Flegontova 2025 Eq. 1), Box 2 max ST / min STS spatial optimality, full (1,-w)^T Sigma_block (1,-w) covariance propagation, and corrected 2D hexagonal SSL coancestry (non-clinical).', inputSchema: mkSchema(['fdr', 'box2', 'propagate', 'ssl'], { preStudyOdds: N, candidateProxiesM: I, sourceCountK: I, trueModelCount: I, fpr: N, fnr: N, power: N, target: A, sources: A, maxIdealSymmetricDistance: N, weights: A, residualVector: A, sigmaBlock: A, diagonalOmega: A, designMatrixX: A, rings: I, migrationRate: N, transitionMatrixP: A, initialCoancestry: A, effectiveSizeNe: N, mutationRateU: N, generations: I, ancestralAlleleFreqP0: N }) },
]);

export const V320_LEGACY_ALIASES = Object.freeze(V320_MCP_TOOLS.map(t => [`g25_${t.name.slice(5)}`, t.name]));
const V320_TOOL_NAMES = new Set(V320_MCP_TOOLS.map(t => t.name));
export const isV320Tool = name => V320_TOOL_NAMES.has(name);

const V320_ALLOWED_BY_MODE = Object.freeze({
  ohge_centromere_hor_dynamics: { mutability: new Set(['mode', 'compartments', 'baselineEuchromatinRate']), parental: new Set(['mode', 'paternalAge', 'maternalAge', 'beta0Paternal', 'beta0Maternal', 'betaPaternal', 'betaMaternal']), diffusion: new Set(['mode', 'initialMonomers', 'minBarrierMonomers', 'uxoRatePerGen', 'stepMonomers', 'generations', 'monomersPerHor']), ci: new Set(['mode', 'lambda']) },
  ohge_xpar_dosage_evolution: { sex_ratio: new Set(['mode', 'femaleNe', 'maleNe']), xci: new Set(['mode', 'escapeFraction', 'alleleFreq', 'ohnoUpregulation', 'chrXVariantFraction', 'observedXi']), epar: new Set(['mode', 'canonicalPar1Mb', 'extensionKb', 'yHaplogroup']), presets: new Set(['mode']) },
  ohge_mitonuclear_disequilibrium: { tau: new Set(['mode', 'table', 'strata', 'permutations', 'seed', 'alpha']), discordance: new Set(['mode', 'femaleAdmixtureFraction', 'maleAdmixtureFraction', 'sourceAMtFreq', 'sourceBMtFreq', 'sourceANuclearFreq', 'sourceBNuclearFreq', 'generationsSinceAdmixture']) },
  ohge_roh_endogamy_lab: { spectrum: new Set(['mode', 'effectiveSizeNe', 'loopMeiosesM', 'sharedAncestors']), deconvolve: new Set(['mode', 'binCounts', 'context', 'sharedAncestors']), ideogram: new Set(['mode', 'segments', 'autosomalSnpsEvaluated']) },
  ohge_pca_missingness_lab: { benchmarks: new Set(['mode']), expected: new Set(['mode', 'effectiveIndependentLoci', 'missingRate', 'lambdaQ', 'fOut', 'displayedAxesP', 'mahalanobisDistance']), exact: new Set(['mode', 'vP', 'vQ', 'lambdaQ', 'fOut', 'fIn', 'mahalanobisDistance']) },
  ohge_qpadm_fdr_ssl_auditor: { fdr: new Set(['mode', 'preStudyOdds', 'candidateProxiesM', 'sourceCountK', 'trueModelCount', 'fpr', 'fnr', 'power']), box2: new Set(['mode', 'target', 'sources', 'maxIdealSymmetricDistance']), propagate: new Set(['mode', 'weights', 'residualVector', 'sigmaBlock', 'diagonalOmega', 'designMatrixX']), ssl: new Set(['mode', 'rings', 'migrationRate', 'transitionMatrixP', 'initialCoancestry', 'effectiveSizeNe', 'mutationRateU', 'generations', 'ancestralAlleleFreqP0']) },
});

const MAX_MCP_ARGS_BYTES = 262_144;
const FORBIDDEN_MCP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function assertSafeMcpArgs(val, pathLabel, toolName, depth = 0) {
  if (depth > 16) throw new Error(`Argument nesting depth exceeded in tool "${toolName}" at "${pathLabel}".`);
  if (val === null) throw new Error(`Null value at "${pathLabel}" is not permitted in tool "${toolName}".`);
  if (typeof val !== 'object') return;
  if (Array.isArray(val)) { for (let i = 0; i < val.length; i++) assertSafeMcpArgs(val[i], `${pathLabel}[${i}]`, toolName, depth + 1); return; }
  for (const k of Object.getOwnPropertyNames(val)) {
    if (FORBIDDEN_MCP_KEYS.has(k)) throw new Error(`Forbidden key "${k}" at "${pathLabel}" in tool "${toolName}".`);
    assertSafeMcpArgs(val[k], `${pathLabel}.${k}`, toolName, depth + 1);
  }
}
export function validateModeArgs(name, args, allowedByTool) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error(`Tool "${name}" requires an object arguments payload.`);
  if (Buffer.byteLength(JSON.stringify(args), 'utf8') > MAX_MCP_ARGS_BYTES) throw new Error(`Tool "${name}" arguments exceed ${MAX_MCP_ARGS_BYTES} B cap.`);
  assertSafeMcpArgs(args, 'arguments', name);
  const modeMap = allowedByTool[name];
  if (!modeMap || typeof args.mode !== 'string' || !Object.hasOwn(modeMap, args.mode)) throw new Error(`Invalid mode "${String(args.mode)}" in tool "${name}".`);
  const allowedKeys = modeMap[args.mode];
  for (const k of Object.keys(args)) if (!allowedKeys.has(k)) throw new Error(`Argument "${k}" is not valid for mode "${args.mode}" in tool "${name}".`);
}

export async function executeV320McpTool(name, args) {
  validateModeArgs(name, args, V320_ALLOWED_BY_MODE);

  if (name === 'ohge_centromere_hor_dynamics') {
    const m = await import('../dist/centromereHorDynamics.js');
    return args.mode === 'mutability' ? m.evaluateCompartmentMutability(args) : args.mode === 'parental' ? m.evaluateParentalAgeDnmSplit(args) : args.mode === 'diffusion' ? m.evaluateHorArrayDiffusion(args) : m.exactPoissonCi95(args.lambda);
  }
  if (name === 'ohge_xpar_dosage_evolution') {
    const m = await import('../dist/xparDosageEvolution.js');
    return args.mode === 'sex_ratio' ? m.computeSexRatioNeXToNeA(args) : args.mode === 'xci' ? m.evaluateXciDosageVariance(args) : args.mode === 'epar' ? m.evaluateEparCrossoverShift(args) : { constants: m.XPAR_DOSAGE_CONSTANTS, presets: m.XPAR_NEUTRAL_PRESETS, origins: m.EPAR_Y_HAPLOGROUP_ORIGINS, citations: Object.values(m.XPAR_DOSAGE_CITATIONS) };
  }
  if (name === 'ohge_mitonuclear_disequilibrium') {
    const m = await import('../dist/mitonuclearDisequilibrium.js');
    return args.mode === 'tau' ? m.evaluateMitonuclearTau(args) : m.evaluateAdmixedSexBiasedDiscordance(args);
  }
  if (name === 'ohge_roh_endogamy_lab') {
    const m = await import('../dist/rohEndogamyLab.js');
    return args.mode === 'spectrum' ? m.computeExpectedRohSpectrum(args) : args.mode === 'deconvolve' ? m.deconvolveRohSpectrum(args) : m.summarizeRohIdeogram(args);
  }
  if (name === 'ohge_pca_missingness_lab') {
    const m = await import('../dist/pcaMissingnessLab.js');
    return args.mode === 'benchmarks' ? { constants: m.PCA_MISSINGNESS_CONSTANTS, benchmarks: m.AADR_TABLE1_PCA_BENCHMARKS, citations: Object.values(m.PCA_MISSINGNESS_CITATIONS) } : args.mode === 'expected' ? m.computeExpectedPcaMissingness(args) : m.computeExactPcaMissingness(args);
  }
  if (name === 'ohge_qpadm_fdr_ssl_auditor') {
    const m = await import('../dist/qpadmFdrSslAuditor.js');
    return args.mode === 'fdr' ? m.evaluateQpAdmRotatingFdr(args) : args.mode === 'box2' ? m.evaluateBox2SpatialOptimality(args) : args.mode === 'propagate' ? m.propagateQpAdmResidualCovariance(args) : m.simulateHexagonalSslCoancestry(args);
  }
  throw new Error(`Unknown v3.2.0 MCP tool "${name}"`);
}
