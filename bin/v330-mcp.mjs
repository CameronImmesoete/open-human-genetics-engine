/** Modular v3.3.0 MCP tool definitions and executor for the 2 strictly lazy G25-free Studio 23 frontier modules. */
import { validateModeArgs } from './v320-mcp.mjs';

const mkSchema = (modes, props) => ({ type: 'object', additionalProperties: false, required: ['mode'], properties: { mode: { type: 'string', enum: modes }, ...props } });
const N = { type: 'number' }; const I = { type: 'integer' }; const A = { type: 'array' }; const O = { type: 'object' };

export const V330_MCP_TOOLS = Object.freeze([
  { name: 'ohge_structured_coalescent_iicr', description: 'Evaluate Cousins et al. (2025) cobraa 3-epoch 4-state diploid structured-coalescent CTMC, exact IICR(t), and O(K) prefix-sum floating-lineage SMC-prime LRT (K<=16, L<=2000; non-clinical).', inputSchema: mkSchema(['ctmc', 'iicr', 'lrt'], { nePostAdmixture: N, nePopA: N, nePopB: N, neAncestral: N, admixtureTimeT1: N, divergenceTimeT2: N, admixtureFractionGamma: N, migrationRateAtoB: N, migrationRateBtoA: N, generationTimeYears: N, timeGridGenerations: A, timeGenerations: N, observedHets: A, windowSizeBp: N, mutationRatePerBpPerGen: N, recombinationRatePerBpPerGen: N, structuredModel: O, nullPanmicticNe: N, numTimeBinsK: I, extraParametersDf: I }) },
  { name: 'ohge_adna_capture_bias', description: 'Clean-room ancient DNA capture allelic-skew Delta f4 linear+quadratic decomposition, cross-panel pooling VIF (1240k/Twist/shotgun), UDI index-hopping advisory, and Lander-Waterman marginal sequencing yield derivative (non-clinical).', inputSchema: mkSchema(['skew', 'vif', 'hopping', 'yield', 'panels'], { loci: A, pA: N, pB: N, pC: N, pD: N, deltaA: N, deltaB: N, deltaC: N, deltaD: N, standardError: N, panels: A, sharedOverlapFraction: N, indexingScheme: { type: 'string', enum: ['single_index', 'combinatorial_dual', 'unique_dual_udi'] }, perReadHopRate: N, targetEndogenousFraction: N, laneMeanEndogenousFraction: N, multiplexedLibrariesM: I, sharedIndexPairFraction: N, libraryComplexityMolecules: N, sequencedTargetReads: N, marginalYieldThreshold: N, targetLociCount: N }) },
  { name: 'ohge_adna_pmd_authentication', description: 'Briggs et al. (2007) 4-parameter post-mortem deamination MLE, Skoglund et al. (2014) per-read PMDS log-likelihood ratio scorer, and male X-chromosome/mtDNA contamination MLE with 95% Wilson & profile-likelihood CIs and fail-closed PASS/WARN/FAIL verdict (non-clinical).', inputSchema: mkSchema(['briggs', 'pmds', 'contamination', 'authenticate'], { fivePrimeCt: A, threePrimeGa: A, fragmentLength: I, seqError: N, reads: A, briggs: O, polymorphismRate: N, defaultSeqError: N, pmdsThreshold: N, discordantReads: I, totalReads: I, expectedDiscordantFreq: N, applicable: { type: 'boolean' }, libraryTreatment: { type: 'string', enum: ['non_udg', 'udg_half', 'udg_full'] }, sex: { type: 'string', enum: ['male', 'female', 'unknown'] }, briggsInput: O, briggsFit: O, pmdsReads: A, xChrContamination: O, mtDnaContamination: O }) },
]);

export const V330_LEGACY_ALIASES = Object.freeze(V330_MCP_TOOLS.map(t => [`g25_${t.name.slice(5)}`, t.name]));
const V330_TOOL_NAMES = new Set(V330_MCP_TOOLS.map(t => t.name));
export const isV330Tool = name => V330_TOOL_NAMES.has(name);

const V330_ALLOWED_BY_MODE = Object.freeze({
  ohge_structured_coalescent_iicr: { ctmc: new Set(['mode', 'nePostAdmixture', 'nePopA', 'nePopB', 'neAncestral', 'admixtureTimeT1', 'divergenceTimeT2', 'admixtureFractionGamma', 'migrationRateAtoB', 'migrationRateBtoA', 'generationTimeYears', 'timeGridGenerations']), iicr: new Set(['mode', 'nePostAdmixture', 'nePopA', 'nePopB', 'neAncestral', 'admixtureTimeT1', 'divergenceTimeT2', 'admixtureFractionGamma', 'migrationRateAtoB', 'migrationRateBtoA', 'generationTimeYears', 'timeGenerations']), lrt: new Set(['mode', 'observedHets', 'windowSizeBp', 'mutationRatePerBpPerGen', 'recombinationRatePerBpPerGen', 'structuredModel', 'nullPanmicticNe', 'numTimeBinsK', 'extraParametersDf']) },
  ohge_adna_capture_bias: { skew: new Set(['mode', 'loci', 'pA', 'pB', 'pC', 'pD', 'deltaA', 'deltaB', 'deltaC', 'deltaD', 'standardError']), vif: new Set(['mode', 'panels', 'sharedOverlapFraction']), hopping: new Set(['mode', 'indexingScheme', 'perReadHopRate', 'targetEndogenousFraction', 'laneMeanEndogenousFraction', 'multiplexedLibrariesM', 'sharedIndexPairFraction']), yield: new Set(['mode', 'libraryComplexityMolecules', 'sequencedTargetReads', 'marginalYieldThreshold', 'targetLociCount']), panels: new Set(['mode']) },
  ohge_adna_pmd_authentication: { briggs: new Set(['mode', 'fivePrimeCt', 'threePrimeGa', 'fragmentLength', 'seqError']), pmds: new Set(['mode', 'reads', 'briggs', 'fragmentLength', 'polymorphismRate', 'defaultSeqError', 'pmdsThreshold']), contamination: new Set(['mode', 'discordantReads', 'totalReads', 'seqError', 'expectedDiscordantFreq', 'applicable']), authenticate: new Set(['mode', 'libraryTreatment', 'sex', 'briggsInput', 'briggsFit', 'pmdsReads', 'pmdsThreshold', 'xChrContamination', 'mtDnaContamination']) },
});

export async function executeV330McpTool(name, args) {
  validateModeArgs(name, args, V330_ALLOWED_BY_MODE);
  if (name === 'ohge_structured_coalescent_iicr') {
    const m = await import('../dist/structuredCoalescentIicr.js');
    return args.mode === 'ctmc' ? m.evaluateCobraaCtmc(args) : args.mode === 'iicr' ? m.evaluateCobraaIicrAt(args, args.timeGenerations) : m.evaluateSmcPrimeStructuredLrt(args);
  }
  if (name === 'ohge_adna_capture_bias') {
    const m = await import('../dist/adnaCaptureBias.js');
    return args.mode === 'skew' ? m.decomposeCaptureF4Skew(args) : args.mode === 'vif' ? m.computeCrossPanelPoolingVif(args) : args.mode === 'hopping' ? m.evaluateIndexHoppingAdvisory(args) : args.mode === 'yield' ? m.evaluateLanderWatermanYield(args) : { constants: m.ADNA_CAPTURE_BIAS_CONSTANTS, panels: m.CAPTURE_PANEL_DESCRIPTORS, guard: m.ADNA_CAPTURE_BIAS_GUARD, citations: Object.values(m.ADNA_CAPTURE_BIAS_CITATIONS) };
  }
  if (name === 'ohge_adna_pmd_authentication') {
    const m = await import('../dist/adnaPmdAuthentication.js');
    return args.mode === 'briggs' ? m.fitBriggsDeaminationModel(args) : args.mode === 'pmds' ? m.scoreReadsPmdsBatch(args.reads, args) : args.mode === 'contamination' ? m.estimateDiscordanceContamination(args, args.applicable === undefined ? true : args.applicable) : m.authenticateAncientSample(args);
  }
  throw new Error(`Unknown v3.3.0 MCP tool "${name}"`);
}
