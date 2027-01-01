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
]);

export const V5_CLI_COMMAND_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'diem-genome-polarization': new Set(['mode', 'input-json']),
});

export const V5_CLI_HELP_LINES: readonly string[] = Object.freeze([
  '  diem-genome-polarization          Lazy Setter 2026 reference-free EM genome polarization (diem) & exact M(eps)^-1 SFS unfolding audit (--mode info|polarize|sfs-forward|sfs-invert --input-json <json>)',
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
  throw new Error(`Unknown V5 MCP tool "${name}"`);
}
