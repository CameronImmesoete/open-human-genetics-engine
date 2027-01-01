/**
 * Pure TypeScript CLI flag registries, argv parser, and scalar/list validators.
 * Zero Node built-ins; 100% deterministic and fail-closed on unknown flags or malformed scalars.
 */

import { VALID_ADC } from './sharedEnums.js';

export type CliErrorCtor = new (message: string, code?: string, details?: unknown) => Error;

export interface ParsedCliArgv {
  readonly command: string;
  readonly flags: Record<string, string | boolean>;
  readonly positionals: string[];
}

export const BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  'json',
  'help',
  'version',
  'v',
  'include-grid',
  'include-prehistoric',
  'include-periphery',
  'include-strata',
  'include-quarantined',
  'catalog-only',
  'non-clinical',
  'unlock-sensitive',
  'matched-only',
  'notable-only',
  'palindromic-only',
  'ancient-map-only',
  'extended',
  'enforce-chronology',
  'include-private-coords',
  'include-edges',
]);

export const GLOBAL_FLAGS: ReadonlySet<string> = new Set([
  'json',
  'help',
  'version',
  'v',
  'allowed-root',
  'prov-out',
  'prov-format',
  'prov-timestamp',
]);

export const CORE_COMMAND_ALLOWED_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'help': new Set([]),
  'catalog': new Set(['kind', 'scope', 'epoch', 'granularity', 'query', 'limit', 'extended']),
  'list-epochs': new Set(['scope', 'extended']),
  'list-groups': new Set(['epoch', 'granularity', 'scope', 'extended', 'include-periphery']),
  'list-haplogroups': new Set(['granularity', 'scope', 'include-periphery']),
  'list-traits': new Set(['category']),
  'list-historical': new Set([]),
  'territories': new Set(['epoch', 'era', 'granularity', 'region', 'scope', 'extended', 'include-periphery']),
  'admixture': new Set(['target', 'scope', 'preset', 'granularity', 'adc', 'exclude', 'add', 'include-periphery']),
  'ghost': new Set(['target', 'subtract', 'scope', 'preset', 'granularity', 'adc', 'exclude', 'add']),
  'closest': new Set(['target', 'period', 'limit', 'query', 'scope', 'extended', 'metric', 'use-index']),
  'kriging': new Set([
    'target', 'epoch', 'era', 'region', 'scope', 'max-dist', 'granularity', 'exclude',
    'include-grid', 'include-prehistoric', 'include-periphery', 'extended',
  ]),
  'pies': new Set([
    'scope', 'epoch', 'era', 'map-epoch', 'basis', 'source-basis', 'region', 'granularity',
    'limit', 'adc', 'exclude', 'add', 'include-periphery',
  ]),
  'ydna': new Set([
    'scope', 'epoch', 'region', 'clades', 'granularity',
    'include-grid', 'include-prehistoric', 'include-periphery', 'extended',
  ]),
  'migration': new Set([
    'scope', 'from', 'to', 'region', 'max-vectors', 'include-grid', 'include-periphery',
    'group', 'clades', 'basis', 'granularity', 'adc',
  ]),
  'trait-map': new Set([
    'trait', 'epoch', 'region', 'scope', 'granularity', 'include-periphery',
    'include-prehistoric', 'include-grid', 'extended', 'limit',
  ]),
  'estimate-ancestry': new Set(['input', 'text', 'label', 'extended']),
  'genome': new Set(['file', 'demo']),
  'identifiability': new Set([
    'target', 'scope', 'preset', 'granularity', 'adc', 'exclude', 'add',
    'include-periphery', 'max-ghosts', 'right-outgroups', 'extended',
  ]),
  'chronology': new Set([
    'center-year', 'half-window', 'target', 'top-k', 'scope', 'region',
    'include-periphery', 'extended', 'limit',
  ]),
  'duo-phase': new Set(['primary', 'relative', 'primary-demo', 'relative-demo', 'primary-label', 'relative-label']),
  'atlas': new Set([
    'mode', 'kind', 'step-mode', 'from', 'to', 'epoch', 'era', 'basis', 'keys',
    'granularity', 'region', 'scope', 'adc', 'exclude', 'add', 'max-arrows',
    'include-periphery', 'include-prehistoric', 'include-grid', 'extended',
  ]),
  'demographics': new Set(['era', 'scope', 'include-strata', 'query', 'limit']),
  'mtdna': new Set([
    'mode', 'epoch', 'from', 'to', 'clades', 'y-clades', 'granularity', 'metric',
    'region', 'scope', 'include-periphery', 'include-prehistoric', 'include-grid', 'extended',
  ]),
  'prehistoric-atlas': new Set([
    'mode', 'slice', 'from-slice', 'to-slice', 'region', 'scope',
    'min-individuals', 'max-vectors', 'adc',
  ]),
  'rsid-explorer': new Set([
    'file', 'demo', 'catalog-only', 'non-clinical', 'unlock-sensitive', 'unlocked',
    'domain', 'tier', 'query', 'matched-only', 'notable-only', 'palindromic-only',
    'ancient-map-only', 'sort', 'limit',
  ]),
  'open-basis-pane': new Set([
    'target', 'preset', 'granularity', 'scope', 'evec-file', 'eval-file',
    'scale-mode', 'snp-count', 'min-rank', 'max-rank', 'adc',
  ]),
  'frame-migration': new Set([
    'source', 'slice', 'epoch', 'scope', 'group-by', 'max-demes', 'bootstraps',
    'smoothness', 'enforce-chronology', 'extended',
  ]),
  'sex-biased-mobility': new Set([
    'source', 'slice', 'epoch', 'scope', 'group-by', 'estimator',
    'min-site-n', 'permutations', 'extended',
  ]),
  'phylotree-audit': new Set(['variants', 'file', 'demo', 'sample-id', 'range', 'max-candidates']),
  'm64-shards': new Set(['mode', 'track', 'epoch', 'scope', 'query', 'limit', 'include-quarantined']),
  'ancient-pathogens': new Set(['region', 'years-bp', 'hits', 'skeletons']),
  'gene-language-entropy': new Set(['scope', 'dg', 'dl', 'baseline-entropy', 'delta-z']),
  'ghost-ancestors': new Set(['max-gen', 'pop-n', 'autosomes', 'map-morgans', 'gen-years']),
  'paleodiet-cnv': new Set(['d13c', 'd15n', 'cn-start', 'cn-end', 't-start-bp', 't-end-bp']),
  'recombination-atlas': new Set(['female-meioses', 'male-meioses', 'segment-mb', 'chr', 'rate-scale']),
  'pangenome-bias': new Set(['superpop', 'linear-pct', 'pangenome-pct', 'baseline-unreliable', 'improved-unreliable']),
  'domesticate-comigration': new Set(['species', 'delta-h', 'delta-d']),
  'adna-taphonomy': new Set(['region', 'temp-c', 'burial-age', 'adsorption']),
  'language-atlas': new Set([
    'mode', 'tier', 'epoch', 'scope', 'attestation', 'node-id',
    'glottocode', 'iso', 'query', 'year-ce', 'limit',
  ]),
  'genui': new Set([
    'source', 'format', 'theme', 'include-private-coords', 'target', 'preset',
    'adc', 'epoch', 'slice', 'region', 'scope', 'era', 'granularity', 'clade',
    'focus-composite-id', 'track', 'non-clinical', 'variants', 'sample-id', 'file',
  ]),
  'arg-tree-explorer': new Set(['n', 'length-bp', 'rho', 'seed', 'include-edges']),
  'archaic-deserts': new Set([
    'mode', 'm', 'r', 'generations', 'threshold-mb', 'sample-age-bp',
    'mean-tract-mb', 'gen-years', 'p0', 's', 'p-target',
  ]),
  'selection-sv-lab': new Set(['mode', 'p0', 'h', 'epochs-json', 'long-read', 'short-read', 'snp-array', 'preset']),
});

export function buildAllKnownFlags(
  commandAllowedFlags: Readonly<Record<string, ReadonlySet<string>>>,
): ReadonlySet<string> {
  return new Set([
    ...GLOBAL_FLAGS,
    ...Object.values(commandAllowedFlags).flatMap(set => Array.from(set)),
  ]);
}

export function validateCliCommandFlags(
  command: string,
  flags: Record<string, unknown>,
  commandAllowedFlags: Readonly<Record<string, ReadonlySet<string>>>,
  CliError: CliErrorCtor,
): void {
  const allowed = Object.hasOwn(commandAllowedFlags, command) ? commandAllowedFlags[command] : null;
  if (!allowed) return;
  for (const key of Object.keys(flags)) {
    if (!GLOBAL_FLAGS.has(key) && !allowed.has(key)) {
      throw new CliError(
        `Unknown flag "--${key}" for command "${command}". Run "help" to inspect allowed flags.`,
        'UNKNOWN_FLAG',
      );
    }
  }
}

export function isKnownLongFlagToken(tok: unknown, allKnownFlags: ReadonlySet<string>): boolean {
  if (typeof tok !== 'string' || !tok.startsWith('--') || tok.length <= 2) return false;
  const eqIdx = tok.indexOf('=');
  const key = eqIdx > 2 ? tok.slice(2, eqIdx) : tok.slice(2);
  return allKnownFlags.has(key);
}

export function parseCliArgv(
  argv: unknown,
  allKnownFlags: ReadonlySet<string>,
  CliError: CliErrorCtor,
): ParsedCliArgv {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  let command = '';
  const flags: Record<string, string | boolean> = Object.create(null);
  const positionals: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!command && !token.startsWith('-')) {
      command = token;
      continue;
    }
    if (token === '-h' || token === '--help') {
      flags.help = true;
      continue;
    }
    if (token === '-v' || token === '--version') {
      flags.version = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx > 2) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        if (!allKnownFlags.has(key)) {
          throw new CliError(`Unknown flag "--${key}". Run "help" to see valid flags.`, 'UNKNOWN_FLAG');
        }
        if (BOOLEAN_FLAGS.has(key)) {
          const norm = val.toLowerCase();
          if (norm === 'true' || norm === '1') {
            flags[key] = true;
          } else if (norm === 'false' || norm === '0') {
            flags[key] = false;
          } else {
            throw new CliError(
              `Invalid boolean value "${val}" for --${key}. Expected true, false, 1, or 0.`,
              'INVALID_BOOLEAN',
            );
          }
        } else {
          flags[key] = val;
        }
      } else {
        const key = token.slice(2);
        if (!allKnownFlags.has(key)) {
          throw new CliError(`Unknown flag "--${key}". Run "help" to see valid flags.`, 'UNKNOWN_FLAG');
        }
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else {
          if (i + 1 >= args.length) {
            throw new CliError(`Flag "--${key}" requires a value.`, 'MISSING_FLAG_VALUE');
          }
          const next = args[i + 1];
          if (next === '-h' || next === '-v' || isKnownLongFlagToken(next, allKnownFlags)) {
            throw new CliError(`Flag "--${key}" requires a value.`, 'MISSING_FLAG_VALUE');
          }
          flags[key] = args[++i];
        }
      }
      continue;
    }
    if (token.startsWith('-')) {
      throw new CliError(`Unknown flag "${token}". Run "help" to see valid flags.`, 'UNKNOWN_FLAG');
    }
    positionals.push(token);
  }

  return { command: command || (flags.help ? 'help' : ''), flags, positionals };
}

export function parseCsvList(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);
}

export function validateCliEnum(
  value: string,
  allowedSet: ReadonlySet<string>,
  flagName: string,
  CliError: CliErrorCtor,
): string {
  if (!allowedSet.has(value)) {
    throw new CliError(
      `Invalid value "${value}" for ${flagName}. Allowed: ${Array.from(allowedSet).join(', ')}.`,
      'INVALID_ENUM',
    );
  }
  return value;
}

export function parsePositiveInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
  flagName: string,
  CliError: CliErrorCtor,
): number {
  if (raw === undefined || raw === null) return fallback;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  if (trimmed === '') {
    throw new CliError(
      `Invalid value "${String(raw)}" for ${flagName}. Expected an integer between ${min} and ${max}.`,
      'INVALID_NUMBER',
    );
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new CliError(
      `Invalid value "${String(raw)}" for ${flagName}. Expected an integer between ${min} and ${max}.`,
      'INVALID_NUMBER',
    );
  }
  return num;
}

export function parseAdc(raw: unknown, CliError: CliErrorCtor): number {
  if (raw === undefined || raw === null) return 0;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num) || !VALID_ADC.has(num)) {
    throw new CliError(
      `Invalid value "${String(raw)}" for --adc. Allowed: ${Array.from(VALID_ADC).join(', ')}.`,
      'INVALID_ADC',
    );
  }
  return num;
}

export function parseMaxDist(raw: unknown, CliError: CliErrorCtor): number {
  if (raw === undefined || raw === null) return 0.1;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num) || num <= 0 || num > 2) {
    throw new CliError(
      `Invalid value "${String(raw)}" for --max-dist. Expected a number in (0, 2].`,
      'INVALID_NUMBER',
    );
  }
  return num;
}

export function parseOptionalFiniteNum(raw: unknown, flagName: string, CliError: CliErrorCtor): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num)) {
    throw new CliError(`Invalid numeric value "${String(raw)}" for ${flagName}.`, 'INVALID_NUMBER');
  }
  return num;
}
