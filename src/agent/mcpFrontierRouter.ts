/**
 * Pure TypeScript MCP frontier tool registry, argument validators, and lazy sub-routers
 * for v3.1.0, v3.2.0, v3.3.0, and v4.8.5+ strictly lazy G25-free modules.
 * Zero Node built-ins; uses pure-ES2022 utf8ByteLength for UTF-8 byte caps.
 */

import { ADC_LIST, VALID_ADC, utf8ByteLength } from './sharedEnums.js';
import { V5_LEGACY_ALIASES, V5_MCP_TOOLS, executeV5McpTool, isV5McpTool } from '../toolRegistryV5.js';

export interface McpToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export type ModeAllowlistMap = Readonly<Record<string, Readonly<Record<string, ReadonlySet<string>>>>>;

export const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;
export const MAX_INLINE_GENOTYPE_KEYS = 2_000;
export const MAX_INLINE_GENOTYPE_BYTES = 256 * 1024;
export const MAX_MCP_ARGS_BYTES = 262_144;
const FORBIDDEN_MCP_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const mkSchema = (modes: readonly string[], props: Record<string, unknown>): Record<string, unknown> => ({
  type: 'object',
  additionalProperties: false,
  required: ['mode'],
  properties: { mode: { type: 'string', enum: [...modes] }, ...props },
});

const N = Object.freeze({ type: 'number' });
const I = Object.freeze({ type: 'integer' });
const A = Object.freeze({ type: 'array' });
const O = Object.freeze({ type: 'object' });
const S = Object.freeze({ type: 'string' });
const B = Object.freeze({ type: 'boolean' });

export function assertObject(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return val as Record<string, unknown>;
}

export function validateEnum(value: unknown, allowedSet: ReadonlySet<string>, fieldName: string): string {
  if (typeof value !== 'string' || !allowedSet.has(value)) {
    throw new Error(`Invalid "${fieldName}": expected one of ${Array.from(allowedSet).join(', ')}.`);
  }
  return value;
}

export function validateInlineGenotypes(raw: unknown): Map<string, string> {
  const obj = assertObject(raw, 'genotypes');
  const entries = Object.entries(obj);
  if (entries.length > MAX_INLINE_GENOTYPE_KEYS) {
    throw new Error(`Inline genotypes exceeds ${MAX_INLINE_GENOTYPE_KEYS} marker cap.`);
  }
  const map = new Map<string, string>();
  let approxBytes = 2;
  for (let i = 0; i < entries.length; i++) {
    const [k, v] = entries[i];
    const key = k.trim();
    if (!key || key.length > 64 || FORBIDDEN_MCP_KEYS.has(key)) {
      throw new Error(`Invalid genotype marker key "${key.slice(0, 32)}".`);
    }
    if (typeof v !== 'string' || v.length === 0 || v.length > 4) {
      throw new Error(`Invalid genotype value for "${key}": expected 1..4 character genotype string.`);
    }
    approxBytes += utf8ByteLength(key) + utf8ByteLength(v) + 6;
    if (approxBytes > MAX_INLINE_GENOTYPE_BYTES) {
      throw new Error('Inline genotypes exceeds 256 KB cap.');
    }
    map.set(key.toLowerCase(), v);
  }
  return map;
}

export function validateStringArray(value: unknown, fieldName: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new Error(`"${fieldName}" must be an array of strings.`);
  }
  if (value.length > MAX_INLINE_GENOTYPE_KEYS) {
    throw new Error(`"${fieldName}" exceeds ${MAX_INLINE_GENOTYPE_KEYS} items cap.`);
  }
  if (!value.every(item => typeof item === 'string')) {
    throw new Error(`"${fieldName}" must be an array of strings.`);
  }
  let totalBytes = 0;
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const s = value[i].trim();
    totalBytes += utf8ByteLength(s);
    if (totalBytes > MAX_INLINE_GENOTYPE_BYTES) {
      throw new Error(`"${fieldName}" exceeds 256 KB cap.`);
    }
    if (s.length > 0) out.push(s);
  }
  return out;
}

export function validateOptionalBoolean(value: unknown, fieldName: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid "${fieldName}": expected a boolean.`);
  }
  return value;
}

export function validateOptionalString(value: unknown, fieldName: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`Invalid "${fieldName}": expected a string.`);
  }
  if (utf8ByteLength(value) > MAX_INLINE_TEXT_BYTES) {
    throw new Error(`Inline ${fieldName} exceeds 2 MB cap.`);
  }
  return value;
}

export function validateIntRange(value: unknown, fallback: number, min: number, max: number, fieldName: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid "${fieldName}": expected an integer between ${min} and ${max}.`);
  }
  return value;
}

export function validateAdc(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || !VALID_ADC.has(value)) {
    throw new Error(`Invalid "adc": expected one of ${ADC_LIST.join(', ')}.`);
  }
  return value;
}

export function assertSafeMcpArgs(val: unknown, pathLabel: string, toolName: string, depth = 0): void {
  if (depth > 16) throw new Error(`Argument nesting depth exceeded in tool "${toolName}" at "${pathLabel}".`);
  if (val === null) throw new Error(`Null value at "${pathLabel}" is not permitted in tool "${toolName}".`);
  if (typeof val !== 'object') return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertSafeMcpArgs(val[i], `${pathLabel}[${i}]`, toolName, depth + 1);
    return;
  }
  const rec = val as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(rec)) {
    if (FORBIDDEN_MCP_KEYS.has(k)) throw new Error(`Forbidden key "${k}" at "${pathLabel}" in tool "${toolName}".`);
    assertSafeMcpArgs(rec[k], `${pathLabel}.${k}`, toolName, depth + 1);
  }
}

export function validateModeArgs(name: string, args: unknown, allowedByTool: ModeAllowlistMap): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error(`Tool "${name}" requires an object arguments payload.`);
  }
  assertSafeMcpArgs(args, 'arguments', name);
  const rec = args as Record<string, unknown>;
  const modeMap = Object.hasOwn(allowedByTool, name) ? allowedByTool[name] : undefined;
  if (!modeMap || typeof rec.mode !== 'string' || !Object.hasOwn(modeMap, rec.mode)) {
    throw new Error(`Invalid mode "${String(rec.mode)}" in tool "${name}".`);
  }
  const allowedKeys = modeMap[rec.mode];
  for (const k of Object.keys(rec)) {
    if (!allowedKeys.has(k)) {
      throw new Error(`Argument "${k}" is not valid for mode "${rec.mode}" in tool "${name}".`);
    }
  }
  if (utf8ByteLength(JSON.stringify(args)) > MAX_MCP_ARGS_BYTES) {
    throw new Error(`Tool "${name}" arguments exceed ${MAX_MCP_ARGS_BYTES} B cap.`);
  }
  return rec;
}

export const V310_MCP_TOOLS: readonly McpToolSpec[] = Object.freeze([
  { name: 'ohge_herv_k_phylogeny', description: 'Query the peer-reviewed 99-provirus HERV-K (HML-2) catalogue (5q11.2 marked unconfirmed), compute JC69/K2P 5-prime/3-prime LTR insertion age with exact 95% Poisson CI, simulate 3-state solo-LTR excision trajectories, and test autosomal (df=3) or X-linked De9 (df=5) 3-state HWE (non-clinical evolutionary paleovirology).', inputSchema: mkSchema(['catalogue', 'age', 'excision', 'hwe'], { ltrLengthBp: I, transitions: I, transversions: I, model: { type: 'string', enum: ['jc69', 'k2p'] }, muPerSitePerYear: N, initialEmpty: N, initialProvirus: N, initialSoloLtr: N, excisionRatePerGen: N, generations: I, ploidy: { type: 'string', enum: ['autosomal', 'x_linked'] }, genotypes: O, femaleGenotypes: O, maleGenotypes: O }) },
  { name: 'ohge_imputation_bias_lab', description: 'Estimate low-coverage ancient DNA (0.05x..4.0x) GLIMPSE2/QUILT2 imputation r2, heterozygosity shrinkage, <20k SNPs/10Mb density cliff, and exact -alpha_pull*f3 reference-attraction vs p_T(1-p_T) pseudo-haploid variance trade-offs (non-clinical aDNA QC).', inputSchema: mkSchema(['evaluate', 'compare', 'curve', 'parse_tsv'], { coverageX: N, maf: N, macroRegion: { type: 'string', enum: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'africa', 'americas'] }, method: { type: 'string', enum: ['glimpse2', 'quilt2'] }, snpsPer10Mb: N, f3ReferenceOutgroupTarget: N, targetAlleleFreq: N, tsvText: S }) },
  { name: 'ohge_multi_ancestry_finemap', description: 'Run exact nonsingular Woodbury z_j-form MultiSuSiE IBSS multi-ancestry fine-mapping with CS95 shrinkage and LD 4th-moment breakage diagnostics on strictly non-clinical evolutionary cis-regulatory loci.', inputSchema: mkSchema(['presets', 'preset', 'run'], { presetId: { type: 'string', enum: ['OCA2_HERC2', 'SLC24A5', 'EDAR', 'DARC_ACKR1'] }, input: O }) },
  { name: 'ohge_radiocarbon_reservoir_bayes', description: 'Calibrate uncalibrated 14C BP dates against lazy CC-BY-4.0 IntCal20/Marine20/SHCal20 Holocene curves with Delta R, %Marine, trophic d13C/d15N mixing, sigma_fm uncertainty propagation, multi-modal 68.3%/95.4% HPD intervals, and exact O(k*G) ordered stratigraphic chains.', inputSchema: mkSchema(['calibrate', 'trophic', 'chain'], { c14Bp: N, c14Sigma: N, atmosphericCurve: { type: 'string', enum: ['intcal20', 'shcal20'] }, marineFraction: N, marineFractionSigma: N, deltaR: N, deltaRSigma: N, delta13C: N, delta15N: N, minCalBp: N, maxCalBp: N, strata: A }) },
  { name: 'ohge_track_b_procrustes', description: 'Fit pure-TS orthogonal Procrustes alignment and deterministic stratified K-fold cross-validation (Q-11 10-fold CV RMSE < 0.0040 gate) for Open-Basis Track B PCA coordinates strictly labeled basisCode=3 (open_basis_procrustes_pca, never official_g25_25d).', inputSchema: mkSchema(['info', 'cv'], { anchors: A, folds: I, allowScaling: B }) },
]);

export const V320_MCP_TOOLS: readonly McpToolSpec[] = Object.freeze([
  { name: 'ohge_centromere_hor_dynamics', description: 'Evaluate T2T/HPRC2 centromeric HOR array diffusion (method-of-images barrier), exact Garwood/Byar Poisson 95% CIs, parental DNM splits, and Yq12 mutability (non-clinical).', inputSchema: mkSchema(['mutability', 'parental', 'diffusion', 'ci'], { compartments: A, baselineEuchromatinRate: N, paternalAge: N, maternalAge: N, beta0Paternal: N, beta0Maternal: N, betaPaternal: N, betaMaternal: N, initialMonomers: N, minBarrierMonomers: N, uxoRatePerGen: N, stepMonomers: N, generations: N, monomersPerHor: N, lambda: N }) },
  { name: 'ohge_xpar_dosage_evolution', description: 'Compute Wright-Caballero Ne,X/Ne,A, unified XCI escape XI_combined(e) and Ohno u_hat, and 115 kb ePAR crossover shifts across >=18 origins and 9 Y-haplogroups (non-clinical).', inputSchema: mkSchema(['sex_ratio', 'xci', 'epar', 'presets'], { femaleNe: N, maleNe: N, escapeFraction: N, alleleFreq: N, ohnoUpregulation: N, chrXVariantFraction: N, observedXi: N, canonicalPar1Mb: N, extensionKb: N, yHaplogroup: S }) },
  { name: 'ohge_mitonuclear_disequilibrium', description: 'Compute ploidy-aware mitonuclear Goodman-Kruskal tau with authoritative seeded stratified Monte Carlo permutations and admixed sex-biased discordance (oocyte bottleneck severed; non-clinical).', inputSchema: mkSchema(['tau', 'discordance'], { table: A, strata: A, permutations: I, seed: I, alpha: N, femaleAdmixtureFraction: N, maleAdmixtureFraction: N, sourceAMtFreq: N, sourceBMtFreq: N, sourceANuclearFreq: N, sourceBNuclearFreq: N, generationsSinceAdmixture: I }) },
  { name: 'ohge_roh_endogamy_lab', description: 'Run probability-conserving (1-F)*lambda_bg + lambda_rec ROH deconvolution, F_ROH/Ne bottleneck vs mating-loop comparison (personal-upload m<=5 hard lock), and 22-autosome deCODE cM ideogram (non-clinical).', inputSchema: mkSchema(['spectrum', 'deconvolve', 'ideogram'], { effectiveSizeNe: N, loopMeiosesM: I, sharedAncestors: I, binCounts: A, context: { type: 'string', enum: ['personal_upload', 'ancient_benchmark', 'educational_simulation'] }, segments: A, autosomalSnpsEvaluated: N }) },
  { name: 'ohge_pca_missingness_lab', description: 'Evaluate Zabel et al. (2025) Eq. 15/24 SmartPCA missing-data Sigma_P, pseudohaploid f_out=1.86 scaling, 68/95/99% confidence ellipses (Wishart overshoot omitted), and 8 AADR Table 1 benchmarks (non-clinical).', inputSchema: mkSchema(['benchmarks', 'expected', 'exact'], { effectiveIndependentLoci: N, missingRate: N, lambdaQ: A, fOut: {}, fIn: A, displayedAxesP: I, mahalanobisDistance: N, vP: A, vQ: A }) },
  { name: 'ohge_qpadm_fdr_ssl_auditor', description: 'Audit qpAdm rotating-screen FDR (Flegontova 2025 Eq. 1), Box 2 max ST / min STS spatial optimality, full (1,-w)^T Sigma_block (1,-w) covariance propagation, and corrected 2D hexagonal SSL coancestry (non-clinical).', inputSchema: mkSchema(['fdr', 'box2', 'propagate', 'ssl'], { preStudyOdds: N, candidateProxiesM: I, sourceCountK: I, trueModelCount: I, fpr: N, fnr: N, power: N, target: A, sources: A, maxIdealSymmetricDistance: N, weights: A, residualVector: A, sigmaBlock: A, diagonalOmega: A, designMatrixX: A, rings: I, migrationRate: N, transitionMatrixP: A, initialCoancestry: A, effectiveSizeNe: N, mutationRateU: N, generations: I, ancestralAlleleFreqP0: N }) },
]);

export const V330_MCP_TOOLS: readonly McpToolSpec[] = Object.freeze([
  { name: 'ohge_structured_coalescent_iicr', description: 'Evaluate Cousins et al. (2025) cobraa 3-epoch 4-state diploid structured-coalescent CTMC, exact IICR(t), and O(K) prefix-sum floating-lineage SMC-prime LRT (K<=16, L<=2000; non-clinical).', inputSchema: mkSchema(['ctmc', 'iicr', 'lrt'], { nePostAdmixture: N, nePopA: N, nePopB: N, neAncestral: N, admixtureTimeT1: N, divergenceTimeT2: N, admixtureFractionGamma: N, migrationRateAtoB: N, migrationRateBtoA: N, generationTimeYears: N, timeGridGenerations: A, timeGenerations: N, observedHets: A, windowSizeBp: N, mutationRatePerBpPerGen: N, recombinationRatePerBpPerGen: N, structuredModel: O, nullPanmicticNe: N, numTimeBinsK: I, extraParametersDf: I }) },
  { name: 'ohge_adna_capture_bias', description: 'Clean-room ancient DNA capture allelic-skew Delta f4 linear+quadratic decomposition, cross-panel pooling VIF (1240k/Twist/shotgun), UDI index-hopping advisory, and Lander-Waterman marginal sequencing yield derivative (non-clinical).', inputSchema: mkSchema(['skew', 'vif', 'hopping', 'yield', 'panels'], { loci: A, pA: N, pB: N, pC: N, pD: N, deltaA: N, deltaB: N, deltaC: N, deltaD: N, standardError: N, panels: A, sharedOverlapFraction: N, indexingScheme: { type: 'string', enum: ['single_index', 'combinatorial_dual', 'unique_dual_udi'] }, perReadHopRate: N, targetEndogenousFraction: N, laneMeanEndogenousFraction: N, multiplexedLibrariesM: I, sharedIndexPairFraction: N, libraryComplexityMolecules: N, sequencedTargetReads: N, marginalYieldThreshold: N, targetLociCount: N }) },
  { name: 'ohge_adna_pmd_authentication', description: 'Briggs et al. (2007) 4-parameter post-mortem deamination MLE, Skoglund et al. (2014) per-read PMDS log-likelihood ratio scorer, and male X-chromosome/mtDNA contamination MLE with 95% Wilson & profile-likelihood CIs and fail-closed PASS/WARN/FAIL verdict (non-clinical).', inputSchema: mkSchema(['briggs', 'pmds', 'contamination', 'authenticate'], { fivePrimeCt: A, threePrimeGa: A, fragmentLength: I, seqError: N, reads: A, briggs: O, polymorphismRate: N, defaultSeqError: N, pmdsThreshold: N, discordantReads: I, totalReads: I, expectedDiscordantFreq: N, applicable: B, libraryTreatment: { type: 'string', enum: ['non_udg', 'udg_half', 'udg_full'] }, sex: { type: 'string', enum: ['male', 'female', 'unknown'] }, briggsInput: O, briggsFit: O, pmdsReads: A, xChrContamination: O, mtDnaContamination: O }) },
]);

export const V310_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze(
  V310_MCP_TOOLS.map(t => Object.freeze([`g25_${t.name.slice(5)}`, t.name] as const)),
);
export const V320_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze(
  V320_MCP_TOOLS.map(t => Object.freeze([`g25_${t.name.slice(5)}`, t.name] as const)),
);
export const V330_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze(
  V330_MCP_TOOLS.map(t => Object.freeze([`g25_${t.name.slice(5)}`, t.name] as const)),
);

const V310_TOOL_NAMES = new Set(V310_MCP_TOOLS.map(t => t.name));
const V320_TOOL_NAMES = new Set(V320_MCP_TOOLS.map(t => t.name));
const V330_TOOL_NAMES = new Set(V330_MCP_TOOLS.map(t => t.name));

export const isV310Tool = (name: string): boolean => V310_TOOL_NAMES.has(name);
export const isV320Tool = (name: string): boolean => V320_TOOL_NAMES.has(name);
export const isV330Tool = (name: string): boolean => V330_TOOL_NAMES.has(name);

export const FRONTIER_MCP_TOOLS: readonly McpToolSpec[] = Object.freeze([
  ...V310_MCP_TOOLS,
  ...V320_MCP_TOOLS,
  ...V330_MCP_TOOLS,
  ...V5_MCP_TOOLS,
]);

export const FRONTIER_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze([
  ...V310_LEGACY_ALIASES,
  ...V320_LEGACY_ALIASES,
  ...V330_LEGACY_ALIASES,
  ...V5_LEGACY_ALIASES,
]);

export const isFrontierMcpTool = (name: string): boolean =>
  V310_TOOL_NAMES.has(name) || V320_TOOL_NAMES.has(name) || V330_TOOL_NAMES.has(name) || isV5McpTool(name);

const V310_ALLOWED_BY_MODE: ModeAllowlistMap = Object.freeze({
  ohge_herv_k_phylogeny: {
    catalogue: new Set(['mode']),
    age: new Set(['mode', 'ltrLengthBp', 'transitions', 'transversions', 'model', 'muPerSitePerYear']),
    excision: new Set(['mode', 'initialEmpty', 'initialProvirus', 'initialSoloLtr', 'excisionRatePerGen', 'generations']),
    hwe: new Set(['mode', 'ploidy', 'genotypes', 'femaleGenotypes', 'maleGenotypes']),
  },
  ohge_imputation_bias_lab: {
    evaluate: new Set(['mode', 'coverageX', 'maf', 'macroRegion', 'method', 'snpsPer10Mb', 'f3ReferenceOutgroupTarget', 'targetAlleleFreq']),
    compare: new Set(['mode', 'coverageX', 'maf', 'macroRegion', 'snpsPer10Mb', 'f3ReferenceOutgroupTarget', 'targetAlleleFreq']),
    curve: new Set(['mode', 'macroRegion', 'maf', 'method']),
    parse_tsv: new Set(['mode', 'tsvText']),
  },
  ohge_multi_ancestry_finemap: {
    presets: new Set(['mode']),
    preset: new Set(['mode', 'presetId']),
    run: new Set(['mode', 'input']),
  },
  ohge_radiocarbon_reservoir_bayes: {
    calibrate: new Set(['mode', 'c14Bp', 'c14Sigma', 'atmosphericCurve', 'marineFraction', 'marineFractionSigma', 'deltaR', 'deltaRSigma', 'delta13C', 'delta15N', 'minCalBp', 'maxCalBp']),
    trophic: new Set(['mode', 'delta13C', 'delta15N']),
    chain: new Set(['mode', 'strata']),
  },
  ohge_track_b_procrustes: {
    info: new Set(['mode']),
    cv: new Set(['mode', 'anchors', 'folds', 'allowScaling']),
  },
});

const V320_ALLOWED_BY_MODE: ModeAllowlistMap = Object.freeze({
  ohge_centromere_hor_dynamics: {
    mutability: new Set(['mode', 'compartments', 'baselineEuchromatinRate']),
    parental: new Set(['mode', 'paternalAge', 'maternalAge', 'beta0Paternal', 'beta0Maternal', 'betaPaternal', 'betaMaternal']),
    diffusion: new Set(['mode', 'initialMonomers', 'minBarrierMonomers', 'uxoRatePerGen', 'stepMonomers', 'generations', 'monomersPerHor']),
    ci: new Set(['mode', 'lambda']),
  },
  ohge_xpar_dosage_evolution: {
    sex_ratio: new Set(['mode', 'femaleNe', 'maleNe']),
    xci: new Set(['mode', 'escapeFraction', 'alleleFreq', 'ohnoUpregulation', 'chrXVariantFraction', 'observedXi']),
    epar: new Set(['mode', 'canonicalPar1Mb', 'extensionKb', 'yHaplogroup']),
    presets: new Set(['mode']),
  },
  ohge_mitonuclear_disequilibrium: {
    tau: new Set(['mode', 'table', 'strata', 'permutations', 'seed', 'alpha']),
    discordance: new Set(['mode', 'femaleAdmixtureFraction', 'maleAdmixtureFraction', 'sourceAMtFreq', 'sourceBMtFreq', 'sourceANuclearFreq', 'sourceBNuclearFreq', 'generationsSinceAdmixture']),
  },
  ohge_roh_endogamy_lab: {
    spectrum: new Set(['mode', 'effectiveSizeNe', 'loopMeiosesM', 'sharedAncestors']),
    deconvolve: new Set(['mode', 'binCounts', 'context', 'sharedAncestors']),
    ideogram: new Set(['mode', 'segments', 'autosomalSnpsEvaluated']),
  },
  ohge_pca_missingness_lab: {
    benchmarks: new Set(['mode']),
    expected: new Set(['mode', 'effectiveIndependentLoci', 'missingRate', 'lambdaQ', 'fOut', 'displayedAxesP', 'mahalanobisDistance']),
    exact: new Set(['mode', 'vP', 'vQ', 'lambdaQ', 'fOut', 'fIn', 'mahalanobisDistance']),
  },
  ohge_qpadm_fdr_ssl_auditor: {
    fdr: new Set(['mode', 'preStudyOdds', 'candidateProxiesM', 'sourceCountK', 'trueModelCount', 'fpr', 'fnr', 'power']),
    box2: new Set(['mode', 'target', 'sources', 'maxIdealSymmetricDistance']),
    propagate: new Set(['mode', 'weights', 'residualVector', 'sigmaBlock', 'diagonalOmega', 'designMatrixX']),
    ssl: new Set(['mode', 'rings', 'migrationRate', 'transitionMatrixP', 'initialCoancestry', 'effectiveSizeNe', 'mutationRateU', 'generations', 'ancestralAlleleFreqP0']),
  },
});

const V330_ALLOWED_BY_MODE: ModeAllowlistMap = Object.freeze({
  ohge_structured_coalescent_iicr: {
    ctmc: new Set(['mode', 'nePostAdmixture', 'nePopA', 'nePopB', 'neAncestral', 'admixtureTimeT1', 'divergenceTimeT2', 'admixtureFractionGamma', 'migrationRateAtoB', 'migrationRateBtoA', 'generationTimeYears', 'timeGridGenerations']),
    iicr: new Set(['mode', 'nePostAdmixture', 'nePopA', 'nePopB', 'neAncestral', 'admixtureTimeT1', 'divergenceTimeT2', 'admixtureFractionGamma', 'migrationRateAtoB', 'migrationRateBtoA', 'generationTimeYears', 'timeGenerations']),
    lrt: new Set(['mode', 'observedHets', 'windowSizeBp', 'mutationRatePerBpPerGen', 'recombinationRatePerBpPerGen', 'structuredModel', 'nullPanmicticNe', 'numTimeBinsK', 'extraParametersDf']),
  },
  ohge_adna_capture_bias: {
    skew: new Set(['mode', 'loci', 'pA', 'pB', 'pC', 'pD', 'deltaA', 'deltaB', 'deltaC', 'deltaD', 'standardError']),
    vif: new Set(['mode', 'panels', 'sharedOverlapFraction']),
    hopping: new Set(['mode', 'indexingScheme', 'perReadHopRate', 'targetEndogenousFraction', 'laneMeanEndogenousFraction', 'multiplexedLibrariesM', 'sharedIndexPairFraction']),
    yield: new Set(['mode', 'libraryComplexityMolecules', 'sequencedTargetReads', 'marginalYieldThreshold', 'targetLociCount']),
    panels: new Set(['mode']),
  },
  ohge_adna_pmd_authentication: {
    briggs: new Set(['mode', 'fivePrimeCt', 'threePrimeGa', 'fragmentLength', 'seqError']),
    pmds: new Set(['mode', 'reads', 'briggs', 'fragmentLength', 'polymorphismRate', 'defaultSeqError', 'pmdsThreshold']),
    contamination: new Set(['mode', 'discordantReads', 'totalReads', 'seqError', 'expectedDiscordantFreq', 'applicable']),
    authenticate: new Set(['mode', 'libraryTreatment', 'sex', 'briggsInput', 'briggsFit', 'pmdsReads', 'pmdsThreshold', 'xChrContamination', 'mtDnaContamination']),
  },
});

export async function executeV310McpTool(name: string, rawArgs: unknown): Promise<unknown> {
  const args = validateModeArgs(name, rawArgs, V310_ALLOWED_BY_MODE);

  if (name === 'ohge_herv_k_phylogeny') {
    const mod = await import('../hervKPhylogeny.js');
    if (args.mode === 'catalogue') {
      return { summary: mod.HERV_K_CATALOGUE_SUMMARY, loci: mod.HERV_K_KEY_LOCI, citations: Object.values(mod.HERV_K_PHYLOGENY_CITATIONS) };
    }
    if (args.mode === 'age') return mod.estimateLtrInsertionAge(args as unknown as Parameters<typeof mod.estimateLtrInsertionAge>[0]);
    if (args.mode === 'excision') return mod.simulateSoloLtrExcisionTrajectory(args as unknown as Parameters<typeof mod.simulateSoloLtrExcisionTrajectory>[0]);
    if (args.mode === 'hwe') return mod.evaluateThreeStateHwe(args as unknown as Parameters<typeof mod.evaluateThreeStateHwe>[0]);
  }

  if (name === 'ohge_imputation_bias_lab') {
    const mod = await import('../imputationBiasLab.js');
    if (args.mode === 'evaluate') return mod.evaluateImputationBias(args as unknown as Parameters<typeof mod.evaluateImputationBias>[0]);
    if (args.mode === 'compare') return mod.compareGlimpse2VsQuilt2(args as unknown as Parameters<typeof mod.compareGlimpse2VsQuilt2>[0]);
    if (args.mode === 'curve') {
      return mod.buildCoverageCliffCurve(
        (args.macroRegion ?? 'europe') as Parameters<typeof mod.buildCoverageCliffCurve>[0],
        (args.maf ?? 0.05) as number,
        (args.method ?? 'glimpse2') as Parameters<typeof mod.buildCoverageCliffCurve>[2],
      );
    }
    if (args.mode === 'parse_tsv') return mod.parseImputationQcTsv(args.tsvText as string);
  }

  if (name === 'ohge_multi_ancestry_finemap') {
    const mod = await import('../multiAncestryFinemap.js');
    if (args.mode === 'presets') {
      return {
        presets: mod.EVOLUTIONARY_FINEMAP_PRESETS.map(p => ({ id: p.id, locus: p.locus, summary: p.summary })),
        citations: Object.values(mod.MULTI_ANCESTRY_FINEMAP_CITATIONS),
      };
    }
    if (args.mode === 'preset') {
      const p = mod.EVOLUTIONARY_FINEMAP_PRESETS.find(x => x.id === args.presetId);
      if (!p) throw new Error(`Unknown presetId "${String(args.presetId)}"`);
      return mod.runMultiAncestryFinemap(p.input);
    }
    if (args.mode === 'run') return mod.runMultiAncestryFinemap(args.input as Parameters<typeof mod.runMultiAncestryFinemap>[0]);
  }

  if (name === 'ohge_radiocarbon_reservoir_bayes') {
    const mod = await import('../radiocarbonReservoirBayes.js');
    if (args.mode === 'calibrate') return mod.calibrateRadiocarbonDate(args as unknown as Parameters<typeof mod.calibrateRadiocarbonDate>[0]);
    if (args.mode === 'trophic') return mod.estimateDietaryMarineFraction(args as unknown as Parameters<typeof mod.estimateDietaryMarineFraction>[0]);
    if (args.mode === 'chain') return mod.calibrateOrderedStratigraphicChain(args.strata as Parameters<typeof mod.calibrateOrderedStratigraphicChain>[0]);
  }

  if (name === 'ohge_track_b_procrustes') {
    const mod = await import('../trackBProcrustes.js');
    if (args.mode === 'info') {
      return { constants: mod.TRACK_B_PROCRUSTES_CONSTANTS, citations: Object.values(mod.TRACK_B_PROCRUSTES_CITATIONS) };
    }
    if (args.mode === 'cv') {
      return mod.crossValidateTrackBProcrustes(
        args.anchors as Parameters<typeof mod.crossValidateTrackBProcrustes>[0],
        { folds: args.folds as number | undefined, allowScaling: args.allowScaling as boolean | undefined },
      );
    }
  }

  throw new Error(`Unknown v3.1.0 MCP tool "${name}"`);
}

export async function executeV320McpTool(name: string, rawArgs: unknown): Promise<unknown> {
  const args = validateModeArgs(name, rawArgs, V320_ALLOWED_BY_MODE);

  if (name === 'ohge_centromere_hor_dynamics') {
    const m = await import('../centromereHorDynamics.js');
    return args.mode === 'mutability'
      ? m.evaluateCompartmentMutability(args as unknown as Parameters<typeof m.evaluateCompartmentMutability>[0])
      : args.mode === 'parental'
        ? m.evaluateParentalAgeDnmSplit(args as unknown as Parameters<typeof m.evaluateParentalAgeDnmSplit>[0])
        : args.mode === 'diffusion'
          ? m.evaluateHorArrayDiffusion(args as unknown as Parameters<typeof m.evaluateHorArrayDiffusion>[0])
          : m.exactPoissonCi95(args.lambda as number);
  }
  if (name === 'ohge_xpar_dosage_evolution') {
    const m = await import('../xparDosageEvolution.js');
    return args.mode === 'sex_ratio'
      ? m.computeSexRatioNeXToNeA(args as unknown as Parameters<typeof m.computeSexRatioNeXToNeA>[0])
      : args.mode === 'xci'
        ? m.evaluateXciDosageVariance(args as unknown as Parameters<typeof m.evaluateXciDosageVariance>[0])
        : args.mode === 'epar'
          ? m.evaluateEparCrossoverShift(args as unknown as Parameters<typeof m.evaluateEparCrossoverShift>[0])
          : { constants: m.XPAR_DOSAGE_CONSTANTS, presets: m.XPAR_NEUTRAL_PRESETS, origins: m.EPAR_Y_HAPLOGROUP_ORIGINS, citations: Object.values(m.XPAR_DOSAGE_CITATIONS) };
  }
  if (name === 'ohge_mitonuclear_disequilibrium') {
    const m = await import('../mitonuclearDisequilibrium.js');
    return args.mode === 'tau'
      ? m.evaluateMitonuclearTau(args as unknown as Parameters<typeof m.evaluateMitonuclearTau>[0])
      : m.evaluateAdmixedSexBiasedDiscordance(args as unknown as Parameters<typeof m.evaluateAdmixedSexBiasedDiscordance>[0]);
  }
  if (name === 'ohge_roh_endogamy_lab') {
    const m = await import('../rohEndogamyLab.js');
    return args.mode === 'spectrum'
      ? m.computeExpectedRohSpectrum(args as unknown as Parameters<typeof m.computeExpectedRohSpectrum>[0])
      : args.mode === 'deconvolve'
        ? m.deconvolveRohSpectrum(args as unknown as Parameters<typeof m.deconvolveRohSpectrum>[0])
        : m.summarizeRohIdeogram(args as unknown as Parameters<typeof m.summarizeRohIdeogram>[0]);
  }
  if (name === 'ohge_pca_missingness_lab') {
    const m = await import('../pcaMissingnessLab.js');
    return args.mode === 'benchmarks'
      ? { constants: m.PCA_MISSINGNESS_CONSTANTS, benchmarks: m.AADR_TABLE1_PCA_BENCHMARKS, citations: Object.values(m.PCA_MISSINGNESS_CITATIONS) }
      : args.mode === 'expected'
        ? m.computeExpectedPcaMissingness(args as unknown as Parameters<typeof m.computeExpectedPcaMissingness>[0])
        : m.computeExactPcaMissingness(args as unknown as Parameters<typeof m.computeExactPcaMissingness>[0]);
  }
  if (name === 'ohge_qpadm_fdr_ssl_auditor') {
    const m = await import('../qpadmFdrSslAuditor.js');
    return args.mode === 'fdr'
      ? m.evaluateQpAdmRotatingFdr(args as unknown as Parameters<typeof m.evaluateQpAdmRotatingFdr>[0])
      : args.mode === 'box2'
        ? m.evaluateBox2SpatialOptimality(args as unknown as Parameters<typeof m.evaluateBox2SpatialOptimality>[0])
        : args.mode === 'propagate'
          ? m.propagateQpAdmResidualCovariance(args as unknown as Parameters<typeof m.propagateQpAdmResidualCovariance>[0])
          : m.simulateHexagonalSslCoancestry(args as unknown as Parameters<typeof m.simulateHexagonalSslCoancestry>[0]);
  }
  throw new Error(`Unknown v3.2.0 MCP tool "${name}"`);
}

export async function executeV330McpTool(name: string, rawArgs: unknown): Promise<unknown> {
  const args = validateModeArgs(name, rawArgs, V330_ALLOWED_BY_MODE);

  if (name === 'ohge_structured_coalescent_iicr') {
    const m = await import('../structuredCoalescentIicr.js');
    return args.mode === 'ctmc'
      ? m.evaluateCobraaCtmc(args as unknown as Parameters<typeof m.evaluateCobraaCtmc>[0])
      : args.mode === 'iicr'
        ? m.evaluateCobraaIicrAt(args as unknown as Parameters<typeof m.evaluateCobraaIicrAt>[0], args.timeGenerations as number)
        : m.evaluateSmcPrimeStructuredLrt(args as unknown as Parameters<typeof m.evaluateSmcPrimeStructuredLrt>[0]);
  }
  if (name === 'ohge_adna_capture_bias') {
    const m = await import('../adnaCaptureBias.js');
    return args.mode === 'skew'
      ? m.decomposeCaptureF4Skew(args as unknown as Parameters<typeof m.decomposeCaptureF4Skew>[0])
      : args.mode === 'vif'
        ? m.computeCrossPanelPoolingVif(args as unknown as Parameters<typeof m.computeCrossPanelPoolingVif>[0])
        : args.mode === 'hopping'
          ? m.evaluateIndexHoppingAdvisory(args as unknown as Parameters<typeof m.evaluateIndexHoppingAdvisory>[0])
          : args.mode === 'yield'
            ? m.evaluateLanderWatermanYield(args as unknown as Parameters<typeof m.evaluateLanderWatermanYield>[0])
            : { constants: m.ADNA_CAPTURE_BIAS_CONSTANTS, panels: m.CAPTURE_PANEL_DESCRIPTORS, guard: m.ADNA_CAPTURE_BIAS_GUARD, citations: Object.values(m.ADNA_CAPTURE_BIAS_CITATIONS) };
  }
  if (name === 'ohge_adna_pmd_authentication') {
    const m = await import('../adnaPmdAuthentication.js');
    return args.mode === 'briggs'
      ? m.fitBriggsDeaminationModel(args as unknown as Parameters<typeof m.fitBriggsDeaminationModel>[0])
      : args.mode === 'pmds'
        ? m.scoreReadsPmdsBatch(args.reads as Parameters<typeof m.scoreReadsPmdsBatch>[0], args as unknown as Parameters<typeof m.scoreReadsPmdsBatch>[1])
        : args.mode === 'contamination'
          ? m.estimateDiscordanceContamination(
            args as unknown as Parameters<typeof m.estimateDiscordanceContamination>[0],
            args.applicable === undefined ? true : (args.applicable as boolean),
          )
          : m.authenticateAncientSample(args as unknown as Parameters<typeof m.authenticateAncientSample>[0]);
  }
  throw new Error(`Unknown v3.3.0 MCP tool "${name}"`);
}

export async function executeFrontierMcpTool(name: string, rawArgs: unknown): Promise<unknown> {
  if (isV310Tool(name)) return executeV310McpTool(name, rawArgs);
  if (isV320Tool(name)) return executeV320McpTool(name, rawArgs);
  if (isV330Tool(name)) return executeV330McpTool(name, rawArgs);
  if (isV5McpTool(name)) return executeV5McpTool(name, rawArgs, validateModeArgs);
  throw new Error(`Unknown frontier MCP tool "${name}"`);
}
