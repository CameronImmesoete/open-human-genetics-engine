/**
 * Shared pure-TypeScript Studio #45 Wave 1 (v4.12.0+ / V5) CLI and MCP tool registry.
 * Hooked directly into `src/agent/{cli,mcp}FrontierRouter.ts` so every new frontier module
 * adds ZERO LOC to `bin/`. Zero runtime dependencies and zero `node:*` imports.
 */

import type { CliErrorCtor } from './agent/cliRegistry.js';
import { utf8ByteLength } from './agent/sharedEnums.js';

export interface V5McpToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export type V5ModeAllowlistMap = Readonly<Record<string, Readonly<Record<string, ReadonlySet<string>>>>>;

export interface V5CliDispatchResult {
  readonly data: unknown;
  readonly text: string;
}

export type V5CliFlags = Record<string, string | boolean | undefined>;
export type V5CliHandler = (flags: V5CliFlags, CliError: CliErrorCtor) => Promise<V5CliDispatchResult>;

const MAX_V5_JSON_BYTES = 262_144;
const FORBIDDEN_V5_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const mkV5Schema = (modes: readonly string[], props: Record<string, unknown>): Record<string, unknown> => ({
  type: 'object',
  additionalProperties: false,
  required: ['mode'],
  properties: { mode: { type: 'string', enum: [...modes] }, ...props },
});

const N = Object.freeze({ type: 'number' });
const I = Object.freeze({ type: 'integer' });
const A = Object.freeze({ type: 'array' });
const S = Object.freeze({ type: 'string' });

function assertSafeV5Json(val: unknown, label: string, CliError: CliErrorCtor, depth = 0): void {
  if (depth > 24) throw new CliError(`Flag "--${label}" exceeds JSON nesting depth limit.`, 'INVALID_ARGUMENT');
  if (val === null || typeof val !== 'object') return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertSafeV5Json(val[i], label, CliError, depth + 1);
    return;
  }
  const rec = val as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(rec)) {
    if (FORBIDDEN_V5_KEYS.has(k)) throw new CliError(`Forbidden key "${k}" in --${label}.`, 'INVALID_ARGUMENT');
    assertSafeV5Json(rec[k], label, CliError, depth + 1);
  }
}

function parseV5JsonFlag(raw: unknown, flag: string, CliError: CliErrorCtor): unknown {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new CliError(`Missing or empty --${flag}.`, 'INVALID_ARGUMENT');
  }
  if (utf8ByteLength(raw) > MAX_V5_JSON_BYTES) {
    throw new CliError(`Flag "--${flag}" exceeds ${MAX_V5_JSON_BYTES} B cap.`, 'INVALID_ARGUMENT');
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
  assertSafeV5Json(parsed, flag, CliError);
  return parsed;
}

export const V5_CLI_COMMAND_NAMES: readonly string[] = Object.freeze([
  'diem-genome-polarization',
  'pbwt-haplotype-index',
  'associative-overdominance-falsifier',
  'personalized-pangenome-sampler',
  'biocompute-bco',
  'croissant-rai',
  'adna-metagenomic-auth',
  'pathogen-virulence-attenuation',
]);

export const V5_CLI_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'diem-genome-polarization': new Set(['mode', 'input-json']),
  'pbwt-haplotype-index': new Set(['mode', 'input-json']),
  'associative-overdominance-falsifier': new Set(['mode', 'input-json']),
  'personalized-pangenome-sampler': new Set(['mode', 'input-json']),
  'biocompute-bco': new Set(['mode', 'input-json']),
  'croissant-rai': new Set(['mode', 'input-json']),
  'adna-metagenomic-auth': new Set(['mode', 'input-json']),
  'pathogen-virulence-attenuation': new Set(['mode', 'input-json']),
});

export const V5_CLI_HELP_LINES: readonly string[] = Object.freeze([
  '  diem-genome-polarization          Lazy Setter 2026 reference-free EM genome polarization (diem) & exact M(eps)^-1 SFS unfolding audit (--mode info|polarize|sfs-forward|sfs-invert --input-json <json>)',
  '  pbwt-haplotype-index              Lazy bit-packed O(M*N) PBWT L-long & Durbin Alg 5 set-maximal matcher + seeded RaPID2 error-tolerant IBD (--mode info|long-matches|set-maximal|rapid2-ibd --input-json <json>)',
  '  associative-overdominance-falsifier Lazy BGS->AOD sign-flip classifier, exact 2-locus repulsion POD solver, & balancing-selection falsifier (--mode info|regime|pod|scorecard --input-json <json>)',
  '  personalized-pangenome-sampler    Lazy BigInt canonical k-mer (k<=31) diploid Viterbi (K=2, H<=64), greedy K<=32 subpanel sampler, & PanMixer benchmark Pareto auditor (--mode info|viterbi|greedy|panmixer --input-json <json>)',
  '  biocompute-bco                    Lazy IEEE 2791-2020 BioCompute Object (BCO v1.4.2) compiler, RFC 8785 JCS SHA-256 etag verifier, & non-clinical overclaim guard (--mode info|compile|validate|check-overclaim --input-json <json>)',
  '  croissant-rai                     Lazy MLCommons Croissant v1.0 + RAI v1.0 JSON-LD 1.1 OpenPCA-25 shard catalog exporter, SHA-256 file hasher, & offline structural validator (--mode info|compile|validate|hash-file --input-json <json>)',
  '  adna-metagenomic-auth             Lazy Bamdam LCA k-mer duplicity, expm1 Lander-Waterman breadth uniformity, & Guinet 2026 ANI divergence-adjusted aDNA damage authenticator (--mode info|duplicity|breadth|damage|authenticate --input-json <json>)',
  '  pathogen-virulence-attenuation    Lazy bounded RK4 two-strain pPCP1 pla depletion SIR-D ODE, exact invasion eigenvalue lambda_inv, & LNBA vs First/Second Pandemic sensitivity presets (--mode info|invasion|simulate|preset --input-json <json>)',
]);

export const V5_CLI_HANDLERS: Readonly<Record<string, V5CliHandler>> = Object.freeze({
  'diem-genome-polarization': async (flags, CliError) => {
    const mod = await import('./diemGenomePolarization.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = {
        constants: mod.DIEM_POLARIZATION_CONSTANTS,
        guard: mod.DIEM_POLARIZATION_GUARD,
        citations: Object.values(mod.DIEM_POLARIZATION_CITATIONS),
      };
      return { data, text: `diem polarization & M(eps)^-1 SFS auditor (max N=${data.constants.maxIndividuals}, L=${data.constants.maxMarkers})` };
    }
    if (mode !== 'polarize' && mode !== 'sfs-forward' && mode !== 'sfs-invert') {
      throw new CliError(`Invalid mode "${mode}" for diem-genome-polarization`, 'INVALID_ARGUMENT');
    }
    const payload = parseV5JsonFlag(flags['input-json'], 'input-json', CliError);
    if (mode === 'polarize') {
      const d = mod.polarizeGenomeDiem(payload as Parameters<typeof mod.polarizeGenomeDiem>[0]);
      return { data: d, text: `diem EM (${d.individualCount}x${d.markerCount}): converged=${d.converged}, iter=${d.iterations}, LL=${d.finalLogLikelihood.toFixed(4)}` };
    }
    if (mode === 'sfs-forward') {
      const d = mod.applyAncestralMisidentification(payload as Parameters<typeof mod.applyAncestralMisidentification>[0]);
      return { data: d, text: `M(eps=${d.epsilon}) forward SFS (n=${d.sampleSizeN}, mass=${d.totalMass.toFixed(2)})` };
    }
    const d = mod.invertMisidentifiedSfs(payload as Parameters<typeof mod.invertMisidentifiedSfs>[0]);
    return { data: d, text: `M(eps=${d.epsilon})^-1 SFS (kappa=${d.conditionNumber.toFixed(3)}, warn=${d.illConditionedWarning})` };
  },
  'pbwt-haplotype-index': async (flags, CliError) => {
    const mod = await import('./pbwtHaplotypeIndex.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.PBWT_HAP_INDEX_CONSTANTS, guard: mod.PBWT_HAP_INDEX_GUARD, citations: Object.values(mod.PBWT_HAP_INDEX_CITATIONS) };
      return { data, text: `PBWT/RaPID2 haplotype index (max M=${data.constants.maxHaplotypes}, N=${data.constants.maxSites})` };
    }
    if (mode !== 'long-matches' && mode !== 'set-maximal' && mode !== 'rapid2-ibd') {
      throw new CliError(`Invalid mode "${mode}" for pbwt-haplotype-index`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError) as Record<string, unknown>;
    const idx = mod.buildPbwtIndex(p as unknown as Parameters<typeof mod.buildPbwtIndex>[0]);
    if (mode === 'long-matches') {
      const d = mod.findPbwtLongMatches(idx, p as unknown as Parameters<typeof mod.findPbwtLongMatches>[1]);
      return { data: d, text: `PBWT L-long matches (L=${d.minLengthSites}): ${d.matchCount}` };
    }
    if (mode === 'set-maximal') {
      const d = mod.queryPbwtSetMaximal(idx, p as unknown as Parameters<typeof mod.queryPbwtSetMaximal>[1]);
      return { data: d, text: `PBWT Alg 5 set-maximal matches: ${d.matchCount}` };
    }
    const d = mod.detectRapid2Ibd(idx, p as unknown as Parameters<typeof mod.detectRapid2Ibd>[1]);
    return { data: d, text: `RaPID2 IBD segments (>=${d.minLengthCm} cM): ${d.segments.length} (FP bound=${d.analyticalFalsePositiveBound.toExponential(2)})` };
  },
  'associative-overdominance-falsifier': async (flags, CliError) => {
    const mod = await import('./associativeOverdominanceFalsifier.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.AOD_FALSIFIER_CONSTANTS, guard: mod.AOD_FALSIFIER_GUARD, citations: Object.values(mod.AOD_FALSIFIER_CITATIONS) };
      return { data, text: 'AOD/POD vs balancing-selection falsifier (general BGS/F_ST carved out)' };
    }
    if (mode !== 'regime' && mode !== 'pod' && mode !== 'scorecard') {
      throw new CliError(`Invalid mode "${mode}" for associative-overdominance-falsifier`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError);
    if (mode === 'regime') {
      const d = mod.classifyBgsToAodRegime(p as Parameters<typeof mod.classifyBgsToAodRegime>[0]);
      return { data: d, text: `BGS->AOD regime=${d.regime} (B_eff=${d.bEff.toFixed(4)}, HRI_warn=${d.intermediateHriUncertaintyBand})` };
    }
    if (mode === 'pod') {
      const d = mod.solveTwoLocusPod(p as Parameters<typeof mod.solveTwoLocusPod>[0]);
      return { data: d, text: `2-locus POD: persists=${d.polymorphismPersists}, r_crit=${d.criticalRecombinationRCrit.toFixed(5)}, p_final=${d.finalFreqAb.toFixed(4)}` };
    }
    const d = mod.scoreBalancingSelectionFalsifier(p as Parameters<typeof mod.scoreBalancingSelectionFalsifier>[0]);
    return { data: d, text: `Falsifier verdict=${d.verdict} (AOD=${d.aodPodArtifactScore}, Bal=${d.trueBalancingSupportScore})` };
  },
  'personalized-pangenome-sampler': async (flags, CliError) => {
    const mod = await import('./personalizedPangenomeSampler.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.PANGENOME_SAMPLER_CONSTANTS, guard: mod.PANGENOME_SAMPLER_GUARD, citations: Object.values(mod.PANGENOME_SAMPLER_CITATIONS) };
      return { data, text: `Personalized pangenome sampler & PanMixer auditor (k<=${data.constants.maxKmerLength}, Viterbi H<=${data.constants.maxViterbiHaplotypes}, greedy K<=${data.constants.maxGreedyK})` };
    }
    if (mode !== 'viterbi' && mode !== 'greedy' && mode !== 'panmixer') {
      throw new CliError(`Invalid mode "${mode}" for personalized-pangenome-sampler`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError);
    if (mode === 'viterbi') {
      const d = mod.decodeDiploidMosaicViterbi(p as Parameters<typeof mod.decodeDiploidMosaicViterbi>[0]);
      return { data: d, text: `Diploid Viterbi (${d.model}): switches=${d.totalSwitches}, LL=${d.totalLogLikelihood.toFixed(4)}` };
    }
    if (mode === 'greedy') {
      const d = mod.samplePersonalizedSubpanel(p as Parameters<typeof mod.samplePersonalizedSubpanel>[0]);
      return { data: d, text: `Greedy subpanel (targetK=${d.targetK}): optimalK=${d.optimalK}` };
    }
    const d = mod.auditPanMixerPrivacy(p as Parameters<typeof mod.auditPanMixerPrivacy>[0]);
    return { data: d, text: `PanMixer benchmark audit (${d.paretoCurve.length} budgets)` };
  },
  'biocompute-bco': async (flags, CliError) => {
    const mod = await import('./biocomputeBco.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.BIOCOMPUTE_BCO_CONSTANTS, guard: mod.BIOCOMPUTE_BCO_GUARD, citations: Object.values(mod.BIOCOMPUTE_BCO_CITATIONS) };
      return { data, text: `IEEE 2791-2020 BioCompute Object (BCO v${data.constants.bcoSchemaVersion}) compiler & validator` };
    }
    if (mode !== 'compile' && mode !== 'validate' && mode !== 'check-overclaim') {
      throw new CliError(`Invalid mode "${mode}" for biocompute-bco`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError) as Record<string, unknown>;
    if (mode === 'compile') {
      const d = mod.compileBioComputeBco(p as unknown as Parameters<typeof mod.compileBioComputeBco>[0]);
      return { data: d, text: `Compiled BCO v1.4.2 etag=${d.etag.slice(0, 12)}...` };
    }
    if (mode === 'validate') {
      const d = mod.validateBioComputeBco(p && typeof p === 'object' && !Array.isArray(p) && Object.hasOwn(p, 'bco') ? p.bco : p);
      return { data: d, text: `BCO v1.4.2 valid=${d.valid}, etag=${d.verifiedEtag}, errors=${d.errors.length}` };
    }
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.text !== 'string') {
      throw new CliError('biocompute-bco --mode check-overclaim requires a JSON object with string "text".', 'INVALID_ARGUMENT');
    }
    mod.assertNoClinicalOverclaim(p.text);
    const data = Object.freeze({ ok: true, clinicalOverclaimDetected: false, guard: mod.BIOCOMPUTE_BCO_GUARD });
    return { data, text: 'No clinical/regulatory overclaim detected' };
  },
  'croissant-rai': async (flags, CliError) => {
    const mod = await import('./croissantRai.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.CROISSANT_RAI_CONSTANTS, guard: mod.CROISSANT_RAI_GUARD, citations: Object.values(mod.CROISSANT_RAI_CITATIONS) };
      return { data, text: `MLCommons Croissant v${data.guard.croissantSpecVersion} + RAI v${data.guard.raiSpecVersion} JSON-LD 1.1 exporter & validator` };
    }
    if (mode !== 'compile' && mode !== 'validate' && mode !== 'hash-file') {
      throw new CliError(`Invalid mode "${mode}" for croissant-rai`, 'INVALID_ARGUMENT');
    }
    const p = flags['input-json'] === undefined && mode === 'compile'
      ? {}
      : (parseV5JsonFlag(flags['input-json'], 'input-json', CliError) as Record<string, unknown>);
    if (mode === 'compile') {
      const d = mod.compileCroissantRaiDescriptor(p as Parameters<typeof mod.compileCroissantRaiDescriptor>[0]);
      return { data: d, text: `Compiled Croissant v1.0 + RAI (${d.summary.shardCount} shards, ${d.summary.foreignKeyCount} FKs, sha256=${d.descriptorSha256.slice(0, 12)}...)` };
    }
    if (mode === 'validate') {
      const doc = p && typeof p === 'object' && !Array.isArray(p) && Object.hasOwn(p, 'descriptor') ? p.descriptor : p;
      const hasSha = p && typeof p === 'object' && !Array.isArray(p) && Object.hasOwn(p, 'expectedSha256') && p.expectedSha256 !== undefined;
      const d = mod.validateCroissantRaiDescriptor(doc, hasSha ? { expectedSha256: p.expectedSha256 as string } : undefined);
      return { data: d, text: `Croissant v1.0 + RAI valid=${d.valid}, sha256=${d.verifiedSha256}, errors=${d.errors.length}` };
    }
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.utf8Content !== 'string') {
      throw new CliError('croissant-rai --mode hash-file requires a JSON object with string "utf8Content".', 'INVALID_ARGUMENT');
    }
    const sha256 = mod.computeFileObjectSha256(p.utf8Content);
    return { data: Object.freeze({ sha256, guard: mod.CROISSANT_RAI_GUARD }), text: `SHA-256: ${sha256}` };
  },
  'adna-metagenomic-auth': async (flags, CliError) => {
    const mod = await import('./adnaMetagenomicAuth.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.ADNA_METAGENOMIC_AUTH_CONSTANTS, guard: mod.ADNA_METAGENOMIC_AUTH_GUARD, citations: Object.values(mod.ADNA_METAGENOMIC_AUTH_CITATIONS) };
      return { data, text: 'Bamdam LCA k-mer duplicity, expm1 Lander-Waterman breadth, & Guinet 2026 ANI divergence-adjusted damage authenticator' };
    }
    if (mode !== 'duplicity' && mode !== 'breadth' && mode !== 'damage' && mode !== 'authenticate') {
      throw new CliError(`Invalid mode "${mode}" for adna-metagenomic-auth`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError);
    if (mode === 'duplicity') {
      const d = mod.scoreBamdamKmerDuplicity(p as Parameters<typeof mod.scoreBamdamKmerDuplicity>[0]);
      return { data: d, text: `Bamdam k-mer duplicity=${d.duplicity.toFixed(2)}x (${d.verdict})` };
    }
    if (mode === 'breadth') {
      const d = mod.scoreLanderWatermanBreadth(p as Parameters<typeof mod.scoreLanderWatermanBreadth>[0]);
      return { data: d, text: `Lander-Waterman breadth ratio=${d.breadthRatio.toFixed(3)} (${d.verdict})` };
    }
    if (mode === 'damage') {
      const d = mod.authenticateDivergenceAdjustedDamage(p as Parameters<typeof mod.authenticateDivergenceAdjustedDamage>[0]);
      return { data: d, text: `ANI-adjusted damage (${d.verdict}, confounded=${d.divergenceConfounded}, net5p=${d.netExcess5p.toFixed(4)}, net3p=${d.netExcess3p.toFixed(4)})` };
    }
    const d = mod.authenticateMetagenomicTaxon(p as Parameters<typeof mod.authenticateMetagenomicTaxon>[0]);
    return { data: d, text: `Metagenomic auth [${d.taxonLabel}]: ${d.overallVerdict} (${d.reasons.length} issue(s))` };
  },
  'pathogen-virulence-attenuation': async (flags, CliError) => {
    const mod = await import('./pathogenVirulenceAttenuation.js');
    const mode = String(flags.mode ?? 'info');
    if (mode === 'info') {
      const data = { constants: mod.PATHOGEN_ATTENUATION_CONSTANTS, guard: mod.PATHOGEN_ATTENUATION_GUARD, presets: Object.keys(mod.PATHOGEN_ATTENUATION_PRESETS), citations: Object.values(mod.PATHOGEN_ATTENUATION_CITATIONS) };
      return { data, text: `Pathogen virulence-attenuation RK4 SIR-D ODE & invasion eigenvalue simulator (presets: ${data.presets.join(', ')})` };
    }
    if (mode !== 'invasion' && mode !== 'simulate' && mode !== 'preset') {
      throw new CliError(`Invalid mode "${mode}" for pathogen-virulence-attenuation`, 'INVALID_ARGUMENT');
    }
    const p = parseV5JsonFlag(flags['input-json'], 'input-json', CliError) as Record<string, unknown>;
    if (mode === 'invasion') {
      const d = mod.computeInvasionEigenvalue(p as unknown as Parameters<typeof mod.computeInvasionEigenvalue>[0]);
      return { data: d, text: `Invasion lambda_inv=${d.lambdaInv.toFixed(5)} (canInvade=${d.canInvade}, c*=${d.optimalPlaCopyFraction.toFixed(3)})` };
    }
    if (mode === 'simulate') {
      const d = mod.simulateTwoStrainPlaOde(p as unknown as Parameters<typeof mod.simulateTwoStrainPlaOde>[0]);
      return { data: d, text: `RK4 SIR-D (${d.steps} steps): dominant=${d.dominantStrain}, massErr=${d.maxMassConservationError.toExponential(2)}` };
    }
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.presetId !== 'string') {
      throw new CliError('pathogen-virulence-attenuation --mode preset requires JSON object with string "presetId".', 'INVALID_ARGUMENT');
    }
    const d = mod.runAttenuationPreset(p.presetId as Parameters<typeof mod.runAttenuationPreset>[0]);
    return { data: d, text: `Preset ${d.preset.id}: lambda_inv=${d.invasion.lambdaInv.toFixed(5)}, dominant=${d.simulation.dominantStrain}` };
  },
});

export async function dispatchV5Cli(command: string, flags: V5CliFlags, CliError: CliErrorCtor): Promise<V5CliDispatchResult> {
  if (!Object.hasOwn(V5_CLI_HANDLERS, command)) {
    throw new CliError(`Unknown V5 command "${command}"`, 'UNKNOWN_COMMAND');
  }
  try {
    return await V5_CLI_HANDLERS[command](flags, CliError);
  } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError || err instanceof TypeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}

export const V5_MCP_TOOLS: readonly V5McpToolSpec[] = Object.freeze([
  {
    name: 'ohge_diem_genome_polarization',
    description:
      'Run clean-room Setter et al. (2026) reference-free EM genome polarization (diem) with Laplace/Dirichlet pseudocounts, explicit 1/2 ploidy vector, and canonical {0<->1} anchoring, plus exact ancestral-misidentification (epsilon) unfolded-SFS M(eps)^-1 inversion and condition-number/tail-inflation audit (Gamma-DFE and MK alpha excised; non-clinical).',
    inputSchema: mkV5Schema(['info', 'polarize', 'sfs_forward', 'sfs_invert'], {
      genotypes: A,
      individualIds: A,
      markerIds: A,
      ploidy: A,
      alphaPrior: N,
      maxIter: I,
      tol: N,
      anchorIndividualId: S,
      sfsTrue: A,
      sfsObserved: A,
      epsilon: N,
      highFreqTailFraction: N,
    }),
  },
  {
    name: 'ohge_pbwt_haplotype_index',
    description:
      'Run zero-COEP pure-ES2022 bit-packed Uint32Array O(M*N) PBWT L-long and Durbin Algorithm 5 out-of-panel set-maximal haplotype queries plus seeded RaPID2 random-projection error-tolerant IBD consensus with exact analytical binomial FP bounds (dynamic skiplist GBWT excised; non-clinical).',
    inputSchema: mkV5Schema(['info', 'long_matches', 'set_maximal', 'rapid2_ibd'], {
      haplotypes: A, haplotypeIds: A, positionsCm: A, context: S,
      minLengthSites: I, maxMatches: I, query: {},
      minLengthCm: N, numProjections: I, windowSites: I, consensusThreshold: I,
      genotypingErrorRate: N, seed: I, maxSegments: I,
    }),
  },
  {
    name: 'ohge_associative_overdominance_falsifier',
    description:
      'Classify structured-population recessive BGS->AOD sign-flip regimes (asymptotic diffusion approximation with intermediate HRI caution for 0.25<=Ne*s*h<=2.5; general BGS/island F_ST carved out), solve exact 2-locus repulsion POD recurrence & Jacobian stability (r_crit=s*(1-2h)/2), and score true balancing selection vs AOD/POD artifacts (non-clinical).',
    inputSchema: mkV5Schema(['info', 'regime', 'pod', 'scorecard'], {
      recombinationRateR: N, deleteriousMutationRateUd: N, selectionCoeffS: N, dominanceH: N,
      effectiveSizeNe: N, migrationRateM: N, initialFreqAb: N, generations: I,
      neutralExpectedHeterozygosity: N, piRatio: N, tajimasD: N, recombinationCmPerMb: N,
      deleteriousVariantDensityPerMb: N, genomeMeanDeleteriousDensityPerMb: N,
      rohetInflationRatio: N, transSpeciesPolymorphism: { type: 'boolean' },
    }),
  },
  {
    name: 'ohge_personalized_pangenome_sampler',
    description:
      'Run overflow-safe BigInt canonical k-mer (k<=31) Poisson/Negative-Binomial haplotype scoring with exact O(B*H^2) diploid mosaic Viterbi (K=2, H<=64), iterative greedy marginal-likelihood + switch/irrelevant-variant penalty subpanel sampling (K in [2,32], H<=512, B<=256), and PanMixer synthetic/benchmark privacy-vs-utility Pareto auditing (non-clinical).',
    inputSchema: mkV5Schema(['info', 'viterbi', 'greedy', 'panmixer'], {
      haplotypeIds: A, blocks: A, sampleKmerCounts: { type: 'object' },
      expectedCoverage: N, errorRate: N, switchPenalty: N, irrelevantVariantPenalty: N,
      model: S, dispersionR: N, targetK: I, obfuscationBudgets: A,
      syntheticOrBenchmarkPanelsOnly: { type: 'boolean' },
    }),
  },
  {
    name: 'ohge_biocompute_bco',
    description:
      'Compile and offline-validate IEEE 2791-2020 BioCompute Objects (BCO v1.4.2) composed directly over src/provenance.ts with RFC 8785 JCS SHA-256 etags (src/ohgeCrypto.ts), error_domain/parametric_domain/usability_domain emission, and fail-closed assertNoClinicalOverclaim (non-clinical).',
    inputSchema: mkV5Schema(['info', 'compile', 'validate', 'check_overclaim'], {
      envelope: { type: 'object' }, provenanceOptions: { type: 'object' }, objectId: S,
      name: S, version: S, usabilityStatements: A, contributors: A, keywords: A,
      pipelineSteps: A, empiricalError: { type: 'object' }, algorithmicError: { type: 'object' },
      bco: { type: 'object' }, text: S,
    }),
  },
  {
    name: 'ohge_croissant_rai',
    description:
      'Compile OHGE OpenPCA-25 M89 shard catalogs into W3C JSON-LD 1.1 MLCommons Croissant v1.0 + RAI v1.0 descriptors (cr:FileObject SHA-256 via src/ohgeCrypto.ts, linked cr:RecordSet tables, typed cr:Field schemas, foreign keys, manifest-derived & caller-supplied rai:dataBiases) and offline-validate descriptors (non-clinical).',
    inputSchema: mkV5Schema(['info', 'compile', 'validate', 'hash_file'], {
      name: S, description: S, url: S, version: S, datePublished: S, baseUrl: S,
      epochs: A, worldScopes: A, tracks: A, maxShards: I,
      dataBiases: A, dataLimitations: A, dataUseCases: A, extraFiles: A,
      descriptor: { type: 'object' }, expectedSha256: S, utf8Content: S,
    }),
  },
  {
    name: 'ohge_adna_metagenomic_auth',
    description:
      'Authenticate post-mapping ancient metagenomic taxa combining Bamdam LCA k-mer duplicity (total/unique >= 1.0) and expm1-stabilized Lander-Waterman breadth uniformity (De Sanctis et al. 2025) with Guinet et al. (2026) ANI reference-divergence background subtraction for terminal 5p C->T and 3p G->A damage (non-clinical).',
    inputSchema: mkV5Schema(['info', 'duplicity', 'breadth', 'damage', 'authenticate'], {
      totalKmers: I, uniqueKmers: I, readCount: I, meanReadLengthBp: N, kmerSize: I,
      duplicityWarnThreshold: N, duplicityFailThreshold: N,
      genomeLengthBp: I, alignedBasesBp: N, coveredBasesBp: N, observedBreadth: N,
      uniformityPassMin: N, uniformityWarnMin: N,
      aniPercent: N, terminal5pCT: { type: 'object' }, terminal3pGA: { type: 'object' },
      interiorCT: { type: 'object' }, interiorGA: { type: 'object' },
      tiTvRatioKappa: N, udgTreatment: S, minExcessDamage: N, minZScore: N,
      taxonLabel: S, duplicity: { type: 'object' }, breadth: { type: 'object' }, damage: { type: 'object' },
    }),
  },
  {
    name: 'ohge_pathogen_virulence_attenuation',
    description:
      'Run illustrative educational bounded-RK4 coupled two-strain SIR-D virulence-transmission ODE parameterized by pPCP1 pla copy-number depletion with mass-conserving quasi-extinction cutoff, exact invasion eigenvalue lambda_inv, and LNBA pre-bubonic vs First/Second Pandemic sensitivity presets (Sidhu et al. 2025; Sun et al. 2026; strictly non-clinical and non-biosecurity).',
    inputSchema: mkV5Schema(['info', 'invasion', 'simulate', 'preset'], {
      residentPlaCopyFraction: N, invaderPlaCopyFraction: N, susceptibleFractionSStar: N,
      strain1PlaCopyFraction: N, strain2PlaCopyFraction: N, tradeOff: { type: 'object' },
      initialI1: N, initialI2: N, initialR: N, initialD: N,
      quasiExtinctionEps: N, dt: N, steps: I, recordStride: I, presetId: S,
    }),
  },
]);

export const V5_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze(
  V5_MCP_TOOLS.map(t => Object.freeze([`g25_${t.name.slice(5)}`, t.name] as const)),
);

const V5_TOOL_NAMES = new Set(V5_MCP_TOOLS.map(t => t.name));
export const isV5McpTool = (name: string): boolean => V5_TOOL_NAMES.has(name);

export const V5_ALLOWED_BY_MODE: V5ModeAllowlistMap = Object.freeze({
  ohge_diem_genome_polarization: {
    info: new Set(['mode']),
    polarize: new Set(['mode', 'genotypes', 'individualIds', 'markerIds', 'ploidy', 'alphaPrior', 'maxIter', 'tol', 'anchorIndividualId']),
    sfs_forward: new Set(['mode', 'sfsTrue', 'epsilon']),
    sfs_invert: new Set(['mode', 'sfsObserved', 'epsilon', 'highFreqTailFraction']),
  },
  ohge_pbwt_haplotype_index: {
    info: new Set(['mode']),
    long_matches: new Set(['mode', 'haplotypes', 'haplotypeIds', 'positionsCm', 'context', 'minLengthSites', 'maxMatches']),
    set_maximal: new Set(['mode', 'haplotypes', 'haplotypeIds', 'positionsCm', 'context', 'query', 'minLengthSites']),
    rapid2_ibd: new Set(['mode', 'haplotypes', 'haplotypeIds', 'positionsCm', 'context', 'minLengthCm', 'numProjections', 'windowSites', 'consensusThreshold', 'genotypingErrorRate', 'seed', 'maxSegments']),
  },
  ohge_associative_overdominance_falsifier: {
    info: new Set(['mode']),
    regime: new Set(['mode', 'recombinationRateR', 'deleteriousMutationRateUd', 'selectionCoeffS', 'dominanceH', 'effectiveSizeNe', 'migrationRateM']),
    pod: new Set(['mode', 'selectionCoeffS', 'dominanceH', 'recombinationRateR', 'initialFreqAb', 'generations', 'neutralExpectedHeterozygosity']),
    scorecard: new Set(['mode', 'piRatio', 'tajimasD', 'recombinationCmPerMb', 'deleteriousVariantDensityPerMb', 'genomeMeanDeleteriousDensityPerMb', 'rohetInflationRatio', 'transSpeciesPolymorphism']),
  },
  ohge_personalized_pangenome_sampler: {
    info: new Set(['mode']),
    viterbi: new Set(['mode', 'haplotypeIds', 'blocks', 'sampleKmerCounts', 'expectedCoverage', 'errorRate', 'switchPenalty', 'model', 'dispersionR']),
    greedy: new Set(['mode', 'haplotypeIds', 'blocks', 'sampleKmerCounts', 'targetK', 'expectedCoverage', 'errorRate', 'switchPenalty', 'irrelevantVariantPenalty', 'model', 'dispersionR']),
    panmixer: new Set(['mode', 'haplotypeIds', 'blocks', 'obfuscationBudgets', 'syntheticOrBenchmarkPanelsOnly']),
  },
  ohge_biocompute_bco: {
    info: new Set(['mode']),
    compile: new Set(['mode', 'envelope', 'provenanceOptions', 'objectId', 'name', 'version', 'usabilityStatements', 'contributors', 'keywords', 'pipelineSteps', 'empiricalError', 'algorithmicError']),
    validate: new Set(['mode', 'bco']),
    check_overclaim: new Set(['mode', 'text']),
  },
  ohge_croissant_rai: {
    info: new Set(['mode']),
    compile: new Set(['mode', 'name', 'description', 'url', 'version', 'datePublished', 'baseUrl', 'epochs', 'worldScopes', 'tracks', 'maxShards', 'dataBiases', 'dataLimitations', 'dataUseCases', 'extraFiles']),
    validate: new Set(['mode', 'descriptor', 'expectedSha256']),
    hash_file: new Set(['mode', 'utf8Content']),
  },
  ohge_adna_metagenomic_auth: {
    info: new Set(['mode']),
    duplicity: new Set(['mode', 'totalKmers', 'uniqueKmers', 'readCount', 'meanReadLengthBp', 'kmerSize', 'duplicityWarnThreshold', 'duplicityFailThreshold']),
    breadth: new Set(['mode', 'genomeLengthBp', 'alignedBasesBp', 'coveredBasesBp', 'observedBreadth', 'uniformityPassMin', 'uniformityWarnMin']),
    damage: new Set(['mode', 'aniPercent', 'terminal5pCT', 'terminal3pGA', 'interiorCT', 'interiorGA', 'tiTvRatioKappa', 'udgTreatment', 'minExcessDamage', 'minZScore']),
    authenticate: new Set(['mode', 'taxonLabel', 'duplicity', 'breadth', 'damage']),
  },
  ohge_pathogen_virulence_attenuation: {
    info: new Set(['mode']),
    invasion: new Set(['mode', 'residentPlaCopyFraction', 'invaderPlaCopyFraction', 'tradeOff', 'susceptibleFractionSStar']),
    simulate: new Set(['mode', 'strain1PlaCopyFraction', 'strain2PlaCopyFraction', 'tradeOff', 'initialI1', 'initialI2', 'initialR', 'initialD', 'quasiExtinctionEps', 'dt', 'steps', 'recordStride']),
    preset: new Set(['mode', 'presetId']),
  },
});

export async function executeV5McpTool(
  name: string,
  rawArgs: unknown,
  validateArgs: (toolName: string, args: unknown, allowed: V5ModeAllowlistMap) => Record<string, unknown>,
): Promise<unknown> {
  const args = validateArgs(name, rawArgs, V5_ALLOWED_BY_MODE);
  if (name === 'ohge_diem_genome_polarization') {
    const mod = await import('./diemGenomePolarization.js');
    if (args.mode === 'info') {
      return {
        constants: mod.DIEM_POLARIZATION_CONSTANTS,
        guard: mod.DIEM_POLARIZATION_GUARD,
        citations: Object.values(mod.DIEM_POLARIZATION_CITATIONS),
      };
    }
    if (args.mode === 'polarize') {
      return mod.polarizeGenomeDiem(args as unknown as Parameters<typeof mod.polarizeGenomeDiem>[0]);
    }
    if (args.mode === 'sfs_forward') {
      return mod.applyAncestralMisidentification(args as unknown as Parameters<typeof mod.applyAncestralMisidentification>[0]);
    }
    if (args.mode === 'sfs_invert') {
      return mod.invertMisidentifiedSfs(args as unknown as Parameters<typeof mod.invertMisidentifiedSfs>[0]);
    }
  }
  if (name === 'ohge_pbwt_haplotype_index') {
    const mod = await import('./pbwtHaplotypeIndex.js');
    if (args.mode === 'info') {
      return { constants: mod.PBWT_HAP_INDEX_CONSTANTS, guard: mod.PBWT_HAP_INDEX_GUARD, citations: Object.values(mod.PBWT_HAP_INDEX_CITATIONS) };
    }
    const idx = mod.buildPbwtIndex(args as unknown as Parameters<typeof mod.buildPbwtIndex>[0]);
    if (args.mode === 'long_matches') return mod.findPbwtLongMatches(idx, args as unknown as Parameters<typeof mod.findPbwtLongMatches>[1]);
    if (args.mode === 'set_maximal') return mod.queryPbwtSetMaximal(idx, args as unknown as Parameters<typeof mod.queryPbwtSetMaximal>[1]);
    if (args.mode === 'rapid2_ibd') return mod.detectRapid2Ibd(idx, args as unknown as Parameters<typeof mod.detectRapid2Ibd>[1]);
  }
  if (name === 'ohge_associative_overdominance_falsifier') {
    const mod = await import('./associativeOverdominanceFalsifier.js');
    if (args.mode === 'info') return { constants: mod.AOD_FALSIFIER_CONSTANTS, guard: mod.AOD_FALSIFIER_GUARD, citations: Object.values(mod.AOD_FALSIFIER_CITATIONS) };
    if (args.mode === 'regime') return mod.classifyBgsToAodRegime(args as unknown as Parameters<typeof mod.classifyBgsToAodRegime>[0]);
    if (args.mode === 'pod') return mod.solveTwoLocusPod(args as unknown as Parameters<typeof mod.solveTwoLocusPod>[0]);
    if (args.mode === 'scorecard') return mod.scoreBalancingSelectionFalsifier(args as unknown as Parameters<typeof mod.scoreBalancingSelectionFalsifier>[0]);
  }
  if (name === 'ohge_personalized_pangenome_sampler') {
    const mod = await import('./personalizedPangenomeSampler.js');
    if (args.mode === 'info') return { constants: mod.PANGENOME_SAMPLER_CONSTANTS, guard: mod.PANGENOME_SAMPLER_GUARD, citations: Object.values(mod.PANGENOME_SAMPLER_CITATIONS) };
    if (args.mode === 'viterbi') return mod.decodeDiploidMosaicViterbi(args as unknown as Parameters<typeof mod.decodeDiploidMosaicViterbi>[0]);
    if (args.mode === 'greedy') return mod.samplePersonalizedSubpanel(args as unknown as Parameters<typeof mod.samplePersonalizedSubpanel>[0]);
    if (args.mode === 'panmixer') return mod.auditPanMixerPrivacy(args as unknown as Parameters<typeof mod.auditPanMixerPrivacy>[0]);
  }
  if (name === 'ohge_biocompute_bco') {
    const mod = await import('./biocomputeBco.js');
    if (args.mode === 'info') return { constants: mod.BIOCOMPUTE_BCO_CONSTANTS, guard: mod.BIOCOMPUTE_BCO_GUARD, citations: Object.values(mod.BIOCOMPUTE_BCO_CITATIONS) };
    if (args.mode === 'compile') return mod.compileBioComputeBco(args as unknown as Parameters<typeof mod.compileBioComputeBco>[0]);
    if (args.mode === 'validate') return mod.validateBioComputeBco(args.bco);
    if (args.mode === 'check_overclaim') {
      mod.assertNoClinicalOverclaim(args.text as string);
      return Object.freeze({ ok: true, clinicalOverclaimDetected: false, guard: mod.BIOCOMPUTE_BCO_GUARD });
    }
  }
  if (name === 'ohge_croissant_rai') {
    const mod = await import('./croissantRai.js');
    if (args.mode === 'info') return { constants: mod.CROISSANT_RAI_CONSTANTS, guard: mod.CROISSANT_RAI_GUARD, citations: Object.values(mod.CROISSANT_RAI_CITATIONS) };
    if (args.mode === 'compile') return mod.compileCroissantRaiDescriptor(args as unknown as Parameters<typeof mod.compileCroissantRaiDescriptor>[0]);
    if (args.mode === 'validate') {
      const hasSha = Object.hasOwn(args, 'expectedSha256') && args.expectedSha256 !== undefined;
      return mod.validateCroissantRaiDescriptor(
        args.descriptor,
        hasSha ? { expectedSha256: args.expectedSha256 as string } : undefined,
      );
    }
    if (args.mode === 'hash_file') {
      if (typeof args.utf8Content !== 'string') throw new RangeError('hash_file mode requires string "utf8Content".');
      return Object.freeze({ sha256: mod.computeFileObjectSha256(args.utf8Content), guard: mod.CROISSANT_RAI_GUARD });
    }
  }
  if (name === 'ohge_adna_metagenomic_auth') {
    const mod = await import('./adnaMetagenomicAuth.js');
    if (args.mode === 'info') return { constants: mod.ADNA_METAGENOMIC_AUTH_CONSTANTS, guard: mod.ADNA_METAGENOMIC_AUTH_GUARD, citations: Object.values(mod.ADNA_METAGENOMIC_AUTH_CITATIONS) };
    if (args.mode === 'duplicity') return mod.scoreBamdamKmerDuplicity(args as unknown as Parameters<typeof mod.scoreBamdamKmerDuplicity>[0]);
    if (args.mode === 'breadth') return mod.scoreLanderWatermanBreadth(args as unknown as Parameters<typeof mod.scoreLanderWatermanBreadth>[0]);
    if (args.mode === 'damage') return mod.authenticateDivergenceAdjustedDamage(args as unknown as Parameters<typeof mod.authenticateDivergenceAdjustedDamage>[0]);
    if (args.mode === 'authenticate') return mod.authenticateMetagenomicTaxon(args as unknown as Parameters<typeof mod.authenticateMetagenomicTaxon>[0]);
  }
  if (name === 'ohge_pathogen_virulence_attenuation') {
    const mod = await import('./pathogenVirulenceAttenuation.js');
    if (args.mode === 'info') return { constants: mod.PATHOGEN_ATTENUATION_CONSTANTS, guard: mod.PATHOGEN_ATTENUATION_GUARD, presets: Object.keys(mod.PATHOGEN_ATTENUATION_PRESETS), citations: Object.values(mod.PATHOGEN_ATTENUATION_CITATIONS) };
    if (args.mode === 'invasion') return mod.computeInvasionEigenvalue(args as unknown as Parameters<typeof mod.computeInvasionEigenvalue>[0]);
    if (args.mode === 'simulate') return mod.simulateTwoStrainPlaOde(args as unknown as Parameters<typeof mod.simulateTwoStrainPlaOde>[0]);
    if (args.mode === 'preset') return mod.runAttenuationPreset(args.presetId as Parameters<typeof mod.runAttenuationPreset>[0]);
  }
  throw new Error(`Unknown V5 MCP tool "${name}"`);
}
