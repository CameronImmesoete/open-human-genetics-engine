#!/usr/bin/env node
/**
 * Zero-dependency CLI for open-human-genetics-engine (formerly g25-ancestry-engine;
 * backwards-compatible g25-engine binary alias preserved).
 * Uses only Node built-ins (node:fs, node:path, node:url) and ../dist/index.js.
 */

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import { CORPUS_SHARD_MANIFEST } from '../dist/corpusShards.js';
import { PathJailError, readLocalFileJailed } from './path-jail.mjs';
import {
  GENUI_FORMAT_LIST,
  GENUI_SOURCE_LIST,
  GENUI_THEME_LIST,
  VALID_GENUI_FORMATS,
  VALID_GENUI_SOURCES,
  VALID_GENUI_THEMES,
  renderGenUiForSource,
} from './genui-runner.mjs';
import { V310_COMMAND_FLAGS, V310_COMMAND_NAMES, V310_HELP_LINES, dispatchV310Cli } from './v310-cli.mjs';
import { V320_COMMAND_FLAGS, V320_COMMAND_NAMES, V320_HELP_LINES, dispatchV320Cli } from './v320-cli.mjs';
import { V330_COMMAND_FLAGS, V330_COMMAND_NAMES, V330_HELP_LINES, dispatchV330Cli } from './v330-cli.mjs';
import { validateCliProvenanceFlags, writeCliProvenanceArtifacts } from './provenance-io.mjs';
import {
  ensureMtDnaBaselinesLoaded, foldOpenBasisSourcesByGroup, loadExtendedCorpus, loadExtendedCorpusForRegion,
  loadFrameMigrationModule, loadLicenseMetaModule, loadM64CitationsModule, loadM64ManifestModule, loadM64ShardFromDisk,
  loadAncientPathogensModule, loadGeneLanguageEntropyModule, loadGhostAncestorsModule, loadPaleodietCnvModule,
  loadRecombinationAtlasModule, loadPangenomeBiasModule, loadDomesticateComigrationModule, loadAdnaTaphonomyModule,
  loadLanguageAtlasModule, loadArgTreeExplorerModule, loadArchaicDesertsModule, loadSelectionSvLabModule,
  loadNonClinicalRsidModule, loadOpenBasisPaneModule, loadPhylotreeAuditorModule, loadPrehistoricAtlasOnce,
  loadRsidExplorerModule, loadSexBiasedMobilityModule, loadShardsModule, loadMetricIndexModule, resolvePeripheryAddedGroups,
} from './shard-loader.mjs';

export const PACKAGE_NAME = g25.G25_ENGINE_MANIFEST.packageName;
export const CLI_VERSION = g25.G25_ENGINE_MANIFEST.version;
const FMT_TOTAL_COHORTS = CORPUS_SHARD_MANIFEST.totalCombinedCount.toLocaleString('en-US');
const FMT_TOTAL_INDIVS = CORPUS_SHARD_MANIFEST.totalIndividuals.toLocaleString('en-US');
export const MAX_GENOME_FILE_BYTES = 40 * 1024 * 1024;
export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

const VALID_EPOCHS = new Set(['modern', 'medieval', 'migration', 'iron_age', 'copper_bronze']);
const VALID_MODERN_ERAS = new Set(['indigenous', 'modern_1900', 'modern_2026']);
const VALID_ALT_MODERN_ERAS = new Set(['modern_1900', 'modern_2026']);
const VALID_ANCIENT_EPOCHS = new Set(['medieval', 'migration', 'iron_age', 'copper_bronze']);
const VALID_SCOPES = new Set([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'global',
]);
const VALID_REGIONS = new Set([
  'europe',
  'mediterranean',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'world',
]);
const VALID_PREHISTORIC_REGIONS = new Set([...VALID_REGIONS, 'eurasia']);
const VALID_PREHISTORIC_SLICES = new Set([
  'S1_early_neolithic',
  'S1b_middle_neolithic',
  'S2_late_neolithic_copper',
  'S3_early_bronze',
  'S4_middle_bronze',
  'S5_late_bronze',
]);
const VALID_TIMELINE_SLICES = new Set([
  ...VALID_PREHISTORIC_SLICES,
  'iron_age',
  'migration',
  'medieval',
  'modern',
]);
const VALID_GRANULARITIES = new Set(['parent', 'subgroup']);
const VALID_HAPLO_GRANULARITIES = new Set(['macro', 'subclade', 'ancestral']);
const VALID_PERIODS = new Set(['all', 'modern', 'ancient']);
const VALID_ADC = new Set([0, 0.25, 0.5, 1, 2]);
const VALID_DEMO_PROFILES = new Set([
  'nw_european_m223',
  'balkan_ev13',
  'admixed_eur_eas',
  'admixed_eur_afr',
]);
const VALID_TRAIT_CATEGORIES = new Set([
  'physical',
  'nutrition_fitness',
  'sleep_neuro',
  'pharmacogenomics',
  'health_awareness',
]);
const VALID_ATLAS_MODES = new Set([
  'migration_atlas',
  'hybrid_territory',
  'rgb_blend',
  'predominant_ydna',
  'predominant_mtdna',
]);
const VALID_ATLAS_KINDS = new Set(['autosomal', 'ydna', 'mtdna']);
const VALID_ATLAS_STEP_MODES = new Set(['full_chain', 'single_step']);
const VALID_MTDNA_MODES = new Set([
  'haplogroups',
  'subclades',
  'diversity',
  'era_shift',
  'dominance',
  'sex_bias',
]);
const VALID_MTDNA_DIVERSITY_METRICS = new Set(['nei', 'shannon']);
const VALID_PREHISTORIC_MODES = new Set([
  'manifest',
  'horizon_table',
  'support_mask',
  'contact_grid',
  'lineage_vectors',
  'full_timeline',
]);
const VALID_RSID_DOMAINS = new Set([
  'all',
  'pharmacogenomics',
  'nutrigenomics_metabolism',
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'ancient_selection',
  'athletics_circadian_sleep',
  'immune_hla_longevity',
  'array_qc_diagnostics',
]);
const VALID_RSID_TIERS = new Set(['all', 'Tier A', 'Tier B', 'Tier C']);
const VALID_RSID_SORTS = new Set(['notable_first', 'evidence_tier', 'chrom_pos', 'gene_alpha']);
const VALID_SCALE_MODES = new Set(['none', 'unit_sum', 'sqrt_eval', 'unit_sum_rms_normalized']);
const VALID_FRAME_SOURCES = new Set(['prehistoric', 'ancient', 'modern']);
const VALID_FRAME_GROUP_BY = new Set(['horizon', 'parentGroup', 'subgroup', 'country']);
const VALID_MOBILITY_SOURCES = new Set(['prehistoric', 'corpus']);
const VALID_MOBILITY_GROUP_BY = new Set(['slice', 'horizon']);
const VALID_FST_ESTIMATORS = new Set(['weir_cockerham', 'hudson']);
const VALID_PHYLOTREE_RANGES = new Set(['full', 'hvr1', 'hvr1_hvr2']);
const VALID_M64_MODES = new Set(['manifest', 'shard', 'citations']);
const VALID_M64_TRACKS = new Set(['track_a', 'track_b']);
const VALID_M64_EPOCHS = new Set([
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
  'modern',
]);
const VALID_M64_SCOPES = new Set([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
]);

const BOOLEAN_FLAGS = new Set([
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

const GLOBAL_FLAGS = new Set(['json', 'help', 'version', 'v', 'allowed-root', 'prov-out', 'prov-format', 'prov-timestamp']);

const COMMAND_ALLOWED_FLAGS = Object.freeze({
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
    'target',
    'epoch',
    'era',
    'region',
    'scope',
    'max-dist',
    'granularity',
    'exclude',
    'include-grid',
    'include-prehistoric',
    'include-periphery',
    'extended',
  ]),
  'pies': new Set([
    'scope',
    'epoch',
    'era',
    'map-epoch',
    'basis',
    'source-basis',
    'region',
    'granularity',
    'limit',
    'adc',
    'exclude',
    'add',
    'include-periphery',
  ]),
  'ydna': new Set([
    'scope',
    'epoch',
    'region',
    'clades',
    'granularity',
    'include-grid',
    'include-prehistoric',
    'include-periphery',
    'extended',
  ]),
  'migration': new Set([
    'scope',
    'from',
    'to',
    'region',
    'max-vectors',
    'include-grid',
    'include-periphery',
    'group',
    'clades',
    'basis',
    'granularity',
    'adc',
  ]),
  'trait-map': new Set([
    'trait',
    'epoch',
    'region',
    'scope',
    'granularity',
    'include-periphery',
    'include-prehistoric',
    'include-grid',
    'extended',
    'limit',
  ]),
  'gedmatch': new Set(['input', 'file', 'kit']),
  'estimate-ancestry': new Set(['input', 'text', 'label', 'extended']),
  'genome': new Set(['file', 'demo']),
  'identifiability': new Set([
    'target',
    'scope',
    'preset',
    'granularity',
    'adc',
    'exclude',
    'add',
    'include-periphery',
    'max-ghosts',
    'right-outgroups',
    'extended',
  ]),
  'chronology': new Set([
    'center-year',
    'half-window',
    'target',
    'top-k',
    'scope',
    'region',
    'include-periphery',
    'extended',
    'limit',
  ]),
  'duo-phase': new Set([
    'primary',
    'relative',
    'primary-demo',
    'relative-demo',
    'primary-label',
    'relative-label',
  ]),
  'atlas': new Set([
    'mode',
    'kind',
    'step-mode',
    'from',
    'to',
    'epoch',
    'era',
    'basis',
    'keys',
    'granularity',
    'region',
    'scope',
    'adc',
    'exclude',
    'add',
    'max-arrows',
    'include-periphery',
    'include-prehistoric',
    'include-grid',
    'extended',
  ]),
  'demographics': new Set(['era', 'scope', 'include-strata', 'query', 'limit']),
  'mtdna': new Set([
    'mode',
    'epoch',
    'from',
    'to',
    'clades',
    'y-clades',
    'granularity',
    'metric',
    'region',
    'scope',
    'include-periphery',
    'include-prehistoric',
    'include-grid',
    'extended',
  ]),
  'prehistoric-atlas': new Set([
    'mode',
    'slice',
    'from-slice',
    'to-slice',
    'region',
    'scope',
    'min-individuals',
    'max-vectors',
    'adc',
  ]),
  'rsid-explorer': new Set([
    'file',
    'demo',
    'catalog-only',
    'non-clinical',
    'unlock-sensitive',
    'unlocked',
    'domain',
    'tier',
    'query',
    'matched-only',
    'notable-only',
    'palindromic-only',
    'ancient-map-only',
    'sort',
    'limit',
  ]),
  'open-basis-pane': new Set([
    'target',
    'preset',
    'granularity',
    'scope',
    'evec-file',
    'eval-file',
    'scale-mode',
    'snp-count',
    'min-rank',
    'max-rank',
    'adc',
  ]),
  'frame-migration': new Set([
    'source',
    'slice',
    'epoch',
    'scope',
    'group-by',
    'max-demes',
    'bootstraps',
    'smoothness',
    'enforce-chronology',
    'extended',
  ]),
  'sex-biased-mobility': new Set([
    'source',
    'slice',
    'epoch',
    'scope',
    'group-by',
    'estimator',
    'min-site-n',
    'permutations',
    'extended',
  ]),
  'phylotree-audit': new Set([
    'variants',
    'file',
    'demo',
    'sample-id',
    'range',
    'max-candidates',
  ]),
  'm64-shards': new Set([
    'mode',
    'track',
    'epoch',
    'scope',
    'query',
    'limit',
    'include-quarantined',
  ]),
  'ancient-pathogens': new Set(['region', 'years-bp', 'hits', 'skeletons']),
  'gene-language-entropy': new Set(['scope', 'dg', 'dl', 'baseline-entropy', 'delta-z']),
  'ghost-ancestors': new Set(['max-gen', 'pop-n', 'autosomes', 'map-morgans', 'gen-years']),
  'paleodiet-cnv': new Set(['d13c', 'd15n', 'cn-start', 'cn-end', 't-start-bp', 't-end-bp']),
  'recombination-atlas': new Set(['female-meioses', 'male-meioses', 'segment-mb', 'chr', 'rate-scale']),
  'pangenome-bias': new Set(['superpop', 'linear-pct', 'pangenome-pct', 'baseline-unreliable', 'improved-unreliable']),
  'domesticate-comigration': new Set(['species', 'delta-h', 'delta-d']),
  'adna-taphonomy': new Set(['region', 'temp-c', 'burial-age', 'adsorption']),
  'language-atlas': new Set([
    'mode',
    'tier',
    'epoch',
    'scope',
    'attestation',
    'node-id',
    'glottocode',
    'iso',
    'query',
    'year-ce',
    'limit',
  ]),
  'genui': new Set([
    'source',
    'format',
    'theme',
    'include-private-coords',
    'target',
    'preset',
    'adc',
    'epoch',
    'slice',
    'region',
    'scope',
    'era',
    'granularity',
    'clade',
    'focus-composite-id',
    'track',
    'non-clinical',
    'variants',
    'sample-id',
    'file',
  ]),
  'arg-tree-explorer': new Set(['n', 'length-bp', 'rho', 'seed', 'include-edges']),
  'archaic-deserts': new Set([
    'mode',
    'm',
    'r',
    'generations',
    'threshold-mb',
    'sample-age-bp',
    'mean-tract-mb',
    'gen-years',
    'p0',
    's',
    'p-target',
  ]),
  'selection-sv-lab': new Set([
    'mode',
    'p0',
    'h',
    'epochs-json',
    'long-read',
    'short-read',
    'snp-array',
    'preset',
  ]),
  ...V310_COMMAND_FLAGS,
  ...V320_COMMAND_FLAGS,
  ...V330_COMMAND_FLAGS,
});

const ALL_KNOWN_FLAGS = new Set([
  ...GLOBAL_FLAGS,
  ...Object.values(COMMAND_ALLOWED_FLAGS).flatMap(set => Array.from(set)),
]);

function validateCommandFlags(command, flags) {
  const allowed = Object.hasOwn(COMMAND_ALLOWED_FLAGS, command) ? COMMAND_ALLOWED_FLAGS[command] : null;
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

class CliError extends Error {
  constructor(message, code = 'INVALID_ARGUMENT', details = undefined) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.details = details;
  }
}

function requireEngineExport(name) {
  const val = g25[name];
  if (val === undefined) {
    throw new CliError(
      `Engine dist/index.js does not export "${name}". Rebuild with "npm run build".`,
      'MISSING_EXPORT',
    );
  }
  return val;
}

function isKnownLongFlagToken(tok) {
  if (typeof tok !== 'string' || !tok.startsWith('--') || tok.length <= 2) return false;
  const eqIdx = tok.indexOf('=');
  const key = eqIdx > 2 ? tok.slice(2, eqIdx) : tok.slice(2);
  return ALL_KNOWN_FLAGS.has(key);
}

function parseArgv(argv) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  let command = '';
  const flags = Object.create(null);
  const positionals = [];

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
        if (!ALL_KNOWN_FLAGS.has(key)) {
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
        if (!ALL_KNOWN_FLAGS.has(key)) {
          throw new CliError(`Unknown flag "--${key}". Run "help" to see valid flags.`, 'UNKNOWN_FLAG');
        }
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else {
          if (i + 1 >= args.length) {
            throw new CliError(`Flag "--${key}" requires a value.`, 'MISSING_FLAG_VALUE');
          }
          const next = args[i + 1];
          if (next === '-h' || next === '-v' || isKnownLongFlagToken(next)) {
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

function parseCsvList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);
}

function validateEnum(value, allowedSet, flagName) {
  if (!allowedSet.has(value)) {
    throw new CliError(
      `Invalid value "${value}" for ${flagName}. Allowed: ${Array.from(allowedSet).join(', ')}.`,
      'INVALID_ENUM',
    );
  }
  return value;
}

function parsePositiveInt(raw, fallback, min, max, flagName) {
  if (raw === undefined || raw === null) return fallback;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  if (trimmed === '') {
    throw new CliError(
      `Invalid value "${raw}" for ${flagName}. Expected an integer between ${min} and ${max}.`,
      'INVALID_NUMBER',
    );
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new CliError(
      `Invalid value "${raw}" for ${flagName}. Expected an integer between ${min} and ${max}.`,
      'INVALID_NUMBER',
    );
  }
  return num;
}

function parseAdc(raw) {
  if (raw === undefined || raw === null) return 0;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num) || !VALID_ADC.has(num)) {
    throw new CliError(
      `Invalid value "${raw}" for --adc. Allowed: ${Array.from(VALID_ADC).join(', ')}.`,
      'INVALID_ADC',
    );
  }
  return num;
}

function parseMaxDist(raw) {
  if (raw === undefined || raw === null) return 0.1;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num) || num <= 0 || num > 2) {
    throw new CliError(
      `Invalid value "${raw}" for --max-dist. Expected a number in (0, 2].`,
      'INVALID_NUMBER',
    );
  }
  return num;
}

function validateScope(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  return validateEnum(raw, VALID_SCOPES, '--scope');
}

function validatePreset(raw, scope = null) {
  const defaultPreset = scope ? g25.getWorldScope(scope).defaultPresetId : 'european_iron_age';
  const presetId = raw || defaultPreset;
  const valid = new Set(g25.G25_MODEL_PRESETS.map(p => p.id));
  if (!valid.has(presetId)) {
    throw new CliError(
      `Invalid preset "${presetId}". Allowed: ${Array.from(valid).join(', ')}.`,
      'INVALID_PRESET',
    );
  }
  return presetId;
}

function readLocalFileSafe(filePath, maxBytes, label, flags = null) {
  try {
    return readLocalFileJailed(filePath, maxBytes, label, {
      allowedRoot: flags ? flags['allowed-root'] : undefined,
      explicitAllowedRoot: Boolean(flags && Object.hasOwn(flags, 'allowed-root')),
    });
  } catch (err) {
    if (err instanceof PathJailError) {
      throw new CliError(err.message, err.code, err.details);
    }
    throw err;
  }
}

function resolveTarget(rawTarget, extendedCorpus = null) {
  if (!rawTarget || typeof rawTarget !== 'string' || !rawTarget.trim()) {
    throw new CliError(
      'Missing required --target <g25-line-or-modern-id> (for example --target mod_de_ni or a 25D G25 CSV line).',
      'MISSING_TARGET',
    );
  }
  const needle = rawTarget.trim();
  const lower = needle.toLowerCase();
  const modernPool = extendedCorpus ? extendedCorpus.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const ancientPool = extendedCorpus ? extendedCorpus.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;

  const modExact = modernPool.find(
    p =>
      p.id.toLowerCase() === lower ||
      p.rawKey.toLowerCase() === lower ||
      p.display.toLowerCase() === lower,
  );
  if (modExact) {
    return {
      label: modExact.display,
      coords: modExact.coords,
      sourceKind: 'modern',
      id: modExact.id,
      looksUnscaled: false,
    };
  }

  const ancExact = ancientPool.find(
    c =>
      c.id.toLowerCase() === lower ||
      c.rawKey.toLowerCase() === lower ||
      c.display.toLowerCase() === lower,
  );
  if (ancExact) {
    return {
      label: ancExact.display,
      coords: ancExact.coords,
      sourceKind: 'ancient',
      id: ancExact.id,
      looksUnscaled: false,
    };
  }

  const histExact = (g25.HISTORICAL_FIGURES ?? []).find(
    f =>
      f.id.toLowerCase() === lower ||
      f.sampleCode.toLowerCase() === lower ||
      f.name.toLowerCase() === lower ||
      f.shortName.toLowerCase() === lower,
  );
  if (histExact) {
    return {
      label: histExact.name,
      coords: histExact.coords,
      sourceKind: 'historical',
      id: histExact.id,
      looksUnscaled: false,
    };
  }

  const parsed = g25.parseG25Coordinates(needle);
  if (parsed.samples.length === 0) {
    const errDetail = parsed.errors.map(e => `line ${e.line}: ${e.code}`).join('; ');
    throw new CliError(
      `Could not resolve --target "${needle.slice(0, 60)}" as a population ID or valid 25D G25 line (${errDetail || 'invalid input'}).`,
      'INVALID_TARGET',
    );
  }
  if (parsed.samples.length === 1) {
    const s = parsed.samples[0];
    return {
      label: s.label,
      coords: s.coords,
      sourceKind: 'g25',
      id: null,
      looksUnscaled: s.looksUnscaled,
    };
  }
  const avg = g25.averageVectors(parsed.samples.map(s => s.coords));
  return {
    label: `${parsed.samples[0].label} (avg n=${parsed.samples.length})`,
    coords: avg,
    sourceKind: 'g25',
    id: null,
    looksUnscaled: parsed.unscaledWarning,
  };
}

function inferHaploGranularity(cladeIds, explicitGranularity) {
  if (explicitGranularity) {
    return validateEnum(explicitGranularity, VALID_HAPLO_GRANULARITIES, '--granularity');
  }
  if (!cladeIds || cladeIds.length === 0) return 'subclade';
  const macroIds = new Set(g25.getHaplogroupKey('macro', 'global').map(k => k.id));
  const subIds = new Set(g25.getHaplogroupKey('subclade', 'global').map(k => k.id));
  const ancIds = new Set(g25.getHaplogroupKey('ancestral', 'global').map(k => k.id));
  const resolveId = id => g25.getHaplogroupEntry(id)?.id ?? id;
  if (cladeIds.every(raw => ancIds.has(resolveId(raw)) && !macroIds.has(resolveId(raw)) && !subIds.has(resolveId(raw)))) {
    return 'ancestral';
  }
  const hasSubOnly = cladeIds.some(raw => {
    const id = resolveId(raw);
    return subIds.has(id) && !macroIds.has(id);
  });
  if (hasSubOnly) return 'subclade';
  const allMacro = cladeIds.every(raw => macroIds.has(resolveId(raw)));
  return allMacro ? 'macro' : 'subclade';
}

function resolveModernPoolForEra(era, baseModern) {
  if (!era || era === 'indigenous') return baseModern;
  return g25.buildAlternativeModernPopulations(era, baseModern);
}

function inferMtDnaGranularity(cladeIds, explicitGranularity) {
  if (explicitGranularity) {
    return validateEnum(explicitGranularity, VALID_HAPLO_GRANULARITIES, '--granularity');
  }
  if (!cladeIds || cladeIds.length === 0) return 'macro';
  const macroIds = new Set(g25.getMtDnaKey('macro', 'global').map(k => k.id));
  const subIds = new Set(g25.getMtDnaKey('subclade', 'global').map(k => k.id));
  const ancIds = new Set(g25.getMtDnaKey('ancestral', 'global').map(k => k.id));
  const resolveId = id => g25.getMtDnaEntry(id)?.id ?? id;
  if (cladeIds.every(raw => ancIds.has(resolveId(raw)) && !macroIds.has(resolveId(raw)) && !subIds.has(resolveId(raw)))) {
    return 'ancestral';
  }
  const hasSubOnly = cladeIds.some(raw => {
    const id = resolveId(raw);
    return subIds.has(id) && !macroIds.has(id);
  });
  if (hasSubOnly) return 'subclade';
  return cladeIds.every(raw => macroIds.has(resolveId(raw))) ? 'macro' : 'subclade';
}

function validateMtDnaCladeIds(cladeIds, granularity) {
  const allowed = new Set(g25.getMtDnaKey(granularity, 'global').map(k => k.id));
  const normalized = [];
  const invalid = [];
  for (const raw of cladeIds) {
    const canonical = g25.getMtDnaEntry(raw)?.id ?? raw;
    if (allowed.has(canonical)) {
      normalized.push(canonical);
    } else {
      invalid.push(raw);
    }
  }
  if (invalid.length > 0) {
    throw new CliError(
      `Unknown ${granularity} mtDNA clade(s): ${invalid.join(', ')}.`,
      'INVALID_CLADE',
    );
  }
  return [...new Set(normalized)];
}

function validateCladeIds(cladeIds, granularity, allowMacroExpansion = false) {
  const allowed = new Set(g25.getHaplogroupKey(granularity, 'global').map(k => k.id));
  const macroAllowed =
    allowMacroExpansion && granularity === 'subclade'
      ? new Set(g25.getHaplogroupKey('macro', 'global').map(k => k.id))
      : null;
  const allSubs = macroAllowed ? g25.getHaplogroupKey('subclade', 'global') : null;
  const normalized = [];
  const invalid = [];
  for (const raw of cladeIds) {
    const canonical = g25.getHaplogroupEntry(raw)?.id ?? raw;
    if (allowed.has(canonical)) {
      normalized.push(canonical);
    } else if (macroAllowed && macroAllowed.has(canonical) && allSubs) {
      for (const sub of allSubs) {
        if (sub.macroGroup === canonical) normalized.push(sub.id);
      }
    } else {
      invalid.push(raw);
    }
  }
  if (invalid.length > 0) {
    throw new CliError(
      `Unknown ${granularity} Y-DNA clade(s): ${invalid.join(', ')}. Run "list-haplogroups --granularity ${granularity} --scope global" to see valid IDs.`,
      'INVALID_CLADE',
    );
  }
  return [...new Set(normalized)];
}

function validateAutosomalKeys(keys, granularity, epochsToCheck, ancientPool, modernPool) {
  if (!keys || keys.length === 0) return [];
  const validGroups = new Set();
  for (const ep of epochsToCheck) {
    for (const entry of g25.listEpochGroups(ep, granularity, ancientPool, modernPool, 'global', false)) {
      validGroups.add(entry.group);
    }
  }
  const invalid = keys.filter(k => !validGroups.has(k));
  if (invalid.length > 0) {
    const epochLabel = epochsToCheck.length === 1 ? `epoch "${epochsToCheck[0]}"` : 'any epoch';
    throw new CliError(
      `Unknown ${granularity} autosomal group(s) for ${epochLabel}: ${invalid.join(', ')}. Run "list-groups --granularity ${granularity} --scope global" to see valid groups.`,
      'INVALID_GROUP',
    );
  }
  return keys;
}

function summarizeGridField(values, landMask) {
  let landCells = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (landMask[i] && Number.isFinite(values[i])) {
      landCells += 1;
      sum += values[i];
    }
  }
  return {
    landCells,
    meanLandValue: landCells > 0 ? Number((sum / landCells).toFixed(6)) : null,
  };
}

function buildUsageText() {
  return [
    `${PACKAGE_NAME} CLI v${CLI_VERSION} (zero-dependency, 100% local)`,
    '',
    'Usage:',
    '  open-human-genetics <command> [options] [--json]',
    '  g25-engine <command> [options] [--json]   (backwards-compatible alias)',
    '  node bin/g25-cli.mjs <command> [options] [--json]',
    '',
    'Commands:',
    '  help                              Show this usage summary',
    '  catalog                           Inspect reference catalogs ([--kind scopes|epochs|groups|trait_maps|modern_populations|ancient_cohorts|stats] [--scope ...] [--epoch ...] [--query ...] [--limit 50] [--extended])',
    '  list-epochs                       List all 5 map epochs with cohort/population counts ([--scope ...] [--extended])',
    '  list-groups                       List comparison groups [--epoch iron_age|all] [--granularity parent|subgroup] [--scope ...] [--include-periphery] [--extended]',
    '  list-haplogroups                  List Y-DNA key entries [--granularity macro|subclade|ancestral] [--scope europe|mena|south_asia|east_asia|southeast_asia|sub_saharan_africa|americas|global] [--include-periphery]',
    '  list-traits                       List 180 verified trait markers [--category physical|nutrition_fitness|sleep_neuro|pharmacogenomics|health_awareness]',
    '  list-historical                   List all 14 verified peer-reviewed sequenced historical figures',
    '  territories                       Compute People Groups territorial horizons ([--epoch iron_age] [--era indigenous|modern_1900|modern_2026] [--granularity parent|subgroup] [--region europe] [--scope ...] [--include-periphery] [--extended])',
    '  admixture                         Run 16-run simplex admixture fit (--target <id|g25> [--scope ...] [--preset ...] [--granularity ...] [--adc 0] [--exclude ...] [--add ...] [--include-periphery])',
    '  ghost                             Subtract one component group (--target <id|g25> --subtract <group> [--scope ...] [--preset ...] [--granularity ...] [--adc 0])',
    '  closest                           Rank closest populations (--target <id|g25> [--period all|modern|ancient] [--scope ...] [--limit 10] [--query ...] [--extended])',
    '  kriging                           Run Net Greater Ordinary Kriging heatmap summary (--target <id|g25> [--epoch modern] [--era indigenous|modern_1900|modern_2026] [--region europe] [--scope ...] [--max-dist 0.1] [--include-periphery] [--include-grid] [--extended])',
    '  pies                              Compute geographic ancestry pies ([--epoch modern] [--era indigenous|modern_1900|modern_2026] [--basis iron_age] [--region europe] [--scope ...] [--granularity parent|subgroup] [--adc 0] [--include-periphery] [--limit 25])',
    '  ydna                              Compute single/multi-clade Net Greater Y-DNA heatmap ([--clades I1-M253,R1b-U106] [--epoch modern] [--granularity macro|subclade|ancestral] [--region europe] [--scope ...] [--include-periphery] [--extended])',
    '  migration                         Compute temporal migration flow (--from <epoch> --to <epoch> (--group <name> [--basis <epoch>] [--adc 0] | --clades <csv>) [--region europe] [--scope ...] [--include-periphery])',
    '  trait-map                         Compute geographic & temporal Trait Map Kriging surface and group breakdown ([--trait slc24a5_light_skin] [--epoch modern] [--region europe] [--scope ...] [--granularity parent|subgroup] [--include-periphery] [--include-grid] [--extended] [--limit 15])',
    '  gedmatch                          Convert local K13/K15/K36 admixture tables or CSV lines to simulated G25 ((--input <text> | --file <path>) [--kit A123456])',
    '  estimate-ancestry                 Estimate weighted-average G25 from known ancestry percentages (--input <text> [--label <name>] [--extended])',
    '  genome                            Run 100% local full-genome analysis ((--file <path> | --demo nw_european_m223|balkan_ev13|admixed_eur_eas|admixed_eur_afr))',
    '  identifiability                   Compute Gram kappa(A), collinear pairs, 5-pt ADC sparkline, Frank-Wolfe missing ghosts, and qpAdm R script (--target <id|g25> [--preset ...] [--granularity ...] [--adc 0] [--max-ghosts 5])',
    '  chronology                        Compute IntCal20 radiocarbon window + 61-bin histogram + optional 12-bin closest ancient burial timeline ([--center-year -500] [--half-window 250] [--target <id|g25>] [--scope global])',
    '  duo-phase                         Run local 2-file KING kinship, shared IBS segments, Mendelian duo phasing + parental G25 ghosts, mtDNA macro scan, admixture clock, and sex-bias index ((--primary <path>|--primary-demo <p>) (--relative <path>|--relative-demo <p>))',
    '  atlas                             Compute multi-epoch autosomal/Y-DNA/mtDNA migration arrow atlas or hybrid territory / RGB blend / predominant Y-DNA & mtDNA summary ([--mode migration_atlas|hybrid_territory|rgb_blend|predominant_ydna|predominant_mtdna] [--kind autosomal|ydna|mtdna] [--era ...] [--region europe])',
    '  demographics                      Inspect simulated modern_1900 (47) or modern_2026 (121 regional / 52 cosmopolitan) demographic composites ([--era modern_2026|modern_1900] [--scope ...] [--include-strata] [--query ...] [--limit 40])',
    '  mtdna                             Run lazy 5-mode maternal mtDNA + Sex-Biased Contrast engine ([--mode haplogroups|subclades|diversity|era_shift|dominance|sex_bias] [--epoch modern] [--granularity macro|subclade|ancestral] [--region europe])',
    '  prehistoric-atlas                 Query lazy M26-2 6-slice S1..S5 prehistoric atlas & T-1 -> T lineage vectors ([--mode manifest|horizon_table|support_mask|contact_grid|lineage_vectors|full_timeline] [--slice S3_early_bronze] [--region eurasia])',
    '  rsid-explorer                     Run lazy clean-room local 194-SNP rsID Explorer + 18 PHARMWATCH panels ((--file <path> | --demo <p> | --catalog-only) [--domain ...] [--query ...] [--unlock-sensitive])',
    '  open-basis-pane                   Run lazy PANE split-time bounds, K=2..25 NNLS stability sweep, M-SNP floor, & smartpca .evec/.eval bridge ([--target <id|line>] [--evec-file <p>] [--eval-file <p>] [--snp-count <n>])',
    '  frame-migration                   Run lazy FRAME-Lite (d<=12) directed structured-coalescent asymmetric migration estimator ([--source prehistoric|ancient|modern] [--slice ...] [--epoch ...] [--max-demes 8])',
    '  sex-biased-mobility               Run lazy macro F_ST^Y vs F_ST^mt patrilocality/matrilocality & m_f/m_m lab ([--source prehistoric|corpus] [--slice ...] [--epoch ...] [--estimator weir_cockerham|hudson])',
    '  phylotree-audit                   Run lazy MIT PhyloTree 17.3 rCRS Kulczynski & back-mutation/aDNA-damage auditor (--variants "<list>" | --file <genome> | --demo <p> [--range full|hvr1|hvr1_hvr2])',
    '  m64-shards                        Inspect lazy M64 .ohge v1 Tier 1B pooled shards (96), SHA-256 SRI manifest, and 343 verified peer-reviewed DOIs ([--mode manifest|shard|citations] [--track track_a|track_b] [--epoch ...] [--scope ...] [--query ...] [--limit 25])',
    '  ancient-pathogens                 Query lazy Studio 12 ancient Eurasian paleopathology atlas (OD-N12-04 historical-only) ([--region all|...] [--years-bp <n>] [--hits <k> --skeletons <n>])',
    '  gene-language-entropy             Compute lazy Studio 12 gene-language structural entropy & D_GL discordance ([--scope all|eu|mn|sa|ec|so|af|am] [--dg <0..1> --dl <0..1>] [--baseline-entropy <0..1> --delta-z <n>])',
    '  ghost-ancestors                   Compute lazy Studio 12 genealogical vs genetic ancestors (3,537 cM) & Chang super-ghost equilibrium ([--max-gen 25] [--pop-n 1000000] [--autosomes 22] [--map-morgans 35.37])',
    '  paleodiet-cnv                     Query lazy Studio 12 IsoArcH delta13C/delta15N paleodiet envelopes & AMY1 CNV trajectories ([--d13c <-40..5> --d15n <-5..30>] [--cn-start ... --cn-end ... --t-start-bp ... --t-end-bp ...])',
    '  recombination-atlas               Compute lazy Studio 13 deCODE sex-specific CO/NCO recombination & tract persistence ([--female-meioses 5] [--male-meioses 0] [--segment-mb 10] [--chr 1..22] [--rate-scale 1])',
    '  pangenome-bias                    Inspect lazy Studio 13 HPRC2 pangenome linear-reference bias & ascertainment (OD-N13-02 GRCh37-safe) ([--superpop AFR|AMR|EAS|SAS|EUR] [--linear-pct 78.5] [--pangenome-pct 99.43])',
    '  domesticate-comigration           Query lazy Studio 13 ancient sheep & dog human-domesticate co-migration concordance C_HD ([--species all|ovis_aries|canis_familiaris] [--delta-h <0..1> --delta-d <0..1>])',
    '  adna-taphonomy                    Compute lazy Studio 13 Arrhenius aDNA thermal-age kinetics, sedaDNA enrichment, & M64 regional crosswalk ([--region europe|...] [--temp-c 26] [--burial-age 2000] [--adsorption 0])',
    '  language-atlas                    Query lazy 4-Tier Glottolog 5.4 Language Atlas (496 nodes, 11 checkpoints + early_modern bridge, diachronic anc chains, Glottocode/ISO-639-3, WCAG/CVD swatches, concordance cases) ([--mode summary|nodes|node|lineage|concordance|year] [--tier 1..4] [--epoch S1..modern_2026|early_modern] [--node-id <id>] [--glottocode <code>] [--iso <iso3>] [--query <text>] [--year-ce <yr>])',
    '  genui                             Compile lazy CSP-strict GenUiSceneV1 declarative brief, standalone SVG, Markdown, Print-Out HTML, & #genui= share hash (--source admixture|mtdna|ydna|prehistoric-atlas|demographics|m64-shards|rsid-explorer|pane|frame-lite|phylotree [--format json|svg|markdown|html] [--theme navy-gold-light|navy-gold-dark|chartreuse-light|chartreuse-dark] [--clade <id>] [--focus-composite-id <id>] [--sample-id <id>] [--include-private-coords])',
    '  arg-tree-explorer                 Simulate lazy Studio 14 deterministic Hudson coalescent-with-recombination ARG & succinct edge table (--n <2..12> --length-bp <100..10000000> --rho <0..50> --seed <uint32> [--include-edges])',
    '  archaic-deserts                   Compute lazy Studio 14 Pleistocene archaic tract decay, 45..49 ka pulse dating, purifying-selection ODE, & 5-desert catalog (--mode tract|pulse|ode|catalog ...)',
    '  selection-sv-lab                  Integrate lazy Studio 14 diploid time-variant selection s(t) trajectories & Schloissnig 2025 SV/VNTR blind spots (--mode selection|sv-blindspot|sv-classes|presets ...)',
    ...V310_HELP_LINES,
    ...V320_HELP_LINES,
    ...V330_HELP_LINES,
    '',
    'Global flags:',
    '  --json                            Emit structured JSON output',
    '  --allowed-root <dir>              Restrict local file reads and --prov-out writes to canonical directory via native realpath (overrides OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT)',
    '  --prov-out <path>                 Write deterministic W3C PROV-DM (prov.jsonld) and RO-Crate 1.1 (ro-crate-metadata.json) reproducibility envelopes',
    '  --prov-format both|prov|rocrate   Select provenance output format when --prov-out is set (default: both)',
    '  --prov-timestamp <rfc3339-utc>    Explicit UTC timestamp for provenance envelopes (omit for deterministic epoch)',
    '  --scope <worldScope>              Filter or default region/preset to a WorldScopeId (europe|mena|south_asia|east_asia|southeast_asia|sub_saharan_africa|americas|global)',
    '  --include-periphery               Include adjacent regional periphery groups/clades/anchors where supported',
    `  --extended                        Load optional regional shard or full extended corpus (${FMT_TOTAL_COHORTS} cohorts / ${FMT_TOTAL_INDIVS} individuals) for catalog/closest/kriging/territories/ydna/mtdna/trait-map`,
    '  --help, -h                        Show usage help',
    '  --version, -v                     Show CLI version',
  ].join('\n');
}

async function cmdListEpochs(flags = {}) {
  const extended = Boolean(flags.extended);
  const scope = validateScope(flags.scope);
  const ext = extended ? await loadExtendedCorpus(scope) : null;
  const rawModern = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const rawAncient = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  const modernPool = scope ? g25.filterModernByScope(rawModern, scope) : rawModern;
  const ancientPool = scope ? g25.filterAncientByScope(rawAncient, scope) : rawAncient;
  const epochs = g25.MAP_EPOCH_METADATA.map(meta => {
    const count =
      meta.id === 'modern'
        ? modernPool.length
        : ancientPool.filter(c => g25.cohortMatchesEpoch(c, meta.id)).length;
    const parentGroups = g25.listEpochGroups(meta.id, 'parent', ancientPool, modernPool, scope ?? undefined).length;
    const subgroupCount = g25.listEpochGroups(meta.id, 'subgroup', ancientPool, modernPool, scope ?? undefined).length;
    return {
      id: meta.id,
      label: meta.label,
      approxDate: meta.approxDate,
      defaultPresetId:
        meta.id === 'modern' ? null : g25.epochToPresetId(meta.id, scope ?? 'europe'),
      cohortCount: count,
      parentGroupCount: parentGroups,
      subgroupCount,
    };
  });
  const data = {
    extended,
    ...(scope ? { scope } : {}),
    count: epochs.length,
    epochs,
    ...(ext ? { extendedStats: ext.EXTENDED_CORPUS_STATS } : {}),
  };
  const lines = [
    `Epochs (5${scope ? `, scope=${scope}` : ''}${extended ? ', extended corpus' : ''}):`,
    ...epochs.map(
      e =>
        `  ${e.id.padEnd(14)} ${e.label.padEnd(42)} cohorts=${String(e.cohortCount).padStart(4)}  preset=${e.defaultPresetId ?? 'none'}`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

async function cmdCatalog(flags) {
  const kind = validateEnum(
    flags.kind ?? 'epochs',
    new Set(['scopes', 'epochs', 'groups', 'trait_maps', 'modern_populations', 'ancient_cohorts', 'stats', 'license_meta', 'license-meta', 'm64_shards', 'm64-shards']),
    '--kind',
  );
  if (kind === 'm64_shards' || kind === 'm64-shards') {
    const m64 = await loadM64ManifestModule();
    return {
      data: { kind: 'm64_shards', manifest: m64.M64_SHARD_MANIFEST },
      text: `M64 .ohge v1 Tier 1B shards (${m64.M64_SHARD_MANIFEST.totalShards} shards, ${m64.M64_SHARD_MANIFEST.totalOhgeBytes} B raw): Track A ${m64.M64_SHARD_MANIFEST.trackA.totalRows} pooled (${m64.M64_SHARD_MANIFEST.trackA.totalIndividuals} ind.), Track B ${m64.M64_SHARD_MANIFEST.trackB.totalRows} pooled (${m64.M64_SHARD_MANIFEST.trackB.totalIndividuals} burials), ${m64.M64_SHARD_MANIFEST.combinedUniqueDois} verified DOIs.`,
    };
  }
  if (kind === 'license_meta' || kind === 'license-meta') {
    const lm = await loadLicenseMetaModule();
    const rawQ = typeof flags.query === 'string' ? flags.query.trim().toLowerCase() : '';
    const list = rawQ
      ? lm.DATASET_LICENSE_LIST.filter(m =>
          `${m.datasetId} ${m.title} ${m.spdx} ${m.subpaths.join(' ')}`.toLowerCase().includes(rawQ),
        )
      : lm.DATASET_LICENSE_LIST;
    return {
      data: {
        kind: 'license_meta',
        commercialSafeSpdxIds: lm.COMMERCIAL_SAFE_SPDX_IDS,
        count: list.length,
        datasets: list,
      },
      text: `Dataset license provenance (${list.length} commercial-safe records):\n${list.map(m => `  ${m.datasetId.padEnd(26)} ${m.spdx.padEnd(12)} v${m.version.padEnd(8)} ${m.subpaths.join(', ')}`).join('\n')}`,
    };
  }
  const extended = Boolean(flags.extended);
  const scope = validateScope(flags.scope);

  if (kind === 'trait_maps') {
    const maps = requireEngineExport('TRAIT_MAP_CATALOG').map(t => ({
      id: t.id,
      rsid: t.rsid,
      gene: t.gene,
      derivedAllele: t.derivedAllele,
      title: t.title,
      parentDomain: t.parentDomain,
      traitSubgroup: t.traitSubgroup,
      colorHex: t.colorHex,
      citationIds: t.citationIds,
    }));
    return {
      data: { kind, count: maps.length, traitMaps: maps },
      text: `Trait Maps (${maps.length}):\n${maps.map(m => `  ${m.id.padEnd(26)} ${m.rsid.padEnd(13)} ${m.gene.padEnd(10)} ${m.title}`).join('\n')}`,
    };
  }

  if (kind === 'scopes') {
    const shards = extended ? await loadShardsModule() : null;
    const scopes = g25.WORLD_SCOPES.map(ws => {
      if (shards) {
        if (ws.id === 'global') {
          return {
            ...ws,
            modernCount: shards.SHARD_COMBINED_STATS.totalModernCount,
            ancientCount: shards.SHARD_COMBINED_STATS.totalAncientCount,
          };
        }
        const entry = shards.CORPUS_SHARD_MANIFEST.regions[ws.id];
        return {
          ...ws,
          modernCount: entry.totalModernCount,
          ancientCount: entry.totalAncientCount,
        };
      }
      return {
        ...ws,
        modernCount: g25.filterModernByScope(g25.MODERN_POPULATIONS, ws.id).length,
        ancientCount: g25.filterAncientByScope(g25.ANCIENT_COHORTS, ws.id).length,
      };
    });
    return {
      data: { kind, extended, count: scopes.length, scopes },
      text: `World scopes (${scopes.length}):\n${scopes.map(s => `  ${s.id.padEnd(20)} ${s.label.padEnd(28)} mod=${String(s.modernCount).padStart(4)} anc=${String(s.ancientCount).padStart(4)} preset=${s.defaultPresetId}`).join('\n')}`,
    };
  }
  if (kind === 'epochs') return cmdListEpochs(flags);
  if (kind === 'groups') return cmdListGroups(flags);
  if (kind === 'stats') {
    const shards = await loadShardsModule();
    const data = {
      kind,
      extended: true,
      stats: shards.SHARD_COMBINED_STATS,
      manifest: shards.CORPUS_SHARD_MANIFEST,
    };
    const st = shards.SHARD_COMBINED_STATS;
    const text = `Extended corpus: ${st.totalCombinedCount} total (${st.totalModernCount} modern, ${st.totalAncientCount} ancient, n=${st.totalIndividuals})`;
    return { data, text };
  }
  const ext = extended ? await loadExtendedCorpus(scope) : null;
  const rawModern = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const rawAncient = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  const modernPool = scope ? g25.filterModernByScope(rawModern, scope) : rawModern;
  const ancientPool = scope ? g25.filterAncientByScope(rawAncient, scope) : rawAncient;
  const query = typeof flags.query === 'string' ? g25.foldSearchText(flags.query.trim()) : '';
  const limit = parsePositiveInt(flags.limit, 50, 1, 500, '--limit');
  if (kind === 'modern_populations') {
    const filtered = query
      ? modernPool.filter(p =>
          g25.foldSearchText(`${p.id} ${p.display} ${p.country} ${p.macroGroup} ${p.subgroup ?? ''}`).includes(query),
        )
      : modernPool;
    const rows = filtered.slice(0, limit).map(p => ({
      id: p.id,
      display: p.display,
      country: p.country,
      macroGroup: p.macroGroup,
      subgroup: p.subgroup ?? null,
      worldScope: p.worldScope ?? null,
      lat: p.lat,
      lon: p.lon,
      n: p.n ?? null,
      citationId: p.citationId ?? null,
    }));
    return {
      data: { kind, extended, ...(scope ? { scope } : {}), total: filtered.length, returned: rows.length, populations: rows },
      text: `Modern populations (${extended ? 'extended' : 'core'}: showing ${rows.length}/${filtered.length}):\n${rows.map(r => `  ${r.id.padEnd(28)} ${r.display} [${r.country}, ${r.macroGroup}]`).join('\n')}`,
    };
  }
  // ancient_cohorts
  const epochFilter = flags.epoch
    ? validateEnum(flags.epoch, VALID_ANCIENT_EPOCHS, '--epoch')
    : null;
  const byEra = epochFilter
    ? ancientPool.filter(c => g25.cohortMatchesEpoch(c, epochFilter))
    : ancientPool;
  const filtered = query
    ? byEra.filter(c =>
        g25.foldSearchText(`${c.id} ${c.display} ${c.region} ${c.parentGroup} ${c.subgroup}`).includes(query),
      )
    : byEra;
  const rows = filtered.slice(0, limit).map(c => ({
    id: c.id,
    display: c.display,
    region: c.region,
    parentGroup: c.parentGroup,
    subgroup: c.subgroup,
    epoch: c.epoch ?? null,
    worldScope: c.worldScope ?? null,
    n: c.n,
    citationId: c.citationId,
  }));
  return {
    data: { kind, extended, ...(scope ? { scope } : {}), epoch: epochFilter ?? 'all', total: filtered.length, returned: rows.length, cohorts: rows },
    text: `Ancient cohorts (${extended ? 'extended' : 'core'}: showing ${rows.length}/${filtered.length}):\n${rows.map(r => `  ${r.id.padEnd(32)} ${r.display} [${r.region}, ${r.parentGroup}]`).join('\n')}`,
  };
}

async function cmdListGroups(flags) {
  const epochRaw = flags.epoch ?? 'iron_age';
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const scope = validateScope(flags.scope);
  const includePeriphery = Boolean(flags['include-periphery']);
  const extended = Boolean(flags.extended);
  const ext = extended ? await loadExtendedCorpus(scope, includePeriphery) : null;
  const modernPool = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const ancientPool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  let groups;
  if (epochRaw === 'all') {
    const scopedAncient = scope ? g25.filterAncientByScope(ancientPool, scope, includePeriphery) : ancientPool;
    groups = g25.listAvailableGroups(granularity, scopedAncient);
  } else {
    const epoch = validateEnum(epochRaw, VALID_EPOCHS, '--epoch');
    groups = g25.listEpochGroups(epoch, granularity, ancientPool, modernPool, scope ?? undefined, includePeriphery);
  }
  const data = {
    extended,
    includePeriphery,
    ...(scope ? { scope } : {}),
    epoch: epochRaw,
    granularity,
    count: groups.length,
    groups,
  };
  const lines = [
    `Comparison groups (epoch=${epochRaw}, granularity=${granularity}${scope ? `, scope=${scope}` : ''}, total=${groups.length}${includePeriphery ? ', +periphery' : ''}${extended ? ', extended' : ''}):`,
    ...groups.map(
      g =>
        `  ${g.group.padEnd(32)} parent=${g.parentGroup.padEnd(24)} cohorts=${String(g.cohortCount).padStart(3)}  n=${g.sampleCount}`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

function cmdListHaplogroups(flags) {
  const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
  const scope = validateScope(flags.scope) ?? 'europe';
  const includePeriphery = Boolean(flags['include-periphery']);
  const entries = g25.getHaplogroupKey(granularity, scope, includePeriphery).map(e => ({
    id: e.id,
    label: e.label,
    macroGroup: e.macroGroup,
    isMacro: e.isMacro,
    synonyms: e.synonyms,
    associatedLabel: e.associatedLabel,
    geographicPeak: e.geographicPeak,
    horizon: e.horizon,
    color: e.color,
    ink: e.ink,
    worldScopes: e.worldScopes,
  }));
  const data = {
    granularity,
    scope,
    includePeriphery,
    count: entries.length,
    caveat: g25.YDNA_INTERPRETIVE_CAVEAT,
    haplogroups: entries,
  };
  const lines = [
    `Y-DNA Haplogroups (granularity=${granularity}, scope=${scope}${includePeriphery ? ', +periphery' : ''}, total=${entries.length}):`,
    ...entries.map(
      e =>
        `  ${e.id.padEnd(14)} ${e.color}  ${e.label.padEnd(28)} [${e.synonyms.slice(0, 3).join(', ')}]`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

function cmdListTraits(flags) {
  const catalog = requireEngineExport('TRAITS_CATALOG');
  const category = flags.category
    ? validateEnum(flags.category, VALID_TRAIT_CATEGORIES, '--category')
    : null;
  const filtered = category ? catalog.filter(t => t.category === category) : catalog;
  const traits = filtered.map(t => ({
    rsid: t.rsid,
    gene: t.gene,
    chrom: t.chrom,
    posHg19: t.posHg19,
    ref: t.ref,
    alt: t.alt,
    category: t.category,
    parentDomain: t.parentDomain,
    traitSubgroup: t.traitSubgroup,
    notableMode: t.notableMode,
    title: t.title,
    effectAllele: t.effectAllele,
    citationId: t.citationId,
    sourceDatabase: t.sourceDatabase,
  }));
  const data = {
    category: category ?? 'all',
    count: traits.length,
    traits,
  };
  const lines = [
    `Traits catalog (category=${category ?? 'all'}, total=${traits.length}):`,
    ...traits.map(
      t =>
        `  ${t.rsid.padEnd(13)} ${t.gene.padEnd(12)} ${t.parentDomain.padEnd(28)} ${t.title}`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

function cmdAdmixture(flags) {
  const target = resolveTarget(flags.target);
  const scope = validateScope(flags.scope);
  const preset = validatePreset(flags.preset, scope);
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const adc = parseAdc(flags.adc);
  const excludedGroups = parseCsvList(flags.exclude);
  const includePeriphery = Boolean(flags['include-periphery']);
  const explicitAdded = parseCsvList(flags.add);
  const peripheryAdded = includePeriphery
    ? resolvePeripheryAddedGroups(preset, granularity, scope, excludedGroups)
    : [];
  const addedGroups = [...new Set([...explicitAdded, ...peripheryAdded])];

  const bundle = g25.buildCustomPresetSources(preset, granularity, {
    excludedGroups,
    addedGroups,
  });
  if (bundle.sources.length === 0) {
    throw new CliError(
      'No source cohorts remain after applying --exclude / --add filters.',
      'EMPTY_SOURCES',
    );
  }

  const fit = g25.fitAdmixture(bundle.sources, target.coords, target.label, adc, bundle.groupOrder);
  const sortedShares = [...fit.shares].sort((a, b) => b.share - a.share);

  let diff = null;
  if (bundle.removedGroups.length > 0 || bundle.addedGroups.length > 0) {
    const baseBundle = g25.buildPresetSources(preset, granularity);
    const baseFit = g25.fitAdmixture(
      baseBundle.sources,
      target.coords,
      target.label,
      adc,
      baseBundle.groupOrder,
    );
    diff = g25.compareAdmixtureFits(baseFit, fit);
  }

  const data = {
    target: {
      label: target.label,
      sourceKind: target.sourceKind,
      id: target.id,
      looksUnscaled: target.looksUnscaled,
    },
    preset,
    granularity,
    adc,
    includePeriphery,
    activeGroups: bundle.activeGroups,
    removedGroups: bundle.removedGroups,
    addedGroups: bundle.addedGroups,
    distance: Number(fit.distance.toFixed(6)),
    distancePct: Number((fit.distance * 100).toFixed(4)),
    shares: sortedShares.map(s => ({
      group: s.group,
      share: Number(s.share.toFixed(6)),
      pct: Number((s.share * 100).toFixed(2)),
      sampleCount: s.sampleCount,
    })),
    topSamples: fit.sampleWeights.slice(0, 10).map(item => ({
      id: item.sample.id,
      label: item.sample.label,
      group: item.sample.group,
      weight: Number(item.weight.toFixed(6)),
    })),
    ...(diff ? { diff } : {}),
  };

  const lines = [
    `Target: ${target.label}${target.looksUnscaled ? ' [WARNING: coordinates look unscaled]' : ''}`,
    `Model: ${preset} (${granularity}, ADC=${adc}x)`,
    `Distance: ${(fit.distance * 100).toFixed(4)}% (${fit.distance.toFixed(6)})`,
    ...sortedShares
      .filter(s => s.share >= 0.0005)
      .map(s => `  ${(s.share * 100).toFixed(1).padStart(5)}%  ${s.group}`),
  ];
  return { data, text: lines.join('\n') };
}

function cmdGhost(flags) {
  const target = resolveTarget(flags.target);
  const subtractGroup = typeof flags.subtract === 'string' ? flags.subtract.trim() : '';
  if (!subtractGroup) {
    throw new CliError('Missing required --subtract <group> flag.', 'MISSING_SUBTRACT_GROUP');
  }
  const scope = validateScope(flags.scope);
  const preset = validatePreset(flags.preset, scope);
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const adc = parseAdc(flags.adc);
  const excludedGroups = parseCsvList(flags.exclude);
  const addedGroups = parseCsvList(flags.add);

  const bundle = g25.buildCustomPresetSources(preset, granularity, {
    excludedGroups,
    addedGroups,
  });
  if (bundle.sources.length === 0) {
    throw new CliError('No source cohorts available for ghost calculation.', 'EMPTY_SOURCES');
  }

  const baseFit = g25.fitAdmixture(bundle.sources, target.coords, target.label, adc, bundle.groupOrder);
  const outcome = g25.computeGhostProfile(bundle.sources, baseFit, target.coords, subtractGroup, adc);

  if (!outcome.ok) {
    throw new CliError(
      `Ghost subtraction failed for "${subtractGroup}": ${outcome.reason} (share=${(outcome.share * 100).toFixed(2)}%).`,
      `GHOST_${outcome.reason.toUpperCase()}`,
      { reason: outcome.reason, share: outcome.share, availableGroups: bundle.activeGroups },
    );
  }

  const ghostG25Line = g25.formatG25Line(outcome.ghostLabel, outcome.ghostCoords, 6);
  const ghostShares = [...outcome.ghostFit.shares]
    .sort((a, b) => b.share - a.share)
    .map(s => ({
      group: s.group,
      share: Number(s.share.toFixed(6)),
      pct: Number((s.share * 100).toFixed(2)),
      sampleCount: s.sampleCount,
    }));

  const data = {
    ok: true,
    target: target.label,
    preset,
    granularity,
    adc,
    subtractedGroup: outcome.subtractedGroup,
    subtractedShare: Number(outcome.subtractedShare.toFixed(6)),
    subtractedPct: Number((outcome.subtractedShare * 100).toFixed(2)),
    baseDistance: Number(baseFit.distance.toFixed(6)),
    ghostLabel: outcome.ghostLabel,
    ghostDistance: Number(outcome.ghostFit.distance.toFixed(6)),
    ghostG25Line,
    ghostCoords: outcome.ghostCoords,
    ghostShares,
  };

  const lines = [
    `Target: ${target.label}`,
    `Subtracted: ${outcome.subtractedGroup} (${(outcome.subtractedShare * 100).toFixed(1)}%)`,
    `Ghost Label: ${outcome.ghostLabel}`,
    `Ghost Distance: ${(outcome.ghostFit.distance * 100).toFixed(4)}% (${outcome.ghostFit.distance.toFixed(6)})`,
    ...ghostShares
      .filter(s => s.share >= 0.0005)
      .map(s => `  ${s.pct.toFixed(1).padStart(5)}%  ${s.group}`),
    '',
    ghostG25Line,
  ];
  return { data, text: lines.join('\n') };
}

async function cmdClosest(flags) {
  const extended = Boolean(flags.extended);
  const scope = validateScope(flags.scope);
  const ext = extended ? await loadExtendedCorpus(scope) : null;
  const target = resolveTarget(flags.target, ext);
  const period = validateEnum(flags.period ?? 'all', VALID_PERIODS, '--period');
  const limit = parsePositiveInt(flags.limit, 10, 1, 500, '--limit');
  const metric = validateEnum(flags.metric ?? 'euclidean', new Set(['euclidean', 'mahalanobis']), '--metric');
  const useIndex = validateEnum(flags['use-index'] ?? 'auto', new Set(['auto', 'balltree', 'bruteforce']), '--use-index');
  const query = typeof flags.query === 'string' ? flags.query.trim() : '';

  const rawModern = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const rawAncient = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  const modPool = scope ? g25.filterModernByScope(rawModern, scope) : rawModern;
  const ancPool = scope ? g25.filterAncientByScope(rawAncient, scope) : rawAncient;
  const references = g25.buildDefaultReferenceList(modPool, ancPool);
  let matches;
  let indexMeta = null;
  if (metric !== 'euclidean' || useIndex !== 'auto' || references.length >= 2048) {
    const mi = await loadMetricIndexModule();
    const filtered = mi.filterClosestReferences(references, period, query || undefined);
    const diagPrecision = metric === 'mahalanobis' && filtered.length > 0 ? mi.computeDiagonalPrecision(filtered.map(r => r.coords)) : undefined;
    const ranked = mi.rankClosestReferences(filtered, [target.coords], limit, { metric, diagPrecision, useIndex });
    matches = ranked.runs[0].matches;
    if (metric !== 'euclidean' || useIndex !== 'auto') {
      indexMeta = { metric: ranked.metric, indexKind: ranked.indexKind, nodesVisited: ranked.runs[0].nodesVisited, distanceEvaluations: ranked.runs[0].distanceEvaluations, prunedNodes: ranked.runs[0].prunedNodes };
    }
  } else {
    matches = g25.computeClosestPopulations(target.coords, references, { period, query: query || undefined, limit });
  }

  const rows = matches.map((m, idx) => ({
    rank: idx + 1,
    distance: Number(m.distance.toFixed(6)),
    id: m.entry.id,
    display: m.entry.display,
    country: m.entry.country,
    kind: m.entry.kind,
    period: m.entry.period,
    dateRange: m.entry.dateRange,
    groupLabel: m.entry.groupLabel,
    citationId: m.entry.citationId ?? null,
    yHaplogroups: m.entry.yHaplogroups ?? null,
  }));

  const data = {
    target: target.label,
    extended,
    corpusSize: references.length,
    period,
    query: query || null,
    limit,
    ...(indexMeta ? { indexMeta } : {}),
    count: rows.length,
    matches: rows,
  };

  const lines = [
    `Closest populations for ${target.label} (period=${period}${extended ? ', extended' : ''}${query ? `, query="${query}"` : ''}):`,
    ...rows.map(
      r =>
        `  ${String(r.rank).padStart(2)}. ${r.distance.toFixed(6)}  ${r.display} [${r.country}, ${r.kind}]`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

async function cmdKriging(flags) {
  const extended = Boolean(flags.extended);
  const scope = validateScope(flags.scope);
  const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
  const era = validateEnum(flags.era ?? 'indigenous', VALID_MODERN_ERAS, '--era');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const maxDist = parseMaxDist(flags['max-dist']);
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const excludedGroups = parseCsvList(flags.exclude);
  const includeGrid = Boolean(flags['include-grid']);
  const includePrehistoric = Boolean(flags['include-prehistoric']);
  const includePeriphery = Boolean(flags['include-periphery']);
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
  const target = resolveTarget(flags.target, ext);
  const eraPopulations =
    epoch === 'modern' && era !== 'indigenous'
      ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
      : ext
        ? ext.ALL_MODERN_POPULATIONS
        : undefined;

  const grid = g25.computeEpochKrigingHeatmap(target.coords, epoch, region, maxDist, {
    granularity,
    excludedGroups,
    includePrehistoric,
    ...(scope ? { worldScope: includePeriphery ? 'global' : scope } : {}),
    ...(eraPopulations ? { populations: eraPopulations } : {}),
    ...(ext ? { cohorts: ext.ALL_ANCIENT_COHORTS } : {}),
  });

  const stats = summarizeGridField(grid.values, grid.landMask);
  const nearestAnchors = [...grid.anchors]
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 12)
    .map(a => ({
      id: a.id,
      display: a.display,
      country: a.country,
      lat: a.lat,
      lon: a.lon,
      distance: Number(a.distance.toFixed(6)),
      group: a.group ?? null,
      dateRange: a.dateRange ?? null,
      citationId: a.citationId ?? null,
    }));

  const data = {
    target: target.label,
    extended,
    includePeriphery,
    epoch,
    era,
    region: grid.region,
    maxDist,
    granularity,
    bounds: grid.bounds,
    cols: grid.cols,
    rows: grid.rows,
    landCells: stats.landCells,
    minDist: Number(grid.minDist.toFixed(6)),
    maxDistObserved: Number(grid.maxDist.toFixed(6)),
    meanLandDist: stats.meanLandValue,
    contourCount: grid.contours.length,
    contourStep: grid.contourStep,
    totalAnchors: grid.anchors.length,
    nearestAnchors,
    elapsedMs: grid.elapsedMs,
    ...(includeGrid
      ? {
          values: Array.from(grid.values, v => (Number.isFinite(v) ? Number(v.toFixed(6)) : null)),
          landMask: Array.from(grid.landMask),
        }
      : {}),
  };

  const lines = [
    `Kriging summary for ${target.label} (epoch=${epoch}, region=${grid.region}${extended ? ', extended' : ''}, ${grid.cols}x${grid.rows}, ${grid.elapsedMs} ms)`,
    `Distance range: min=${grid.minDist.toFixed(6)}, max=${grid.maxDist.toFixed(6)}, contours=${grid.contours.length} (step=${grid.contourStep})`,
    'Nearest 12 anchors:',
    ...nearestAnchors.map(
      (a, idx) =>
        `  ${String(idx + 1).padStart(2)}. ${a.distance.toFixed(6)}  ${a.display} (${a.country}) [${a.lat.toFixed(2)}, ${a.lon.toFixed(2)}]`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

function cmdPies(flags) {
  const scope = validateScope(flags.scope);
  const epoch = validateEnum(flags.epoch ?? flags['map-epoch'] ?? 'modern', VALID_EPOCHS, '--epoch');
  const era = validateEnum(flags.era ?? 'indigenous', VALID_MODERN_ERAS, '--era');
  const basis = validateEnum(flags.basis ?? flags['source-basis'] ?? 'iron_age', VALID_EPOCHS, '--basis');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const limit = parsePositiveInt(flags.limit, 25, 1, 500, '--limit');
  const adcPenalty = parseAdc(flags.adc);
  const excludedGroups = parseCsvList(flags.exclude);
  const addedGroups = parseCsvList(flags.add);
  const includePeriphery = Boolean(flags['include-periphery']);
  const eraPopulations =
    epoch === 'modern' && era !== 'indigenous'
      ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
      : undefined;

  const allPoints = g25.computeMapAncestryPies(
    epoch,
    basis,
    region,
    {
      granularity,
      worldScope: scope ?? undefined,
      includePeriphery,
      excludedGroups,
      addedGroups,
      adcPenalty,
    },
    g25.ANCIENT_COHORTS,
    eraPopulations ?? g25.MODERN_POPULATIONS,
  );

  const points = allPoints.slice(0, limit).map(p => ({
    id: p.id,
    display: p.display,
    country: p.country,
    lat: p.lat,
    lon: p.lon,
    groupLabel: p.groupLabel,
    dateRange: p.dateRange ?? null,
    citationId: p.citationId ?? null,
    distance: Number(p.distance.toFixed(6)),
    slices: p.slices.map(s => ({
      key: s.key,
      share: Number(s.share.toFixed(4)),
      pct: Number((s.share * 100).toFixed(1)),
    })),
  }));

  const data = {
    mapEpoch: epoch,
    era,
    sourceBasis: basis,
    region,
    granularity,
    includePeriphery,
    totalPoints: allPoints.length,
    returnedPoints: points.length,
    points,
  };

  const lines = [
    `Ancestry pies (epoch=${epoch}, era=${era}, basis=${basis}, region=${region}, granularity=${granularity}, showing ${points.length}/${allPoints.length}):`,
    ...points.map(p => {
      const top = p.slices
        .slice(0, 3)
        .map(s => `${s.key} ${s.pct.toFixed(1)}%`)
        .join(', ');
      return `  ${p.display.padEnd(36)} dist=${p.distance.toFixed(4)}  ${top}`;
    }),
  ];
  return { data, text: lines.join('\n') };
}

async function cmdYdna(flags) {
  const scope = validateScope(flags.scope);
  const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const includePeriphery = Boolean(flags['include-periphery']);
  const extended = Boolean(flags.extended);
  const rawClades = parseCsvList(flags.clades);
  const granularity = inferHaploGranularity(rawClades, flags.granularity);
  const defaultClades = scope
    ? g25.getHaplogroupKey(granularity, scope, includePeriphery).slice(0, 4).map(k => k.id)
    : granularity === 'macro'
      ? ['R1b']
      : granularity === 'ancestral'
        ? g25.getHaplogroupKey('ancestral', 'europe').slice(0, 3).map(k => k.id)
        : ['I1-M253', 'R1b-U106', 'I2a2a-M223', 'R1a-Z284'];
  const cladeIds = validateCladeIds(rawClades.length > 0 ? rawClades : defaultClades, granularity);
  const includeGrid = Boolean(flags['include-grid']);
  const includePrehistoric = Boolean(flags['include-prehistoric']);
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;

  const res = g25.computeMultiHaplogroupKriging(cladeIds, epoch, granularity, region, {
    includePrehistoric,
    ...(ext ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
  });
  const cladeSet = new Set(res.cladeIds);
  const stats = summarizeGridField(res.values, res.landMask);

  const rankedPoints = res.points
    .map(p => {
      let combinedShare = 0;
      for (const s of p.slices) {
        if (cladeSet.has(s.key)) combinedShare += s.share;
      }
      return {
        id: p.id,
        display: p.display,
        country: p.country,
        lat: p.lat,
        lon: p.lon,
        groupLabel: p.groupLabel,
        dateRange: p.dateRange ?? null,
        combinedShare: Number(Math.min(1, combinedShare).toFixed(4)),
        combinedPct: Number((Math.min(1, combinedShare) * 100).toFixed(1)),
        dominantClade: p.dominantClade,
        dominantShare: Number(p.dominantShare.toFixed(4)),
      };
    })
    .sort((a, b) => b.combinedShare - a.combinedShare);

  const topPoints = rankedPoints.slice(0, 15);
  const data = {
    cladeId: res.cladeId,
    cladeIds: res.cladeIds,
    epoch: res.epoch,
    granularity: res.granularity,
    region: res.region,
    includePeriphery,
    extended,
    bounds: res.bounds,
    cols: res.cols,
    rows: res.rows,
    landCells: stats.landCells,
    minFreq: Number(res.minFreq.toFixed(4)),
    maxFreq: Number(res.maxFreq.toFixed(4)),
    meanLandFreq: stats.meanLandValue,
    contourCount: res.contours.length,
    contourStep: res.contourStep,
    totalPoints: res.points.length,
    topPoints,
    caveat: g25.YDNA_INTERPRETIVE_CAVEAT,
    elapsedMs: res.elapsedMs,
    ...(includeGrid
      ? {
          values: Array.from(res.values, v => (Number.isFinite(v) ? Number(v.toFixed(5)) : null)),
          landMask: Array.from(res.landMask),
        }
      : {}),
  };

  const lines = [
    `Y-DNA heatmap: ${res.cladeId} (epoch=${res.epoch}, granularity=${res.granularity}, region=${res.region}, ${res.elapsedMs} ms)`,
    `Frequency range: ${(res.minFreq * 100).toFixed(1)}% to ${(res.maxFreq * 100).toFixed(1)}%, contours=${res.contours.length}`,
    'Top 15 points by combined share:',
    ...topPoints.map(
      (p, idx) =>
        `  ${String(idx + 1).padStart(2)}. ${p.combinedPct.toFixed(1).padStart(5)}%  ${p.display} (${p.country})`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

function cmdListHistorical() {
  const figs = requireEngineExport('HISTORICAL_FIGURES');
  const note = requireEngineExport('HISTORICAL_FIGURES_SCHOLARLY_NOTE');
  const items = figs.map(f => ({
    id: f.id,
    name: f.name,
    era: f.era,
    dateRange: f.dateRange,
    region: f.region,
    sampleCode: f.sampleCode,
    yHaplogroup: f.yHaplogroup,
    mtDna: f.mtDna,
    citationId: f.citationId,
  }));
  const lines = items.map(f => `- ${f.id}: ${f.name} (${f.dateRange}, ${f.yHaplogroup})`);
  return {
    data: { count: items.length, note, figures: items },
    text: `Verified Historical Figures (${items.length}):\n${lines.join('\n')}`,
  };
}

async function cmdTerritories(flags) {
  const computePeopleGroupTerritories = requireEngineExport('computePeopleGroupTerritories');
  const extended = Boolean(flags.extended);
  const includePeriphery = Boolean(flags['include-periphery']);
  const scope = validateScope(flags.scope);
  const epoch = validateEnum(flags.epoch ?? 'iron_age', VALID_EPOCHS, '--epoch');
  const era = validateEnum(flags.era ?? 'indigenous', VALID_MODERN_ERAS, '--era');
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
  const effectivePopulations =
    epoch === 'modern' && era !== 'indigenous'
      ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
      : ext
        ? ext.ALL_MODERN_POPULATIONS
        : undefined;
  const grid = computePeopleGroupTerritories(epoch, granularity, region, {
    gridSize: { cols: 84, rows: 54 },
    ...(scope ? { worldScope: scope } : {}),
    includePeriphery,
    ...(ext ? { cohorts: ext.ALL_ANCIENT_COHORTS } : {}),
    ...(effectivePopulations ? { populations: effectivePopulations } : {}),
  });
  const data = {
    extended,
    includePeriphery,
    epoch: grid.epoch,
    era,
    granularity: grid.granularity,
    region: grid.region,
    groupCount: grid.groups.length,
    boundarySegments: grid.boundaries.length,
    methodologyNote: grid.methodologyNote,
    elapsedMs: grid.elapsedMs,
    groups: grid.groups.map(g => ({
      key: g.key,
      color: g.color,
      siteCount: g.siteCount,
      totalN: g.totalN,
      centroidLon: Number(g.centroidLon.toFixed(2)),
      centroidLat: Number(g.centroidLat.toFixed(2)),
    })),
  };
  const lines = data.groups.map(
    g => `- ${g.key}: ${g.siteCount} sites (n=${g.totalN}) @ (${g.centroidLat}, ${g.centroidLon})`,
  );
  return {
    data,
    text: `People Groups Territories (${epoch}, ${granularity}, ${region}): ${data.groupCount} groups, ${data.boundarySegments} boundary segments\n${lines.join('\n')}`,
  };
}

function cmdMigration(flags) {
  const computeMigrationFlow = requireEngineExport('computeMigrationFlow');
  if (!flags.from || !flags.to) {
    throw new CliError(
      'Missing required --from <epoch> and --to <epoch> flags.',
      'MISSING_EPOCHS',
    );
  }
  const scope = validateScope(flags.scope);
  const fromEpoch = validateEnum(flags.from, VALID_EPOCHS, '--from');
  const toEpoch = validateEnum(flags.to, VALID_EPOCHS, '--to');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const effectiveScope = scope ?? (VALID_SCOPES.has(region) ? region : undefined);
  const maxVectors = parsePositiveInt(flags['max-vectors'], 12, 3, 24, '--max-vectors');
  const includeGrid = Boolean(flags['include-grid']);
  const includePeriphery = Boolean(flags['include-periphery']);

  const groupName = typeof flags.group === 'string' ? flags.group.trim() : '';
  const cladesList = parseCsvList(flags.clades);

  if ((groupName && cladesList.length > 0) || (!groupName && cladesList.length === 0)) {
    throw new CliError(
      'Provide exactly one migration target: either --group <name> [--basis <epoch>] OR --clades <csv>.',
      'INVALID_MIGRATION_TARGET',
    );
  }

  let target;
  if (groupName) {
    const sourceBasis = validateEnum(flags.basis ?? fromEpoch, VALID_EPOCHS, '--basis');
    let granularity;
    if (flags.granularity) {
      granularity = validateEnum(flags.granularity, VALID_GRANULARITIES, '--granularity');
    } else {
      const parentSet = new Set(g25.listEpochGroups(sourceBasis, 'parent', g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
      const subSet = new Set(g25.listEpochGroups(sourceBasis, 'subgroup', g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
      if (parentSet.has(groupName)) granularity = 'parent';
      else if (subSet.has(groupName)) granularity = 'subgroup';
      else {
        throw new CliError(
          `Unknown group "${groupName}" for basis epoch "${sourceBasis}". Run "list-groups --epoch ${sourceBasis} --granularity subgroup" to inspect valid groups.`,
          'INVALID_GROUP',
        );
      }
    }
    const validGroups = new Set(g25.listEpochGroups(sourceBasis, granularity, g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
    if (!validGroups.has(groupName)) {
      throw new CliError(
        `Group "${groupName}" is not present in basis epoch "${sourceBasis}" at granularity "${granularity}".`,
        'INVALID_GROUP',
      );
    }
    const adcPenalty = parseAdc(flags.adc);
    target = { kind: 'ancestry', sourceBasis, group: groupName, granularity, adcPenalty };
  } else {
    const granularity = inferHaploGranularity(cladesList, flags.granularity);
    const validated = validateCladeIds(cladesList, granularity);
    target = { kind: 'ydna', cladeIds: validated, granularity };
  }

  const res = computeMigrationFlow(fromEpoch, toEpoch, target, region, {
    maxVectors,
    includePeriphery,
    ...(effectiveScope ? { worldScope: effectiveScope } : {}),
  });
  const data = {
    fromEpoch: res.fromEpoch,
    toEpoch: res.toEpoch,
    targetKind: target.kind,
    targetLabel: res.targetLabel,
    targetColor: res.targetColor,
    region: res.region,
    bounds: res.bounds,
    cols: res.cols,
    rows: res.rows,
    minDelta: Number(res.minDelta.toFixed(4)),
    maxDelta: Number(res.maxDelta.toFixed(4)),
    maxAbsDelta: Number(res.maxAbsDelta.toFixed(4)),
    sourceCores: res.sourceCores.map(c => ({
      label: c.label,
      lon: c.lon,
      lat: c.lat,
      share: Number(c.share.toFixed(4)),
    })),
    vectorCount: res.vectors.length,
    vectors: res.vectors.map(v => ({
      id: v.id,
      fromLabel: v.fromLabel,
      fromLon: v.fromLon,
      fromLat: v.fromLat,
      fromShare: Number(v.fromShare.toFixed(4)),
      toLabel: v.toLabel,
      toLon: v.toLon,
      toLat: v.toLat,
      toShare: Number(v.toShare.toFixed(4)),
      deltaShare: Number(v.deltaShare.toFixed(4)),
      magnitude: Number(v.magnitude.toFixed(4)),
    })),
    elapsedMs: res.elapsedMs,
    ...(includeGrid
      ? {
          deltaValues: Array.from(res.deltaValues, v => (Number.isFinite(v) ? Number(v.toFixed(5)) : null)),
          landMask: Array.from(res.landMask),
        }
      : {}),
  };

  const lines = [
    `Migration flow: ${res.targetLabel} (${res.fromEpoch} -> ${res.toEpoch}, region=${res.region}, ${res.elapsedMs} ms)`,
    `Delta range: ${(res.minDelta * 100).toFixed(1)}% to +${(res.maxDelta * 100).toFixed(1)}%, vectors=${res.vectors.length}`,
    'Source cores:',
    ...res.sourceCores.map(c => `  ${(c.share * 100).toFixed(1).padStart(5)}%  ${c.label}`),
    'Expansion vectors:',
    ...res.vectors.map(
      v =>
        `  ${v.fromLabel} -> ${v.toLabel} (delta +${(v.deltaShare * 100).toFixed(1)}%, to ${(v.toShare * 100).toFixed(1)}%)`,
    ),
  ];
  return { data, text: lines.join('\n') };
}

async function cmdTraitMap(flags) {
  const getTraitMapDescriptor = requireEngineExport('getTraitMapDescriptor');
  const computeTraitMapSurface = requireEngineExport('computeTraitMapSurface');
  const computeTraitGroupBreakdown = requireEngineExport('computeTraitGroupBreakdown');
  const catalog = requireEngineExport('TRAIT_MAP_CATALOG');

  if (flags.trait !== undefined && typeof flags.trait !== 'string') {
    throw new CliError('Flag --trait requires a string value.', 'INVALID_TRAIT_MAP');
  }
  const traitId = flags.trait === undefined ? catalog[0].id : flags.trait.trim();
  const descriptor = traitId ? getTraitMapDescriptor(traitId) : undefined;
  if (!descriptor) {
    throw new CliError(
      `Unknown --trait "${flags.trait ?? ''}". Allowed: ${catalog.map(t => t.id).join(', ')}.`,
      'INVALID_TRAIT_MAP',
    );
  }

  const scope = validateScope(flags.scope);
  const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const effectiveScope = scope ?? (VALID_SCOPES.has(region) ? region : 'global');
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const includePeriphery = Boolean(flags['include-periphery']);
  const includePrehistoric = Boolean(flags['include-prehistoric']);
  const includeGrid = Boolean(flags['include-grid']);
  const extended = Boolean(flags.extended);
  const limit = parsePositiveInt(flags.limit, 15, 1, 200, '--limit');
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;

  const opts = {
    worldScope: effectiveScope,
    includePeriphery,
    includePrehistoric,
    granularity,
    ...(ext ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
  };

  const surface = computeTraitMapSurface(descriptor.id, epoch, region, opts);
  const breakdown = computeTraitGroupBreakdown(descriptor.id, epoch, effectiveScope, opts);
  const stats = summarizeGridField(surface.values, surface.landMask);

  const topPoints = surface.points.slice(0, limit).map(p => ({
    id: p.id,
    display: p.display,
    country: p.country,
    lat: p.lat,
    lon: p.lon,
    groupLabel: p.groupLabel,
    frequency: p.frequency,
    pct: Number((p.frequency * 100).toFixed(1)),
    isColocatedWinner: p.isColocatedWinner,
    colocatedClusterSize: p.colocatedClusterSize,
    dateRange: p.dateRange ?? null,
    citationId: p.citationId ?? null,
  }));

  const data = {
    traitId: surface.traitId,
    rsid: surface.rsid,
    gene: surface.gene,
    derivedAllele: surface.derivedAllele,
    title: surface.title,
    epoch: surface.epoch,
    prevEpoch: breakdown.prevEpoch,
    region: surface.region,
    worldScope: effectiveScope,
    granularity,
    includePeriphery,
    extended,
    bounds: surface.bounds,
    cols: surface.cols,
    rows: surface.rows,
    landCells: stats.landCells,
    minFreq: surface.minFreq,
    maxFreq: surface.maxFreq,
    meanLandFreq: stats.meanLandValue,
    contourCount: surface.contours.length,
    contourStep: surface.contourStep,
    envelopeAnchorCount: surface.envelopeAnchorCount,
    totalPoints: surface.points.length,
    topPoints,
    groups: breakdown.groups,
    citationIds: surface.citationIds,
    methodologyNote: surface.methodologyNote,
    elapsedMs: surface.elapsedMs,
    ...(includeGrid
      ? {
          values: Array.from(surface.values, v => (Number.isFinite(v) ? Number(v.toFixed(5)) : null)),
          landMask: Array.from(surface.landMask),
        }
      : {}),
  };

  const lines = [
    `Trait Map: ${surface.title} [${surface.rsid}-${surface.derivedAllele}, ${surface.gene}] (epoch=${surface.epoch}, region=${surface.region}, ${surface.elapsedMs} ms)`,
    `Derived allele frequency range: ${(surface.minFreq * 100).toFixed(1)}% to ${(surface.maxFreq * 100).toFixed(1)}%, contours=${surface.contours.length}, envelopeAnchors=${surface.envelopeAnchorCount}`,
    `Group breakdown (${granularity}, n=${breakdown.groups.length}):`,
    ...breakdown.groups.slice(0, 12).map(g => {
      const deltaStr =
        g.deltaFromPrevEpoch !== null
          ? ` (delta ${g.deltaFromPrevEpoch >= 0 ? '+' : ''}${(g.deltaFromPrevEpoch * 100).toFixed(1)}% vs ${g.prevEpoch})`
          : '';
      return `  ${(g.meanFreq * 100).toFixed(1).padStart(5)}%  ${g.group} [cohorts=${g.cohortCount}, n=${g.sampleCount}]${deltaStr}`;
    }),
  ];
  return { data, text: lines.join('\n') };
}

function cmdGedmatch(flags) {
  const parseGedmatchAdmixture = requireEngineExport('parseGedmatchAdmixture');
  const convertGedmatchToSimulatedG25 = requireEngineExport('convertGedmatchToSimulatedG25');

  const hasInput = typeof flags.input === 'string' && flags.input.length > 0;
  const hasFile = typeof flags.file === 'string' && flags.file.length > 0;
  if ((hasInput && hasFile) || (!hasInput && !hasFile)) {
    throw new CliError(
      'Provide exactly one of --input <text> or --file <path> for gedmatch conversion.',
      'INVALID_GEDMATCH_INPUT',
    );
  }

  const rawText = hasFile
    ? readLocalFileSafe(flags.file, MAX_TEXT_FILE_BYTES, 'admixture component table', flags).text
    : flags.input;
  const kitNumber = typeof flags.kit === 'string' ? flags.kit : undefined;

  const parsed = parseGedmatchAdmixture(rawText, kitNumber);
  if (!parsed.ok) {
    throw new CliError(parsed.detail, `GEDMATCH_${parsed.reason.toUpperCase()}`, {
      reason: parsed.reason,
    });
  }

  const sim = convertGedmatchToSimulatedG25(parsed);
  const data = {
    ok: true,
    calculator: sim.calculator,
    kitNumber: sim.kitNumber,
    label: sim.label,
    isSimulatedG25: sim.isSimulatedG25,
    rawSum: parsed.rawSum,
    topComponents: sim.topComponents,
    g25Line: sim.g25Line,
    coords: sim.coords,
    disclaimer: sim.disclaimer,
  };

  const lines = [
    `Calculator: ${sim.calculator} (sum=${parsed.rawSum}%)`,
    `Label: ${sim.label} [SIMULATED G25]`,
    `Top components: ${sim.topComponents.map(c => `${c.name} ${c.pct.toFixed(1)}%`).join(', ')}`,
    '',
    sim.g25Line,
    '',
    `Note: ${sim.disclaimer}`,
  ];
  return { data, text: lines.join('\n') };
}

async function cmdEstimateAncestry(flags) {
  const estimateG25FromAncestryText = requireEngineExport('estimateG25FromAncestryText');
  const rawText = typeof flags.input === 'string' && flags.input.trim()
    ? flags.input.trim()
    : typeof flags.text === 'string' && flags.text.trim()
      ? flags.text.trim()
      : '';
  if (!rawText) {
    throw new CliError(
      'Provide --input "<ancestry mix>" (for example: --input "25% Irish 75% ashkenazi jewish").',
      'MISSING_ANCESTRY_INPUT',
    );
  }
  const extended = Boolean(flags.extended);
  const ext = extended ? await loadExtendedCorpus() : null;
  const populations = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const label = typeof flags.label === 'string' && flags.label.trim() ? flags.label.trim() : undefined;
  const res = estimateG25FromAncestryText(rawText, populations, label);
  if (!res.ok) {
    throw new CliError(res.warnings.join(' ') || 'Could not estimate G25 coordinates.', 'ESTIMATE_FAILED', {
      unresolved: res.unresolved.map(u => ({ query: u.rawQuery, suggestions: u.suggestions })),
    });
  }
  const data = {
    ok: true,
    extended,
    label: res.label,
    rawWeightSum: res.rawWeightSum,
    matchedWeightSum: res.matchedWeightSum,
    normalized: res.normalized,
    g25Line: res.formattedG25Line,
    coords: res.coords,
    matches: res.matches.map(m => ({
      query: m.rawQuery,
      rawWeight: m.rawWeight,
      normalizedPct: Number((m.normalizedWeight * 100).toFixed(2)),
      matched: m.matched,
      matchTier: m.matchTier,
      populationId: m.population?.id ?? null,
      display: m.population?.display ?? null,
      resolutionNote: m.resolutionNote,
      error: m.error,
    })),
    warnings: res.warnings,
  };
  const lines = [
    `Estimated G25: ${res.label} (sum=${res.matchedWeightSum}%${res.normalized ? ', normalized to 100%' : ''})`,
    ...data.matches.map(m =>
      m.matched
        ? `  ${m.normalizedPct.toFixed(1).padStart(5)}%  ${m.display} [${m.matchTier}]${m.resolutionNote ? ` - ${m.resolutionNote}` : ''}`
        : `  UNRESOLVED: ${m.query} (${m.error})`,
    ),
    '',
    res.formattedG25Line,
  ];
  return { data, text: lines.join('\n') };
}

function cmdGenome(flags) {
  const analyzeFullGenomeText = requireEngineExport('analyzeFullGenomeText');
  const generateSyntheticDemoGenome = requireEngineExport('generateSyntheticDemoGenome');

  const hasFile = typeof flags.file === 'string' && flags.file.length > 0;
  const hasDemo = typeof flags.demo === 'string' && flags.demo.length > 0;
  if ((hasFile && hasDemo) || (!hasFile && !hasDemo)) {
    throw new CliError(
      `Provide exactly one of --file <path> or --demo <${Array.from(VALID_DEMO_PROFILES).join('|')}>.`,
      'INVALID_GENOME_INPUT',
    );
  }

  let rawText;
  let source;
  if (hasDemo) {
    const profile = validateEnum(flags.demo, VALID_DEMO_PROFILES, '--demo');
    const demoOut = generateSyntheticDemoGenome(profile);
    rawText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
    source = { kind: 'demo', profile };
  } else {
    const fileRes = readLocalFileSafe(flags.file, MAX_GENOME_FILE_BYTES, 'raw genome', flags);
    rawText = fileRes.text;
    source = { kind: 'file', fileName: fileRes.fileName, sizeBytes: fileRes.sizeBytes };
  }

  const analysis = analyzeFullGenomeText(rawText);
  const data = {
    source,
    ...analysis,
  };

  const sharesLine = analysis.painting.genomeWideShares
    .filter(s => s.share >= 0.005)
    .map(s => `${s.label} ${(s.share * 100).toFixed(1)}%`)
    .join(', ');

  const lines = [
    `Local Genome Analysis (${source.kind === 'demo' ? `demo=${source.profile}` : `file=${source.fileName}`}, ${analysis.elapsedMs} ms)`,
    `QC: vendor=${analysis.qc.vendor}, called=${analysis.qc.calledSnps}/${analysis.qc.parsedSnps} SNPs, noCall=${analysis.qc.noCallSnps}, Y=${analysis.qc.hasYChromosome}, mtDNA=${analysis.qc.hasMtDna}`,
    `Chromosome Painting (${analysis.painting.matchedAimCount}/${analysis.painting.totalPanelAims} AIMs across ${analysis.painting.chromosomes.length} autosomes): ${sharesLine || 'none'}`,
    `Y-DNA: ${analysis.ydna.detected ? `${analysis.ydna.deepestCladeLabel ?? analysis.ydna.deepestCladeId} (${analysis.ydna.derivedMarkers}/${analysis.ydna.matchedMarkers} derived)` : 'not detected'}`,
    `Traits matched: ${analysis.traits.length}/${analysis.totalCatalogTraits}`,
    ...analysis.traits.slice(0, 12).map(
      t => `  ${t.rsid.padEnd(12)} ${t.gene.padEnd(10)} ${t.genotype.padEnd(4)} [${t.impact}] ${t.title}: ${t.label}`,
    ),
    '',
    `Privacy: ${analysis.privacyDisclaimer}`,
    `Scope: ${analysis.medicalDisclaimer}`,
  ];
  return { data, text: lines.join('\n') };
}

async function cmdIdentifiability(flags) {
  const computeSourceIdentifiability = requireEngineExport('computeSourceIdentifiability');
  const buildQpAdmRScript = requireEngineExport('buildQpAdmRScript');

  const extended = Boolean(flags.extended);
  const scope = validateScope(flags.scope);
  const ext = extended ? await loadExtendedCorpus(scope) : null;
  const target = resolveTarget(flags.target, ext);
  const preset = validatePreset(flags.preset, scope);
  const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
  const adc = parseAdc(flags.adc);
  const excludedGroups = parseCsvList(flags.exclude);
  const includePeriphery = Boolean(flags['include-periphery']);
  const explicitAdded = parseCsvList(flags.add);
  const peripheryAdded = includePeriphery
    ? resolvePeripheryAddedGroups(preset, granularity, scope, excludedGroups)
    : [];
  const addedGroups = [...new Set([...explicitAdded, ...peripheryAdded])];
  const maxGhostSuggestions = parsePositiveInt(flags['max-ghosts'], 5, 0, 20, '--max-ghosts');
  const rightOutgroups = parseCsvList(flags['right-outgroups']);

  const bundle = g25.buildCustomPresetSources(preset, granularity, {
    excludedGroups,
    addedGroups,
  });
  if (bundle.sources.length === 0) {
    throw new CliError('No source cohorts remain after applying --exclude/--add.', 'EMPTY_SOURCES');
  }

  const candidatePool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  const res = computeSourceIdentifiability(bundle.sources, target.coords, {
    adcPenalty: adc,
    candidatePool,
    maxGhostSuggestions,
    targetLabel: target.label,
  });

  const activeLeft = res.baseFit.shares
    .filter(s => s.share >= 0.01)
    .sort((a, b) => b.share - a.share)
    .map(s => s.group);
  const leftPopulations =
    activeLeft.length > 0 ? activeLeft : res.baseFit.shares.slice(0, 6).map(s => s.group);
  const qpAdmRScript = buildQpAdmRScript(
    target.label,
    leftPopulations,
    rightOutgroups.length > 0 ? rightOutgroups : undefined,
  );

  const data = {
    target: {
      label: target.label,
      sourceKind: target.sourceKind,
      id: target.id,
      looksUnscaled: target.looksUnscaled,
    },
    preset,
    granularity,
    adc,
    includePeriphery,
    extended,
    conditionNumber: Number(res.conditionNumber.toFixed(4)),
    effectiveRank: res.effectiveRank,
    sourceCount: res.sourceCount,
    riskTier: res.riskTier,
    eigenvalues: res.eigenvalues.map(v => Number(v.toFixed(8))),
    collinearPairs: res.collinearPairs,
    adcSparkline: res.adcSparkline.map(pt => ({
      adcPenalty: pt.adcPenalty,
      distance: Number(pt.distance.toFixed(6)),
      topGroup: pt.topGroup,
      topGroupShare: Number(pt.topGroupShare.toFixed(6)),
      activeGroupCount: pt.activeGroupCount,
      maxShareShiftFromBase: Number(pt.maxShareShiftFromBase.toFixed(6)),
    })),
    topGroupStable: res.topGroupStable,
    maxShareShiftAcrossAdc: Number(res.maxShareShiftAcrossAdc.toFixed(6)),
    residualDistance: Number(res.residualDistance.toFixed(6)),
    convexHullContained: res.convexHullContained,
    ensembleSpread: (res.baseFit.ensembleSpread ?? []).map(sp => ({
      group: sp.group,
      mean: Number(sp.mean.toFixed(6)),
      min: Number(sp.min.toFixed(6)),
      max: Number(sp.max.toFixed(6)),
      std: Number(sp.std.toFixed(6)),
    })),
    missingGhostCandidates: res.missingGhostCandidates.map(g => ({
      id: g.id,
      display: g.display,
      parentGroup: g.parentGroup,
      subgroup: g.subgroup,
      region: g.region,
      dateRange: g.dateRange,
      optimalAlpha: Number(g.optimalAlpha.toFixed(6)),
      frankWolfeGradient: Number(g.frankWolfeGradient.toFixed(8)),
      projectedDistance: Number(g.projectedDistance.toFixed(6)),
      deltaDist: Number(g.deltaDist.toFixed(6)),
      relativeReductionPct: g.relativeReductionPct,
    })),
    qpAdmRScript,
    diagnosticNote: res.diagnosticNote,
  };

  const lines = [
    `Source Identifiability: ${target.label} (${preset}, ${granularity}, ADC=${adc}x)`,
    `Condition number kappa(A)=${data.conditionNumber.toFixed(2)}, effectiveRank=${data.effectiveRank}/${data.sourceCount}, riskTier=${data.riskTier}`,
    `Residual distance: ${(res.residualDistance * 100).toFixed(4)}%, convexHullContained=${res.convexHullContained}, topGroupStable=${res.topGroupStable}`,
    `Collinear pairs (${res.collinearPairs.length}): ${res.collinearPairs.slice(0, 5).map(p => `${p.groupA} ~ ${p.groupB} (cos=${p.cosineSimilarity}, d=${p.euclideanDistance})`).join('; ') || 'none'}`,
    `Missing-ghost suggestions (${res.missingGhostCandidates.length}):`,
    ...res.missingGhostCandidates.map(
      g => `  -${g.relativeReductionPct.toFixed(1)}% (alpha=${(g.optimalAlpha * 100).toFixed(1)}%)  ${g.display} [${g.parentGroup}, ${g.dateRange}]`,
    ),
    '',
    res.diagnosticNote,
  ];
  return { data, text: lines.join('\n') };
}

async function cmdChronology(flags) {
  const computeRadiocarbonWindow = requireEngineExport('computeRadiocarbonWindow');
  const computeClosestAncientTimeline = requireEngineExport('computeClosestAncientTimeline');

  const centerYearCe = parsePositiveInt(flags['center-year'], -500, -4500, 1600, '--center-year');
  const halfWindowYears = parsePositiveInt(flags['half-window'], 250, 0, 4000, '--half-window');
  const scope = validateScope(flags.scope) ?? 'global';
  const region = flags.region ? validateEnum(flags.region, VALID_REGIONS, '--region') : undefined;
  const includePeriphery = Boolean(flags['include-periphery']);
  const extended = Boolean(flags.extended);
  const limit = parsePositiveInt(flags.limit, 50, 1, 500, '--limit');
  const topK = parsePositiveInt(flags['top-k'], 3, 1, 20, '--top-k');
  const ext = extended ? await loadExtendedCorpus(scope, includePeriphery) : null;

  const extraOpts = {
    includePeriphery,
    ...(region ? { region } : {}),
    ...(ext ? { extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
  };

  const win = computeRadiocarbonWindow(centerYearCe, halfWindowYears, scope, extraOpts);

  let timeline = null;
  let resolvedTarget = null;
  if (typeof flags.target === 'string' && flags.target.trim().length > 0) {
    resolvedTarget = resolveTarget(flags.target, ext);
    timeline = computeClosestAncientTimeline(resolvedTarget.coords, {
      topK,
      worldScope: scope,
      includePeriphery,
      ...(ext ? { extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
    });
  }

  const data = {
    worldScope: scope,
    ...(region ? { region } : {}),
    includePeriphery,
    extended,
    radiocarbonWindow: {
      centerYearCe: win.centerYearCe,
      halfWindowYears: win.halfWindowYears,
      windowStartCe: win.windowStartCe,
      windowEndCe: win.windowEndCe,
      calibrationCurve: win.calibrationCurve,
      totalSitesInWindow: win.sites.length,
      returnedSites: Math.min(limit, win.sites.length),
      sites: win.sites.slice(0, limit),
      densityHistogram: win.densityHistogram,
      taphonomicNotes: win.taphonomicNotes,
      totalScopedSites: win.totalScopedSites,
      totalScopedIndividuals: win.totalScopedIndividuals,
      elapsedMs: win.elapsedMs,
    },
    closestAncientTimeline: timeline
      ? {
          target: {
            label: resolvedTarget.label,
            sourceKind: resolvedTarget.sourceKind,
            id: resolvedTarget.id,
          },
          topK: timeline.topK,
          worldScope: timeline.worldScope,
          totalEvaluatedSites: timeline.totalEvaluatedSites,
          overallClosest: timeline.overallClosest
            ? {
                ...timeline.overallClosest,
                distance: Number(timeline.overallClosest.distance.toFixed(6)),
              }
            : null,
          bins: timeline.bins.map(b => ({
            ...b,
            matches: b.matches.map(m => ({ ...m, distance: Number(m.distance.toFixed(6)) })),
          })),
          scientificDisclosure: timeline.scientificDisclosure,
          elapsedMs: timeline.elapsedMs,
        }
      : null,
  };

  const activeNotes = win.taphonomicNotes.filter(n => n.activeInWindow);
  const lines = [
    `Radiocarbon Window (${win.calibrationCurve}, scope=${scope}): ${win.windowStartCe} to ${win.windowEndCe} CE (center=${win.centerYearCe} +/- ${win.halfWindowYears} yr)`,
    `Matched sites: ${win.sites.length} of ${win.totalScopedSites} scoped burials (n=${win.totalScopedIndividuals} individuals, ${win.densityHistogram.length} histogram bins)`,
    ...(activeNotes.length > 0
      ? [`Active taphonomic notes: ${activeNotes.map(n => n.title).join('; ')}`]
      : []),
    ...win.sites.slice(0, 10).map(
      s => `  ${String(Math.round(s.midCe)).padStart(6)} CE  ${s.display} [${s.parentGroup}, ${s.dateRange}, n=${s.n}]`,
    ),
  ];
  if (timeline) {
    lines.push(
      '',
      `Closest Ancient Timeline for ${resolvedTarget.label} (${timeline.bins.length} bins, topK=${timeline.topK}):`,
      ...(timeline.overallClosest
        ? [
            `  Overall closest: ${timeline.overallClosest.display} (${timeline.overallClosest.dateRange}, d=${timeline.overallClosest.distance.toFixed(5)})`,
          ]
        : []),
      `  Disclosure: ${timeline.scientificDisclosure}`,
    );
  }
  return { data, text: lines.join('\n') };
}

function cmdDuoPhase(flags) {
  const analyzeDuoGenomes = requireEngineExport('analyzeDuoGenomes');
  const callMtDnaMacroFromGenome = requireEngineExport('callMtDnaMacroFromGenome');
  const analyzeFullGenomeText = requireEngineExport('analyzeFullGenomeText');
  const estimateAdmixtureClock = requireEngineExport('estimateAdmixtureClock');
  const computeSexBiasedAdmixtureIndex = requireEngineExport('computeSexBiasedAdmixtureIndex');
  const generateSyntheticDemoGenome = requireEngineExport('generateSyntheticDemoGenome');

  const hasPrimaryFile = typeof flags.primary === 'string' && flags.primary.length > 0;
  const hasPrimaryDemo = typeof flags['primary-demo'] === 'string' && flags['primary-demo'].length > 0;
  if ((hasPrimaryFile && hasPrimaryDemo) || (!hasPrimaryFile && !hasPrimaryDemo)) {
    throw new CliError(
      `Provide exactly one of --primary <path> or --primary-demo <${Array.from(VALID_DEMO_PROFILES).join('|')}>.`,
      'INVALID_DUO_INPUT',
    );
  }

  const hasRelFile = typeof flags.relative === 'string' && flags.relative.length > 0;
  const hasRelDemo = typeof flags['relative-demo'] === 'string' && flags['relative-demo'].length > 0;
  if ((hasRelFile && hasRelDemo) || (!hasRelFile && !hasRelDemo)) {
    throw new CliError(
      `Provide exactly one of --relative <path> or --relative-demo <${Array.from(VALID_DEMO_PROFILES).join('|')}>.`,
      'INVALID_DUO_INPUT',
    );
  }

  let primaryText;
  let primarySource;
  if (hasPrimaryDemo) {
    const profile = validateEnum(flags['primary-demo'], VALID_DEMO_PROFILES, '--primary-demo');
    const demoOut = generateSyntheticDemoGenome(profile);
    primaryText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
    primarySource = { kind: 'demo', profile };
  } else {
    const fileRes = readLocalFileSafe(flags.primary, MAX_GENOME_FILE_BYTES, 'primary genome', flags);
    primaryText = fileRes.text;
    primarySource = { kind: 'file', fileName: fileRes.fileName, sizeBytes: fileRes.sizeBytes };
  }

  let relativeText;
  let relativeSource;
  if (hasRelDemo) {
    const profile = validateEnum(flags['relative-demo'], VALID_DEMO_PROFILES, '--relative-demo');
    const demoOut = generateSyntheticDemoGenome(profile);
    relativeText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
    relativeSource = { kind: 'demo', profile };
  } else {
    const fileRes = readLocalFileSafe(flags.relative, MAX_GENOME_FILE_BYTES, 'relative genome', flags);
    relativeText = fileRes.text;
    relativeSource = { kind: 'file', fileName: fileRes.fileName, sizeBytes: fileRes.sizeBytes };
  }

  const primaryLabel =
    typeof flags['primary-label'] === 'string' && flags['primary-label'].trim()
      ? flags['primary-label'].trim()
      : 'Primary';
  const relativeLabel =
    typeof flags['relative-label'] === 'string' && flags['relative-label'].trim()
      ? flags['relative-label'].trim()
      : 'Relative';

  const duo = analyzeDuoGenomes(primaryText, relativeText, { primaryLabel, relativeLabel });
  const primaryMtDna = callMtDnaMacroFromGenome(primaryText);
  const relativeMtDna = callMtDnaMacroFromGenome(relativeText);
  const primaryFull = analyzeFullGenomeText(primaryText);
  const admixtureClock = estimateAdmixtureClock(primaryFull.painting.chromosomes);
  const sexBiasedAdmixture = computeSexBiasedAdmixtureIndex(
    primaryFull.painting.genomeWideShares,
    primaryFull.ydna.deepestCladeId,
    primaryMtDna.macroClade,
  );

  const data = {
    sources: { primary: primarySource, relative: relativeSource },
    ...duo,
    primaryMtDna,
    relativeMtDna,
    primaryAdmixtureClock: admixtureClock,
    primarySexBiasedAdmixture: sexBiasedAdmixture,
  };

  const lines = [
    `Local Duo Phasing & Kinship: ${duo.primaryLabel} vs ${duo.relativeLabel}`,
    `KING kinship phi=${duo.kinship.kinshipPhi.toFixed(4)} (${duo.kinship.relationshipClass}), overlap=${duo.kinship.overlapSnps} SNPs, IBS0=${duo.kinship.ibs0Count}`,
    `Shared IBS >= 1 segments (>= 7 cM): count=${duo.segmentCount}, total=${duo.totalSharedCm} cM, longest=${duo.longestSegmentCm} cM`,
    `Duo Phasing: applicable=${duo.duoPhasing.applicable}, phased=${duo.duoPhasing.phasedAimCount}/${duo.duoPhasing.overlappingAimCount} AIMs`,
    `Primary mtDNA: ${primaryMtDna.detected ? `${primaryMtDna.macroClade} (${primaryMtDna.biogeographicHorizon})` : primaryMtDna.note}`,
    `Admixture Clock: ${admixtureClock.estimatedGenerations !== null ? `~${admixtureClock.estimatedGenerations} generations (~${admixtureClock.approxYearsAgo} yr)` : admixtureClock.admixed ? 'outside reliable 12-gen horizon' : 'unadmixed'}`,
    `Sex-Biased Index: ${sexBiasedAdmixture.classification} (discordance=${sexBiasedAdmixture.discordanceIndex})`,
  ];
  return { data, text: lines.join('\n') };
}

async function cmdAtlas(flags) {
  const computeMultiEpochMigrationAtlas = requireEngineExport('computeMultiEpochMigrationAtlas');
  const computeHybridTerritoryMap = requireEngineExport('computeHybridTerritoryMap');
  const computeRgbBlendMap = requireEngineExport('computeRgbBlendMap');
  const computePredominantYdnaMap = requireEngineExport('computePredominantYdnaMap');

  const mode = validateEnum(flags.mode ?? 'migration_atlas', VALID_ATLAS_MODES, '--mode');
  const scope = validateScope(flags.scope);
  const era = validateEnum(flags.era ?? 'indigenous', VALID_MODERN_ERAS, '--era');
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const includePeriphery = Boolean(flags['include-periphery']);
  const includePrehistoric = Boolean(flags['include-prehistoric']);
  const includeGrid = Boolean(flags['include-grid']);
  const extended = Boolean(flags.extended);
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
  const eraPopulations =
    era !== 'indigenous' ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS) : undefined;
  const extraCorpus = ext
    ? {
        ...(eraPopulations ? { populations: eraPopulations } : { extraModern: ext.EXTENDED_MODERN_POPULATIONS }),
        extraAncient: ext.EXTENDED_ANCIENT_COHORTS,
      }
    : eraPopulations
      ? { populations: eraPopulations }
      : {};
  const ancientPool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
  const modernPool = eraPopulations ?? (ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS);
  const gridSize = includeGrid ? { cols: 96, rows: 60 } : { cols: 72, rows: 46 };

  if (mode === 'migration_atlas') {
    const kind = validateEnum(flags.kind ?? 'autosomal', VALID_ATLAS_KINDS, '--kind');
    if (kind === 'mtdna') {
      await ensureMtDnaBaselinesLoaded();
    }
    const stepMode = validateEnum(flags['step-mode'] ?? 'full_chain', VALID_ATLAS_STEP_MODES, '--step-mode');
    const fromEpoch = flags.from ? validateEnum(flags.from, VALID_EPOCHS, '--from') : undefined;
    const toEpoch = flags.to ? validateEnum(flags.to, VALID_EPOCHS, '--to') : undefined;
    if (stepMode === 'single_step') {
      const effectiveFrom = fromEpoch ?? 'iron_age';
      const effectiveTo = toEpoch ?? 'modern';
      const fIdx = g25.CHRONOLOGICAL_EPOCHS.indexOf(effectiveFrom);
      const tIdx = g25.CHRONOLOGICAL_EPOCHS.indexOf(effectiveTo);
      if (effectiveFrom === effectiveTo || fIdx < 0 || tIdx < 0 || fIdx >= tIdx) {
        throw new CliError(
          `Invalid --from "${effectiveFrom}" and --to "${effectiveTo}" for --step-mode single_step: --from must strictly precede --to in chronological order (${g25.CHRONOLOGICAL_EPOCHS.join(' -> ')}).`,
          'INVALID_EPOCH_ORDER',
        );
      }
    }
    const sourceBasis = flags.basis ? validateEnum(flags.basis, VALID_EPOCHS, '--basis') : undefined;
    const maxArrows = parsePositiveInt(flags['max-arrows'], 28, 4, 60, '--max-arrows');
    const adc = parseAdc(flags.adc);
    const rawKeys = parseCsvList(flags.keys);

    let granularity;
    let selectedKeys = rawKeys;
    if (kind === 'ydna') {
      granularity = flags.granularity
        ? validateEnum(flags.granularity, VALID_HAPLO_GRANULARITIES, '--granularity')
        : rawKeys.length > 0
          ? inferHaploGranularity(rawKeys, undefined)
          : 'subclade';
      if (rawKeys.length > 0) {
        selectedKeys = validateCladeIds(rawKeys, granularity);
      }
    } else if (kind === 'mtdna') {
      granularity = flags.granularity
        ? validateEnum(flags.granularity, VALID_HAPLO_GRANULARITIES, '--granularity')
    : rawKeys.length > 0
      ? inferMtDnaGranularity(rawKeys, undefined)
      : 'macro';
      if (rawKeys.length > 0) {
    selectedKeys = validateMtDnaCladeIds(rawKeys, granularity);
      }
    } else {
      granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
      if (rawKeys.length > 0) {
        const epochsToCheck = sourceBasis ? [sourceBasis] : g25.CHRONOLOGICAL_EPOCHS;
        selectedKeys = validateAutosomalKeys(rawKeys, granularity, epochsToCheck, ancientPool, modernPool);
      }
    }

    const res = computeMultiEpochMigrationAtlas(kind, selectedKeys, region, {
      stepMode,
      ...(fromEpoch ? { fromEpoch } : {}),
      ...(toEpoch ? { toEpoch } : {}),
      granularity,
      ...(sourceBasis ? { sourceBasis } : {}),
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      adcPenalty: adc,
      maxArrows,
      gridSize,
      ...extraCorpus,
    });
    const bgStats = summarizeGridField(res.backgroundSurface.values, res.backgroundSurface.landMask);

    const data = {
      mode,
      kind: res.kind,
      stepMode: res.stepMode,
      granularity: res.granularity,
      region: res.region,
      worldScope: res.worldScope,
      extended,
      includePeriphery,
      bounds: res.bounds,
      epochs: res.epochs,
      selectedKeys: res.selectedKeys,
      keyColors: res.keyColors,
      homelandCount: res.homelands.length,
      homelands: res.homelands.map(h => ({
        ...h,
        meanFreq: Number(h.meanFreq.toFixed(4)),
        peakFreq: Number(h.peakFreq.toFixed(4)),
      })),
      arrowCount: res.arrows.length,
      arrows: res.arrows.map(a => ({
        ...a,
        deltaGain: Number(a.deltaGain.toFixed(4)),
        destShare: Number(a.destShare.toFixed(4)),
        sourceShare: Number(a.sourceShare.toFixed(4)),
      })),
      backgroundSummary: {
        cols: res.backgroundSurface.cols,
        rows: res.backgroundSurface.rows,
        landCells: bgStats.landCells,
        minValue: Number(res.backgroundSurface.minValue.toFixed(4)),
        maxValue: Number(res.backgroundSurface.maxValue.toFixed(4)),
        meanLandValue: bgStats.meanLandValue,
      },
      caveatNote: res.caveatNote,
      elapsedMs: res.elapsedMs,
      ...(includeGrid
        ? {
            backgroundValues: Array.from(res.backgroundSurface.values, v => Number(v.toFixed(5))),
            landMask: Array.from(res.backgroundSurface.landMask),
          }
        : {}),
    };

    const lines = [
      `Multi-Epoch Migration Atlas (${res.kind}, ${res.stepMode}, region=${res.region}, ${res.elapsedMs} ms)`,
      `Selected keys (${res.selectedKeys.length}): ${res.selectedKeys.join(', ')}`,
      `Homelands (${res.homelands.length}):`,
      ...res.homelands.map(h => `  ${h.label} [${h.epoch}, ${h.earliestDateRange}, peak=${(h.peakFreq * 100).toFixed(1)}%]`),
      `Arrows (${res.arrows.length}):`,
      ...res.arrows.slice(0, 12).map(
        a => `  ${a.label}: ${a.fromEpoch} -> ${a.toEpoch} (${a.dateCallout}, ${a.distanceKm} km, delta=${(a.deltaGain * 100).toFixed(1)}%)`,
      ),
    ];
    return { data, text: lines.join('\n') };
  }

  if (mode === 'hybrid_territory') {
    const epoch = validateEnum(flags.epoch ?? 'iron_age', VALID_EPOCHS, '--epoch');
    const sourceBasis = validateEnum(flags.basis ?? epoch, VALID_EPOCHS, '--basis');
    const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
    const adc = parseAdc(flags.adc);
    const excludedGroups = parseCsvList(flags.exclude);
    const addedGroups = parseCsvList(flags.add);

    const res = computeHybridTerritoryMap(epoch, sourceBasis, region, {
      granularity,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      excludedGroups,
      addedGroups,
      adcPenalty: adc,
      gridSize,
      ...extraCorpus,
    });

    let hybridCells = 0;
    let solidCells = 0;
    for (let i = 0; i < res.landMask.length; i++) {
      if (!res.landMask[i] || res.primaryIdx[i] < 0) continue;
      if (res.isHybridGrid[i]) hybridCells++;
      else solidCells++;
    }

    const data = {
      mode,
      epoch: res.epoch,
      sourceBasis: res.sourceBasis,
      granularity: res.granularity,
      region: res.region,
      worldScope: res.worldScope,
      extended,
      bounds: res.bounds,
      cols: res.cols,
      rows: res.rows,
      solidCellCount: solidCells,
      hybridCellCount: hybridCells,
      groupKeys: res.groupKeys,
      groups: res.groups.map(g => ({ ...g, meanShare: Number(g.meanShare.toFixed(4)) })),
      hybridZones: res.hybridZones.map(z => ({
        ...z,
        meanPrimaryShare: Number(z.meanPrimaryShare.toFixed(4)),
        meanSecondaryShare: Number(z.meanSecondaryShare.toFixed(4)),
      })),
      labels: res.labels.map(l => ({
        ...l,
        lat: Number(l.lat.toFixed(3)),
        lon: Number(l.lon.toFixed(3)),
        meanShare: Number(l.meanShare.toFixed(4)),
      })),
      pointCount: res.points.length,
      hybridThresholds: res.hybridThresholds,
      methodologyNote: res.methodologyNote,
      elapsedMs: res.elapsedMs,
    };

    const lines = [
      `Hybrid Territory Map: epoch=${res.epoch}, basis=${res.sourceBasis}, region=${res.region} (${res.elapsedMs} ms)`,
      `Cells: solid=${solidCells}, hybrid=${hybridCells}, groups=${res.groups.length}, hybridZones=${res.hybridZones.length}, labels=${res.labels.length}`,
      ...res.hybridZones.slice(0, 8).map(z => `  Hybrid: ${z.hybridLabel} (${z.cellCount} cells)`),
    ];
    return { data, text: lines.join('\n') };
  }

  if (mode === 'rgb_blend') {
    const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
    const sourceBasis = validateEnum(flags.basis ?? 'iron_age', VALID_EPOCHS, '--basis');
    const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
    const adc = parseAdc(flags.adc);
    const rawGroupKeys = parseCsvList(flags.keys);
    const groupKeys =
      rawGroupKeys.length > 0
        ? validateAutosomalKeys(rawGroupKeys, granularity, [sourceBasis], ancientPool, modernPool)
        : [];

    const res = computeRgbBlendMap(epoch, sourceBasis, region, groupKeys, {
      granularity,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      adcPenalty: adc,
      gridSize,
      ...extraCorpus,
    });
    const totalStats = summarizeGridField(res.totalWeightGrid, res.landMask);
    const channelSummaries = res.groupKeys.map((key, idx) => {
      const chStats = summarizeGridField(res.channelGrids[idx], res.landMask);
      let maxVal = 0;
      for (let i = 0; i < res.channelGrids[idx].length; i++) {
        if (res.landMask[i] && res.channelGrids[idx][i] > maxVal) maxVal = res.channelGrids[idx][i];
      }
      return {
        key,
        defaultColor: res.defaultColors[idx],
        meanLandShare: chStats.meanLandValue,
        maxLandShare: Number(maxVal.toFixed(4)),
      };
    });

    const data = {
      mode,
      epoch: res.epoch,
      sourceBasis: res.sourceBasis,
      granularity: res.granularity,
      region: res.region,
      worldScope: res.worldScope,
      extended,
      bounds: res.bounds,
      cols: res.cols,
      rows: res.rows,
      landCells: totalStats.landCells,
      meanTotalWeight: totalStats.meanLandValue,
      groupKeys: res.groupKeys,
      defaultColors: res.defaultColors,
      channels: channelSummaries,
      pointCount: res.points.length,
      methodologyNote: res.methodologyNote,
      elapsedMs: res.elapsedMs,
    };

    const lines = [
      `RGB Blend Map: epoch=${res.epoch}, basis=${res.sourceBasis}, region=${res.region} (${res.elapsedMs} ms)`,
      ...channelSummaries.map(
        c => `  ${c.key} (${c.defaultColor}): mean=${((c.meanLandShare ?? 0) * 100).toFixed(1)}%, max=${(c.maxLandShare * 100).toFixed(1)}%`,
      ),
    ];
    return { data, text: lines.join('\n') };
  }

  // mode === 'predominant_ydna' or 'predominant_mtdna'
  const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
  const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
  const rawExcludedClades = parseCsvList(flags.exclude);
  let res;
  if (mode === 'predominant_mtdna') {
    await ensureMtDnaBaselinesLoaded();
    const computePredominantMtdnaMap = requireEngineExport('computePredominantMtdnaMap');
    const excludedMtClades =
      rawExcludedClades.length > 0 ? validateMtDnaCladeIds(rawExcludedClades, granularity) : [];
    res = computePredominantMtdnaMap(epoch, region, {
      granularity,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      excludedClades: excludedMtClades,
      gridSize,
      ...extraCorpus,
    });
  } else {
    const excludedClades =
      rawExcludedClades.length > 0 ? validateCladeIds(rawExcludedClades, granularity, true) : [];
    res = computePredominantYdnaMap(epoch, region, {
      granularity,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      excludedClades,
      gridSize,
      ...extraCorpus,
    });
  }

  let transitionCells = 0;
  let solidCells = 0;
  for (let i = 0; i < res.landMask.length; i++) {
    if (!res.landMask[i] || res.primaryIdx[i] < 0) continue;
    if (res.isTransitionGrid[i]) transitionCells++;
    else solidCells++;
  }

  const data = {
    mode,
    epoch: res.epoch,
    granularity: res.granularity,
    region: res.region,
    worldScope: res.worldScope,
    extended,
    bounds: res.bounds,
    cols: res.cols,
    rows: res.rows,
    solidCellCount: solidCells,
    transitionCellCount: transitionCells,
    cladeKeys: res.cladeKeys,
    clades: res.clades.map(c => ({ ...c, meanShare: Number(c.meanShare.toFixed(4)) })),
    transitionZones: res.transitionZones.map(z => ({
      ...z,
      meanPrimaryShare: Number(z.meanPrimaryShare.toFixed(4)),
      meanSecondaryShare: Number(z.meanSecondaryShare.toFixed(4)),
    })),
    labels: res.labels.map(l => ({
      ...l,
      lat: Number(l.lat.toFixed(3)),
      lon: Number(l.lon.toFixed(3)),
      meanShare: Number(l.meanShare.toFixed(4)),
    })),
    pointCount: res.points.length,
    caveatNote: res.caveatNote,
    methodologyNote: res.methodologyNote,
    elapsedMs: res.elapsedMs,
  };

  const titleLabel = mode === 'predominant_mtdna' ? 'Predominant mtDNA Map' : 'Predominant Y-DNA Map';
  const lines = [
    `${titleLabel}: epoch=${res.epoch}, granularity=${res.granularity}, region=${res.region} (${res.elapsedMs} ms)`,
    `Cells: solid=${solidCells}, transition=${transitionCells}, clades=${res.clades.length}, labels=${res.labels.length}`,
  ];
  return { data, text: lines.join('\n') };
}

function cmdDemographics(flags) {
  const era = validateEnum(flags.era ?? 'modern_2026', VALID_ALT_MODERN_ERAS, '--era');
  const scope = validateScope(flags.scope);
  const includeIndividualStrata = Boolean(flags['include-strata']);
  const query = typeof flags.query === 'string' ? flags.query.trim().toLowerCase() : '';
  const limit = parsePositiveInt(flags.limit, 40, 1, 300, '--limit');

  const all = g25.buildAlternativeModernPopulations(era, g25.MODERN_POPULATIONS, {
    includeIndividualStrata,
  });
  let filtered = all.filter(p =>
    includeIndividualStrata
      ? g25.isAlternativeModernComposite(p) || Boolean(p.isConstituentStratum)
      : g25.isAlternativeModernComposite(p),
  );
  if (scope && scope !== 'global') {
    filtered = filtered.filter(p => g25.inferModernWorldScope(p) === scope);
  }
  if (query) {
    filtered = filtered.filter(
      p =>
        p.display.toLowerCase().includes(query) ||
        p.country.toLowerCase().includes(query) ||
        p.id.toLowerCase().includes(query),
    );
  }

  const composites = filtered.slice(0, limit).map(p => ({
    id: p.id,
    display: p.display,
    country: p.country,
    macroGroup: p.macroGroup,
    subgroup: p.subgroup,
    lat: p.lat,
    lon: p.lon,
    regionTier: p.regionTier ?? null,
    isSimulated: p.isSimulated ?? true,
    isConstituentStratum: Boolean(p.isConstituentStratum),
    constituentCount: Array.isArray(p.constituents) ? p.constituents.length : 0,
    groupShares: g25.aggregateCompositeGroupShares(p, 'parent'),
  }));

  const data = {
    era,
    scope: scope ?? 'global',
    includeIndividualStrata,
    disclaimer: era === 'modern_1900' ? g25.MODERN_1900_DISCLAIMER : g25.MODERN_2026_DISCLAIMER,
    counts: g25.ALTERNATIVE_MODERN_ERA_COUNTS,
    primarySourceCount: Object.keys(g25.PRIMARY_STATISTICAL_SOURCES).length,
    totalPopulationsInEra: all.length,
    totalCompositesMatching: filtered.length,
    returned: composites.length,
    composites,
  };
  const lines = [
    `Modern Demographic Composites (${era}, scope=${scope ?? 'global'}, showing ${composites.length}/${filtered.length}):`,
    ...composites.slice(0, 15).map(c => `  ${c.id}: ${c.display} (${c.country}, ${c.constituentCount} constituents)`),
  ];
  return { data, text: lines.join('\n') };
}

async function cmdMtDna(flags) {
  await ensureMtDnaBaselinesLoaded();
  const mode = validateEnum(flags.mode ?? 'haplogroups', VALID_MTDNA_MODES, '--mode');
  const scope = validateScope(flags.scope);
  const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
  const region = validateEnum(flags.region ?? defaultRegion, VALID_REGIONS, '--region');
  const includePeriphery = Boolean(flags['include-periphery']);
  const includePrehistoric = Boolean(flags['include-prehistoric']);
  const includeGrid = Boolean(flags['include-grid']);
  const extended = Boolean(flags.extended);
  const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
  const extraCorpus = ext
    ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS }
    : {};

  if (mode === 'haplogroups' || mode === 'subclades') {
    const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
    const defaultGran = mode === 'subclades' ? 'subclade' : 'macro';
    const granularity = validateEnum(flags.granularity ?? defaultGran, VALID_HAPLO_GRANULARITIES, '--granularity');
    const rawClades = parseCsvList(flags.clades);
    const defaults = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 3).map(k => k.id);
    const cladeIds = validateMtDnaCladeIds(rawClades.length > 0 ? rawClades : defaults, granularity);
    const res = g25.computeMultiMtDnaKriging(cladeIds, epoch, granularity, region, {
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      ...extraCorpus,
    });
    const stats = summarizeGridField(res.values, res.landMask);
    const data = {
      mode,
      cladeId: res.cladeId,
      cladeIds: res.cladeIds,
      epoch: res.epoch,
      granularity: res.granularity,
      region: res.region,
      landCells: stats.landCells,
      minFreq: Number(res.minFreq.toFixed(4)),
      maxFreq: Number(res.maxFreq.toFixed(4)),
      meanLandFreq: stats.meanLandValue,
      contourCount: res.contours.length,
      totalPoints: res.points.length,
      caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
      elapsedMs: res.elapsedMs,
      ...(includeGrid
        ? {
            values: Array.from(res.values, v => (Number.isFinite(v) ? Number(v.toFixed(5)) : null)),
            landMask: Array.from(res.landMask),
          }
        : {}),
    };
    return {
      data,
      text: `mtDNA ${mode}: ${res.cladeId} (epoch=${res.epoch}, region=${res.region}, min=${(res.minFreq * 100).toFixed(1)}%, max=${(res.maxFreq * 100).toFixed(1)}%, ${res.elapsedMs} ms)`,
    };
  }

  if (mode === 'diversity') {
    const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
    const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
    const metric = validateEnum(flags.metric ?? 'nei', VALID_MTDNA_DIVERSITY_METRICS, '--metric');
    const res = g25.computeMtDnaDiversityMap(epoch, region, {
      granularity,
      metric,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      ...extraCorpus,
    });
    const stats = summarizeGridField(res.values, res.landMask);
    const data = {
      mode,
      epoch: res.epoch,
      granularity,
      metric: res.metric,
      region: res.region,
      landCells: stats.landCells,
      minH: Number(res.minValue.toFixed(4)),
      maxH: Number(res.maxValue.toFixed(4)),
      meanLandH: Number(res.meanDiversityH.toFixed(4)),
      siteCount: res.points.length,
      caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
      elapsedMs: res.elapsedMs,
    };
    return {
      data,
      text: `mtDNA diversity H (${metric}, epoch=${epoch}, region=${region}): H=[${data.minH}, ${data.maxH}], sites=${data.siteCount}`,
    };
  }

  if (mode === 'dominance') {
    const epoch = validateEnum(flags.epoch ?? 'modern', VALID_EPOCHS, '--epoch');
    const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
    const res = g25.computePredominantMtdnaMap(epoch, region, {
      granularity,
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      gridSize: { cols: 64, rows: 44 },
      ...extraCorpus,
    });
    const data = {
      mode,
      epoch: res.epoch,
      granularity: res.granularity,
      region: res.region,
      cladeKeys: res.cladeKeys,
      clades: res.clades.map(c => ({ ...c, meanShare: Number(c.meanShare.toFixed(4)) })),
      transitionZoneCount: res.transitionZones.length,
      pointCount: res.points.length,
      caveatNote: res.caveatNote,
      elapsedMs: res.elapsedMs,
    };
    return {
      data,
      text: `mtDNA dominance (epoch=${epoch}, granularity=${granularity}, region=${region}): ${res.clades.length} clades, ${res.transitionZones.length} transition zones`,
    };
  }

  if (mode === 'era_shift') {
    const fromEpoch = validateEnum(flags.from ?? 'copper_bronze', VALID_EPOCHS, '--from');
    const toEpoch = validateEnum(flags.to ?? 'modern', VALID_EPOCHS, '--to');
    const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
    const rawClades = parseCsvList(flags.clades);
    const defaults = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 2).map(k => k.id);
    const cladeIds = validateMtDnaCladeIds(rawClades.length > 0 ? rawClades : defaults, granularity);
    const res = g25.computeMigrationFlow(
      fromEpoch,
      toEpoch,
      { kind: 'mtdna', cladeIds, granularity },
      region,
      {
        ...(scope ? { worldScope: scope } : {}),
        includePeriphery,
        ...extraCorpus,
      },
    );
    const data = {
      mode,
      fromEpoch: res.fromEpoch,
      toEpoch: res.toEpoch,
      targetLabel: res.targetLabel,
      region: res.region,
      minDelta: Number(res.minDelta.toFixed(4)),
      maxDelta: Number(res.maxDelta.toFixed(4)),
      maxAbsDelta: Number(res.maxAbsDelta.toFixed(4)),
      vectorCount: res.vectors.length,
      vectors: res.vectors.slice(0, 12),
      caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
      elapsedMs: res.elapsedMs,
    };
    return {
      data,
      text: `mtDNA era shift (${fromEpoch} -> ${toEpoch}, ${res.targetLabel}, region=${region}): delta=[${data.minDelta}, ${data.maxDelta}], vectors=${data.vectorCount}`,
    };
  }

  // mode === 'sex_bias'
  const fromEpoch = validateEnum(flags.from ?? 'copper_bronze', VALID_EPOCHS, '--from');
  const toEpoch = validateEnum(flags.to ?? 'modern', VALID_EPOCHS, '--to');
  const granularity = validateEnum(flags.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, '--granularity');
  const rawY = parseCsvList(flags['y-clades']);
  const rawMt = parseCsvList(flags.clades);
  const defaultY = g25.getHaplogroupKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 1).map(k => k.id);
  const defaultMt = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 1).map(k => k.id);
  const yCladeIds = validateCladeIds(rawY.length > 0 ? rawY : defaultY, granularity);
  const mtCladeIds = validateMtDnaCladeIds(rawMt.length > 0 ? rawMt : defaultMt, granularity);
  const res = g25.computeSexBiasedContrastMap(
    fromEpoch,
    toEpoch,
    { yCladeIds, mtCladeIds, granularity },
    region,
    {
      ...(scope ? { worldScope: scope } : {}),
      includePeriphery,
      includePrehistoric,
      ...extraCorpus,
    },
  );
  const stats = summarizeGridField(res.sexBiasDelta, res.landMask);
  const data = {
    mode,
    fromEpoch: res.fromEpoch,
    toEpoch: res.toEpoch,
    region: res.region,
    yCladeLabel: res.yCladeLabel,
    mtCladeLabel: res.mtCladeLabel,
    landCells: stats.landCells,
    meanSexBiasDelta: Number(res.meanSexBiasDelta.toFixed(4)),
    maxMaleBias: Number(res.maxMaleBias.toFixed(4)),
    maxFemaleBias: Number(res.maxFemaleBias.toFixed(4)),
    caveat: res.caveat,
    elapsedMs: res.elapsedMs,
  };
  return {
    data,
    text: `Sex-Biased Contrast (${fromEpoch} -> ${toEpoch}, Y=${res.yCladeLabel} vs mt=${res.mtCladeLabel}, region=${region}): mean=${data.meanSexBiasDelta}`,
  };
}

async function cmdPrehistoricAtlas(flags) {
  const mode = validateEnum(flags.mode ?? 'horizon_table', VALID_PREHISTORIC_MODES, '--mode');
  const region = validateEnum(flags.region ?? 'eurasia', VALID_PREHISTORIC_REGIONS, '--region');
  const scope = validateScope(flags.scope);

  if (mode === 'manifest') {
    const data = {
      mode,
      manifest: g25.PREHISTORIC_ATLAS_MANIFEST,
      slices: Object.values(g25.PREHISTORIC_SLICE_META),
      timelineSliceIds: g25.ATLAS_TIMELINE_SLICE_IDS,
    };
    return {
      data,
      text: `Prehistoric Atlas Manifest: ${data.slices.length} slices (${data.timelineSliceIds.join(' -> ')})`,
    };
  }

  const shard = await loadPrehistoricAtlasOnce();

  if (mode === 'horizon_table') {
    const slice = validateEnum(flags.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, '--slice');
    const minIndividuals = parsePositiveInt(flags['min-individuals'], 3, 1, 50, '--min-individuals');
    const table = g25.computePrehistoricHorizonTable(shard.cohorts, slice, {
      region,
      ...(scope && scope !== 'global' ? { worldScope: scope } : {}),
      minIndividuals,
    });
    const data = {
      mode,
      slice: table.slice,
      region,
      totalCohorts: table.sliceTotalCohorts,
      totalIndividuals: table.sliceTotalIndividuals,
      totalYCalled: table.sliceTotalY,
      totalMtCalled: table.sliceTotalMt,
      horizonCount: table.rows.length,
      citationCount: table.uniqueDois.length,
      rows: table.rows.map(r => ({
        horizonId: r.horizonId,
        label: r.horizonLabel,
        cohortCount: r.cohortCount,
        totalN: r.totalIndividuals,
        yearMean: r.dateMeanYearCe,
        yearP25: r.dateIqrYearCe[0],
        yearP75: r.dateIqrYearCe[1],
        dateSpanLabel: r.dateSpanLabel,
        centroidLat: Number(r.centroidLat.toFixed(2)),
        centroidLon: Number(r.centroidLon.toFixed(2)),
        topYMacro: r.yMacroStats.slice(0, 4),
        topMtMacro: r.mtMacroStats.slice(0, 4),
      })),
    };
    return {
      data,
      text: `Prehistoric Horizon Table (${slice}, region=${region}): ${table.rows.length} horizons, ${table.sliceTotalIndividuals} individuals`,
    };
  }

  if (mode === 'support_mask') {
    const slice = validateEnum(flags.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, '--slice');
    const filtered = g25.filterPrehistoricCohorts(shard.cohorts, { slice, region });
    const mask = g25.computeEmpiricalSupportMask(filtered, region, slice, { cols: 84, rows: 54 });
    const data = {
      mode,
      slice,
      region: mask.region,
      bounds: mask.bounds,
      cols: mask.cols,
      rows: mask.rows,
      siteCount: mask.siteCount,
      supportedLandCells: mask.supportedLandCells,
      unsampledVoidCells: mask.unsampledVoidCells,
      uninhabitedIslandCells: mask.uninhabitedIslandCells,
      cremationDipCells: mask.cremationDipCells,
      supportedLandFraction: Number(mask.supportedLandFraction.toFixed(4)),
      elapsedMs: mask.computeMs,
    };
    return {
      data,
      text: `Empirical Support Mask (${slice}, region=${region}): supported=${mask.supportedLandCells}, unsampled=${mask.unsampledVoidCells}, cremationDip=${mask.cremationDipCells}`,
    };
  }

  if (mode === 'contact_grid') {
    const slice = validateEnum(flags.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, '--slice');
    const minIndividuals = parsePositiveInt(flags['min-individuals'], 3, 1, 50, '--min-individuals');
    const grid = g25.computePrehistoricContactGrid(shard.cohorts, slice, region, {
      cols: 84,
      rows: 54,
      minHorizonIndividuals: minIndividuals,
    });
    const data = {
      mode,
      slice: grid.slice,
      region: grid.region,
      bounds: grid.bounds,
      cols: grid.cols,
      rows: grid.rows,
      horizonCount: grid.horizons.length,
      pureCoreCellCount: grid.pureCoreCellCount,
      contactCellCount: grid.contactCellCount,
      supportedLandCells: grid.supportMask.supportedLandCells,
      elapsedMs: grid.computeMs,
    };
    return {
      data,
      text: `Prehistoric Contact Grid (${slice}, region=${region}): ${grid.horizons.length} horizons, pureCore=${grid.pureCoreCellCount}, contact=${grid.contactCellCount}`,
    };
  }

  if (mode === 'lineage_vectors') {
    const fromSlice = validateEnum(flags['from-slice'] ?? 'S2_late_neolithic_copper', VALID_TIMELINE_SLICES, '--from-slice');
    const toSlice = validateEnum(flags['to-slice'] ?? 'S3_early_bronze', VALID_TIMELINE_SLICES, '--to-slice');
    const maxVectors = parsePositiveInt(flags['max-vectors'], 16, 1, 40, '--max-vectors');
    const adcPenalty = parseAdc(flags.adc ?? '0.25');
    const res = g25.computeLineageVectors({
      fromSlice,
      toSlice,
      prehistoricCohorts: shard.cohorts,
      region,
      maxVectors,
      adcPenalty,
    });
    const data = {
      mode,
      fromSlice: res.fromSlice,
      toSlice: res.toSlice,
      region,
      sourceClusterCount: res.sourceClusterCount,
      pulseCount: res.pulseCount,
      continuityCount: res.continuityCount,
      vectorCount: res.vectors.length,
      vectors: res.vectors.map(v => ({
        sourceId: v.sourceHorizonId,
        sourceLabel: v.sourceHorizonLabel,
        targetId: v.targetHorizonId,
        targetLabel: v.targetHorizonLabel,
        kind: v.kind,
        admixtureShare: Number(v.admixtureShare.toFixed(4)),
        sexBiasDirection: v.sexBiasDirection,
        sexBiasRatio: v.sexBiasRatio !== null ? Number(v.sexBiasRatio.toFixed(3)) : null,
        yShiftPValue: v.yShiftPValue !== null ? Number(v.yShiftPValue.toExponential(2)) : null,
        distanceKm: Math.round(v.distanceKm),
      })),
      elapsedMs: res.computeMs,
    };
    return {
      data,
      text: `Lineage Vectors (${fromSlice} -> ${toSlice}, region=${region}): ${res.vectors.length} vectors`,
    };
  }

  // full_timeline
  const maxVectorsPerStep = parsePositiveInt(flags['max-vectors'], 12, 1, 40, '--max-vectors');
  const adcPenalty = parseAdc(flags.adc ?? '0.25');
  const transitions = g25.computeFullTimelineLineageVectors({
    prehistoricCohorts: shard.cohorts,
    region,
    maxVectorsPerStep,
    adcPenalty,
  });
  const data = {
    mode,
    region,
    transitionCount: transitions.length,
    transitions: transitions.map(t => ({
      fromSlice: t.fromSlice,
      toSlice: t.toSlice,
      vectorCount: t.vectors.length,
      pulseCount: t.pulseCount,
      continuityCount: t.continuityCount,
      elapsedMs: t.computeMs,
    })),
  };
  return {
    data,
    text: `Full Timeline Lineage Vectors (region=${region}): ${transitions.length} consecutive transitions`,
  };
}

async function cmdRsidExplorer(flags) {
  const explorer = await loadRsidExplorerModule();
  const catalogOnly = Boolean(flags['catalog-only']);
  const nonClinicalOnly = Boolean(flags['non-clinical']);
  const unlockSensitive = Boolean(flags['unlock-sensitive']);
  const unlockedRsids = parseCsvList(flags.unlocked);
  if (nonClinicalOnly && (unlockSensitive || unlockedRsids.length > 0)) {
    throw new CliError('--non-clinical cannot be combined with --unlock-sensitive or --unlocked.', 'INVALID_ARG');
  }
  const domain = validateEnum(flags.domain ?? 'all', VALID_RSID_DOMAINS, '--domain');
  const evidenceTier = validateEnum(flags.tier ?? 'all', VALID_RSID_TIERS, '--tier');
  const query = typeof flags.query === 'string' ? flags.query : '';
  const matchedOnly = Boolean(flags['matched-only']);
  const rareOrNotableOnly = Boolean(flags['notable-only']);
  const palindromicOnly = Boolean(flags['palindromic-only']);
  const ancientMapOnly = Boolean(flags['ancient-map-only']);
  const sortBy = validateEnum(flags.sort ?? 'notable_first', VALID_RSID_SORTS, '--sort');
  const limit = parsePositiveInt(flags.limit, 40, 1, 200, '--limit');

  let genotypeInput = new Map();
  let sourceKind = 'catalog_only';
  if (!catalogOnly) {
    if (flags.file) {
      const loaded = readLocalFileSafe(flags.file, MAX_GENOME_FILE_BYTES, 'rsID Explorer genome', flags);
      const parsed = g25.parseRawGenomeText(loaded.text, {
        extraRsids: explorer.getRsidExplorerRsids(),
        coordFallback: explorer.getRsidExplorerCoordFallback(),
      });
      genotypeInput = g25.toGenotypeMap(parsed);
      sourceKind = `file:${loaded.fileName}`;
    } else if (flags.demo) {
      const profile = validateEnum(flags.demo, VALID_DEMO_PROFILES, '--demo');
      const parsed = g25.parseRawGenomeText(g25.generateSyntheticDemoGenome(profile), {
        extraRsids: explorer.getRsidExplorerRsids(),
      });
      genotypeInput = g25.toGenotypeMap(parsed);
      sourceKind = `demo:${profile}`;
    }
  }

  if (nonClinicalOnly) {
    const nc = await loadNonClinicalRsidModule();
    const res = nc.analyzeNonClinicalRsids(genotypeInput, {
      filter: {
        query,
        domain,
        evidenceTier,
        matchedOnly,
        rareOrNotableOnly,
        palindromicOnly,
        ancientMapOnly,
        sortBy,
      },
    });
    const data = {
      sourceKind,
      nonClinicalOnly: true,
      contractVersion: res.contractVersion,
      genomeBuild: res.genomeBuild,
      totalAllowlistCount: res.totalAllowlistCount,
      excludedClinicalCount: res.excludedClinicalCount,
      matchedCount: res.matchedCount,
      notableCount: res.notableCount,
      palindromicMatchedCount: res.palindromicMatchedCount,
      ancientMapLinkedCount: res.ancientMapLinkedCount,
      domainSummaries: res.domainSummaries,
      strandQc: res.strandQc,
      haplotypes: res.haplotypes,
      totalFilteredCalls: res.filteredCalls.length,
      returnedCalls: Math.min(res.filteredCalls.length, limit),
      calls: res.filteredCalls.slice(0, limit).map(c => ({
        rsid: c.marker.rsid,
        gene: c.marker.gene,
        chrom: c.marker.chrom,
        posHg19: c.marker.posHg19,
        domain: c.marker.domain,
        evidenceTier: c.marker.evidenceTier,
        title: c.marker.title,
        isMatched: c.isMatched,
        isGatedHidden: false,
        genotype: c.genotype,
        impact: c.annotation?.impact ?? null,
        palindromicCaution: c.palindromicCaution,
        ancientMapId: c.ancientMapId,
      })),
      policyNotice: res.policyNotice,
    };
    return {
      data,
      text: `rsID Explorer Non-Clinical (${sourceKind}): matched=${res.matchedCount}/${res.totalAllowlistCount}, notable=${res.notableCount}, excludedClinical=${res.excludedClinicalCount}, filtered=${res.filteredCalls.length}`,
    };
  }

  const res = explorer.analyzeRsidExplorer(genotypeInput, {
    unlockSensitive,
    unlockedRsids,
    filter: {
      query,
      domain,
      evidenceTier,
      matchedOnly,
      rareOrNotableOnly,
      palindromicOnly,
      ancientMapOnly,
      sortBy,
    },
  });

  const data = {
    sourceKind,
    schemaVersion: res.schemaVersion,
    genomeBuild: res.genomeBuild,
    totalCatalogCount: res.totalCatalogCount,
    matchedCount: res.matchedCount,
    notableCount: res.notableCount,
    palindromicMatchedCount: res.palindromicMatchedCount,
    consentGatedTotalCount: res.consentGatedTotalCount,
    consentGatedMatchedCount: res.consentGatedMatchedCount,
    consentGatedHiddenCount: res.consentGatedHiddenCount,
    ancientMapLinkedCount: res.ancientMapLinkedCount,
    domainSummaries: res.domainSummaries,
    strandQc: res.strandQc,
    haplotypes: res.haplotypes,
    pharmwatchCoverage: res.pharmwatchCoverage,
    totalFilteredCalls: res.filteredCalls.length,
    returnedCalls: Math.min(res.filteredCalls.length, limit),
    calls: res.filteredCalls.slice(0, limit).map(c => ({
      rsid: c.marker.rsid,
      gene: c.marker.gene,
      chrom: c.marker.chrom,
      posHg19: c.marker.posHg19,
      domain: c.marker.domain,
      evidenceTier: c.marker.evidenceTier,
      title: c.marker.title,
      isMatched: c.isMatched,
      isGatedHidden: c.isGatedHidden,
      genotype: c.genotype,
      impact: c.annotation?.impact ?? null,
      palindromicCaution: c.palindromicCaution,
      ancientMapId: c.ancientMapId,
    })),
    bioethicsNotice: res.bioethicsNotice,
  };
  return {
    data,
    text: `rsID Explorer (${sourceKind}): matched=${res.matchedCount}/${res.totalCatalogCount}, notable=${res.notableCount}, gatedHidden=${res.consentGatedHiddenCount}, filtered=${res.filteredCalls.length}`,
  };
}

async function cmdOpenBasisPane(flags) {
  const pane = await loadOpenBasisPaneModule();
  const minRank = parsePositiveInt(flags['min-rank'], 2, 2, 64, '--min-rank');
  const adcPenalty = parseAdc(flags.adc);
  const snpCount = flags['snp-count'] ? parsePositiveInt(flags['snp-count'], 140_000, 100, 50_000_000, '--snp-count') : undefined;

  let targetCoords;
  let targetLabel;
  let sources;
  let basisKind = 'official_g25';

  if (flags['evec-file']) {
    const scaleMode = validateEnum(flags['scale-mode'] ?? 'none', VALID_SCALE_MODES, '--scale-mode');
    const evecLoaded = readLocalFileSafe(flags['evec-file'], MAX_TEXT_FILE_BYTES, 'smartpca .evec', flags);
    const evalText = flags['eval-file']
      ? readLocalFileSafe(flags['eval-file'], MAX_TEXT_FILE_BYTES, 'smartpca .eval', flags).text
      : undefined;
    const bundle = pane.parseSmartpcaEvec(evecLoaded.text, { evalText, scaleMode });
    if (bundle.samples.length < 2) {
      throw new CliError('smartpca .evec must contain at least 1 target and 1 source sample.', 'INVALID_EVEC');
    }
    const explicitTarget = typeof flags.target === 'string' && flags.target.trim() ? flags.target.trim() : null;
    const targetSample = explicitTarget
      ? bundle.samples.find(s => s.id === explicitTarget || s.group === explicitTarget)
      : bundle.samples[0];
    if (!targetSample) {
      throw new CliError(`Target "${explicitTarget}" not found in smartpca .evec samples.`, 'UNKNOWN_TARGET');
    }
    targetCoords = targetSample.coords;
    targetLabel = targetSample.id;
    sources = foldOpenBasisSourcesByGroup(
      bundle.samples.filter(s => s !== targetSample),
      pane.OPEN_BASIS_PANE_CONSTANTS.maxOpenPaneSources,
    ).sources;
    basisKind = 'open_smartpca';
  } else {
    const scope = validateScope(flags.scope);
    const target = resolveTarget(flags.target ?? 'mod_english');
    const preset = validatePreset(flags.preset, scope);
    const granularity = validateEnum(flags.granularity ?? 'parent', VALID_GRANULARITIES, '--granularity');
    const bundle = g25.buildCustomPresetSources(preset, granularity);
    targetCoords = target.coords;
    targetLabel = target.label;
    sources = bundle.sources.map(s => ({ id: s.id, label: s.label, group: s.group, coords: s.coords }));
  }

  const maxRank = flags['max-rank']
    ? parsePositiveInt(flags['max-rank'], Math.min(25, targetCoords.length), minRank, Math.min(64, targetCoords.length), '--max-rank')
    : Math.min(25, targetCoords.length);

  const res = pane.analyzeOpenBasisPane({
    target: targetCoords,
    targetLabel,
    sources,
    basisKind,
    snpCount,
    minRank,
    maxRank,
    adcPenalty,
  });
  return {
    data: res,
    text: `Open-Basis PANE (${res.targetLabel}, ${res.basisKind}, K=${res.sweep.minRank}..${res.sweep.maxRank}): stability=${res.sweep.stabilityClass}, reliability=${res.overallReliability}, SE(M)=${res.snpFloor.analyticalSeFloor.toFixed(5)}`,
  };
}

async function cmdFrameMigration(flags) {
  const frame = await loadFrameMigrationModule();
  const sourceKind = validateEnum(flags.source ?? 'prehistoric', VALID_FRAME_SOURCES, '--source');
  const scope = validateScope(flags.scope);
  const maxDemes = parsePositiveInt(flags['max-demes'], 6, 2, 12, '--max-demes');
  const bootstrapReplicates = parsePositiveInt(flags.bootstraps, 12, 0, 200, '--bootstraps');
  let smoothnessPenalty = 1e-4;
  if (flags.smoothness !== undefined) {
    const rawSm = String(flags.smoothness).trim();
    smoothnessPenalty = rawSm.length > 0 ? Number(rawSm) : Number.NaN;
  }
  if (!Number.isFinite(smoothnessPenalty) || smoothnessPenalty < 0 || smoothnessPenalty > 10) {
    throw new CliError('Invalid --smoothness penalty (expected finite number in [0, 10]).', 'INVALID_SMOOTHNESS');
  }
  const extended = Boolean(flags.extended);

  let cohorts;
  let defaultGroupBy = 'horizon';
  if (sourceKind === 'prehistoric') {
    const shard = await loadPrehistoricAtlasOnce();
    const slice = flags.slice ? validateEnum(flags.slice, VALID_PREHISTORIC_SLICES, '--slice') : undefined;
    cohorts = shard.cohorts.filter(c => (!slice || c.slice === slice) && (!scope || scope === 'global' || c.worldScope === scope));
    defaultGroupBy = 'horizon';
  } else if (sourceKind === 'ancient') {
    const epoch = flags.epoch ? validateEnum(flags.epoch, VALID_ANCIENT_EPOCHS, '--epoch') : 'iron_age';
    const ext = extended ? await loadExtendedCorpus(scope) : null;
    const pool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
    cohorts = (scope ? g25.filterAncientByScope(pool, scope) : pool).filter(c => g25.cohortMatchesEpoch(c, epoch));
    defaultGroupBy = 'parentGroup';
  } else {
    const ext = extended ? await loadExtendedCorpus(scope) : null;
    const pool = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
    cohorts = scope ? g25.filterModernByScope(pool, scope) : pool;
    defaultGroupBy = 'parentGroup';
  }

  const groupBy = validateEnum(flags['group-by'] ?? defaultGroupBy, VALID_FRAME_GROUP_BY, '--group-by');
  const demes = frame.buildFrameDemesFromCohorts(cohorts, { groupBy, maxDemes });
  if (demes.length < 2) {
    throw new CliError(`Insufficient demes (${demes.length}) for FRAME-Lite.`, 'INSUFFICIENT_DEMES');
  }
  const res = frame.estimateFrameMigration(demes, {
    smoothnessPenalty,
    bootstrapReplicates,
    ...(Object.hasOwn(flags, 'enforce-chronology') ? { enforceChronology: Boolean(flags['enforce-chronology']) } : {}),
  });
  return {
    data: res,
    text: `FRAME-Lite (${res.demeCount} demes, ${sourceKind}): R2_dir=${res.rSquaredDirected.toFixed(4)} vs R2_sym=${res.rSquaredSymmetric.toFixed(4)}, ident=${res.identifiabilityStatus}, ${res.elapsedMs} ms`,
  };
}

async function cmdSexBiasedMobility(flags) {
  const mob = await loadSexBiasedMobilityModule();
  const sourceKind = validateEnum(flags.source ?? 'prehistoric', VALID_MOBILITY_SOURCES, '--source');
  const scope = validateScope(flags.scope);
  const estimator = validateEnum(flags.estimator ?? 'weir_cockerham', VALID_FST_ESTIMATORS, '--estimator');
  const minSiteN = parsePositiveInt(flags['min-site-n'], 5, 2, 100, '--min-site-n');
  const permutations = parsePositiveInt(flags.permutations, 200, 0, 2000, '--permutations');
  const regionalScope = scope && scope !== 'global' ? scope : undefined;

  let horizons;
  if (sourceKind === 'prehistoric') {
    const shard = await loadPrehistoricAtlasOnce();
    const slice = flags.slice ? validateEnum(flags.slice, VALID_PREHISTORIC_SLICES, '--slice') : undefined;
    const groupBy = validateEnum(flags['group-by'] ?? 'slice', VALID_MOBILITY_GROUP_BY, '--group-by');
    horizons = mob.analyzePrehistoricAtlasResidence(shard.cohorts, {
      groupBy,
      worldScope: regionalScope,
      slice,
      estimator,
      minSiteN,
      permutations,
    });
  } else {
    await ensureMtDnaBaselinesLoaded();
    const epoch = flags.epoch ? validateEnum(flags.epoch, VALID_ANCIENT_EPOCHS, '--epoch') : undefined;
    const ext = Boolean(flags.extended) ? await loadExtendedCorpus(scope) : null;
    const ancPool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
    horizons = mob.analyzeCorpusEpochResidence(ancPool, g25.getAadrAncientMtDnaSites(), {
      epoch,
      worldScope: regionalScope,
      estimator,
      minSiteN,
      permutations,
    });
  }
  const data = { sourceKind, scope: scope ?? 'global', estimator, horizonCount: horizons.length, horizons };
  return {
    data,
    text: `Sex-Biased Mobility (${sourceKind}, ${estimator}): ${horizons.map(h => `${h.horizonId}=${h.classification}`).join(', ')}`,
  };
}

async function cmdPhylotreeAudit(flags) {
  const phylo = await loadPhylotreeAuditorModule();
  const rangePreset = validateEnum(flags.range ?? 'full', VALID_PHYLOTREE_RANGES, '--range');
  const maxCandidates = parsePositiveInt(flags['max-candidates'], 5, 1, 20, '--max-candidates');
  const sampleId = typeof flags['sample-id'] === 'string' && flags['sample-id'].trim() ? flags['sample-id'].trim() : undefined;

  if (flags.file) {
    const loaded = readLocalFileSafe(flags.file, MAX_GENOME_FILE_BYTES, 'mtDNA raw genome', flags);
    const res = phylo.auditPhylotreeFromRawGenome(loaded.text, { sampleId: sampleId ?? loaded.fileName, rangePreset, maxCandidates });
    return {
      data: res,
      text: res.audit
        ? `PhyloTree 17.3 Audit (${res.audit.sampleId}): ${res.audit.topHit.haplogroup} (Q=${res.audit.topHit.kulczynskiQuality.toFixed(4)}, aDNA=${res.audit.adnaDamageAudit.riskLevel})`
        : `PhyloTree 17.3 Audit: ${res.extraction.note}`,
    };
  }
  if (flags.demo) {
    const profile = validateEnum(flags.demo, VALID_DEMO_PROFILES, '--demo');
    const raw = g25.generateSyntheticDemoGenome(profile);
    const res = phylo.auditPhylotreeFromRawGenome(raw, { sampleId: sampleId ?? `demo_${profile}`, rangePreset, maxCandidates });
    return {
      data: res,
      text: res.audit
        ? `PhyloTree 17.3 Audit (${res.audit.sampleId}): ${res.audit.topHit.haplogroup} (Q=${res.audit.topHit.kulczynskiQuality.toFixed(4)})`
        : `PhyloTree 17.3 Audit: ${res.extraction.note}`,
    };
  }
  const variants = typeof flags.variants === 'string' ? flags.variants : '';
  if (!variants.trim()) {
    throw new CliError('Provide --variants "<rCRS list>", --file <genome>, or --demo <profile>.', 'MISSING_VARIANTS');
  }
  if (Buffer.byteLength(variants, 'utf8') > 2 * 1024 * 1024) {
    throw new CliError('--variants exceeds 2 MB cap.', 'INVALID_ARG');
  }
  const audit = phylo.auditPhylotreeVariants(variants, { sampleId, rangePreset, maxCandidates });
  return {
    data: audit,
    text: `PhyloTree 17.3 Audit (${audit.sampleId}): ${audit.topHit.haplogroup} (macro=${audit.topHit.macroClade}, Q=${audit.topHit.kulczynskiQuality.toFixed(4)}, found=${audit.topHit.foundCount}/${audit.topHit.expectedCount}, aDNA=${audit.adnaDamageAudit.riskLevel})`,
  };
}

async function cmdM64Shards(flags) {
  const mode = validateEnum(flags.mode ?? 'manifest', VALID_M64_MODES, '--mode');
  const query = typeof flags.query === 'string' ? flags.query.trim() : '';
  if (query.length > 200) throw new CliError('--query must be <= 200 characters.', 'INVALID_ARG');
  const qLower = query.toLowerCase();
  const limit = parsePositiveInt(flags.limit, 25, 1, 250, '--limit');

  if (mode === 'citations') {
    const citMod = await loadM64CitationsModule();
    const all = Object.values(citMod.M64_CITATIONS);
    const filtered = qLower
      ? all.filter(c => `${c.doi} ${c.authors} ${c.title} ${c.journal} ${c.year}`.toLowerCase().includes(qLower))
      : all;
    const items = filtered.slice(0, limit);
    return {
      data: { mode: 'citations', totalCitations: all.length, matchedCount: filtered.length, returnedCount: items.length, citations: items },
      text: `M64 verified primary DOIs: ${filtered.length}/${all.length} matched (showing ${items.length}).`,
    };
  }

  const m64 = await loadM64ManifestModule();
  const track = flags.track !== undefined ? validateEnum(flags.track, VALID_M64_TRACKS, '--track') : undefined;
  const epoch = flags.epoch !== undefined ? validateEnum(flags.epoch, VALID_M64_EPOCHS, '--epoch') : undefined;
  const scope = flags.scope !== undefined ? validateEnum(flags.scope, VALID_M64_SCOPES, '--scope') : undefined;

  if (mode === 'shard') {
    if (!track || !epoch || !scope) {
      throw new CliError('mode="shard" requires --track, --epoch, and --scope.', 'MISSING_ARG');
    }
    const decoded = await loadM64ShardFromDisk(track, epoch, scope);
    const includeQuarantined = Boolean(flags['include-quarantined']);
    let rows = includeQuarantined ? decoded.pooledRows : decoded.pooledRows.filter(r => !r.excludeFromKde);
    if (qLower) {
      rows = rows.filter(r => `${r.id} ${r.display} ${r.country} ${r.site} ${r.groupId} ${r.primaryDoi}`.toLowerCase().includes(qLower));
    }
    const sliced = rows.slice(0, limit);
    return {
      data: {
        mode: 'shard',
        header: decoded.header,
        totalRowsInShard: decoded.pooledRows.length,
        matchedCount: rows.length,
        returnedCount: sliced.length,
        uniqueDois: decoded.uniqueDois,
        rows: sliced,
      },
      text: `M64 .ohge shard (${track}/${epoch}/${scope}): ${decoded.pooledRows.length} rows (${rows.length} matched, showing ${sliced.length}, ${decoded.uniqueDois.length} DOIs).`,
    };
  }

  const shards = m64.listM64Shards({ track, epoch, worldScope: scope });
  const matched = qLower ? shards.filter(s => `${s.shardPath} ${s.epoch} ${s.worldScope}`.toLowerCase().includes(qLower)) : shards;
  return {
    data: {
      mode: 'manifest',
      version: m64.M64_SHARD_MANIFEST.version,
      deliveryTier: m64.M64_SHARD_MANIFEST.deliveryTier,
      totalShards: m64.M64_SHARD_MANIFEST.totalShards,
      totalOhgeBytes: m64.M64_SHARD_MANIFEST.totalOhgeBytes,
      combinedUniqueDois: m64.M64_SHARD_MANIFEST.combinedUniqueDois,
      trackA: m64.M64_SHARD_MANIFEST.trackA,
      trackB: m64.M64_SHARD_MANIFEST.trackB,
      matchedShards: matched.length,
      shards: matched.slice(0, limit),
    },
    text: `M64 .ohge v1 manifest (${m64.M64_SHARD_MANIFEST.totalShards} shards, ${m64.M64_SHARD_MANIFEST.totalOhgeBytes} B): ${matched.length} matched.`,
  };
}

function parseOptionalFiniteNum(raw, flagName) {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = typeof raw === 'boolean' ? '' : String(raw).trim();
  const num = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(num)) {
    throw new CliError(`Invalid numeric value "${raw}" for ${flagName}.`, 'INVALID_NUMBER');
  }
  return num;
}

async function cmdAncientPathogens(flags) {
  const mod = await loadAncientPathogensModule();
  const region = flags.region ?? 'all';
  const bins = mod.filterPathogenBinsByRegion(region);
  const yearsBp = parseOptionalFiniteNum(flags['years-bp'], '--years-bp');
  const hits = parseOptionalFiniteNum(flags.hits, '--hits');
  const skeletons = parseOptionalFiniteNum(flags.skeletons, '--skeletons');
  if ((hits !== undefined) !== (skeletons !== undefined)) {
    throw new CliError('Provide both --hits and --skeletons together for Wilson 95% CI.', 'MISSING_REQUIRED_FLAG');
  }
  const inflectionRate = yearsBp !== undefined ? mod.evaluateZoonoticInflectionCurve(yearsBp) : null;
  const wilson =
    hits !== undefined && skeletons !== undefined ? mod.computeWilsonCi95(hits, skeletons) : null;
  return {
    data: {
      guard: mod.ANCIENT_PATHOGENS_GUARD,
      summary: mod.ANCIENT_PATHOGENS_SUMMARY_CONSTANTS,
      region,
      taxaCount: mod.ANCIENT_PATHOGEN_TAXA.length,
      taxa: mod.ANCIENT_PATHOGEN_TAXA,
      binCount: bins.length,
      bins,
      ...(inflectionRate !== null ? { yearsBp, inflectionRate } : {}),
      ...(wilson !== null ? { wilson } : {}),
      citations: Object.values(mod.ANCIENT_PATHOGENS_CITATIONS),
    },
    text: `Ancient Pathogens (OD-N12-04 historical-only, region=${region}): ${mod.ANCIENT_PATHOGEN_TAXA.length} taxa, ${bins.length} bins.`,
  };
}

async function cmdGeneLanguageEntropy(flags) {
  const mod = await loadGeneLanguageEntropyModule();
  const scope = flags.scope ?? 'all';
  const cases = mod.filterGeneLanguageCasesByScope(scope);
  const dG = parseOptionalFiniteNum(flags.dg, '--dg');
  const dL = parseOptionalFiniteNum(flags.dl, '--dl');
  const baseH = parseOptionalFiniteNum(flags['baseline-entropy'], '--baseline-entropy');
  const deltaZ = parseOptionalFiniteNum(flags['delta-z'], '--delta-z');
  if ((dG !== undefined) !== (dL !== undefined)) {
    throw new CliError('Provide both --dg and --dl together for D_GL discordance.', 'MISSING_REQUIRED_FLAG');
  }
  if (deltaZ !== undefined && baseH === undefined) {
    throw new CliError('--delta-z requires --baseline-entropy.', 'MISSING_REQUIRED_FLAG');
  }
  const discordance =
    dG !== undefined && dL !== undefined ? mod.computeGeneLanguageDiscordance(dG, dL) : null;
  const shiftedEntropy =
    baseH !== undefined ? mod.predictEntropyUnderIsolationShift(baseH, deltaZ ?? 1.0) : null;
  return {
    data: {
      constants: mod.GENE_LANGUAGE_CONSTANTS,
      scope,
      caseCount: cases.length,
      cases,
      ...(discordance ? { discordance } : {}),
      ...(shiftedEntropy !== null ? { baselineEntropy: baseH, deltaZ: deltaZ ?? 1.0, shiftedEntropy } : {}),
      citations: Object.values(mod.GENE_LANGUAGE_ENTROPY_CITATIONS),
    },
    text: `Gene-Language Entropy (scope=${scope}): ${cases.length} cases.`,
  };
}

async function cmdGhostAncestors(flags) {
  const mod = await loadGhostAncestorsModule();
  const maxGen = parsePositiveInt(flags['max-gen'], 25, 1, 50, '--max-gen');
  const autosomesC = parsePositiveInt(flags.autosomes, 22, 1, 200, '--autosomes');
  const mapLengthMorgans = parseOptionalFiniteNum(flags['map-morgans'], '--map-morgans') ?? 35.37;
  const generationYears = parseOptionalFiniteNum(flags['gen-years'], '--gen-years') ?? 28;
  const popN = parseOptionalFiniteNum(flags['pop-n'], '--pop-n') ?? 1_000_000;
  const curve = mod.computeGhostAncestorCurve(maxGen, { autosomesC, mapLengthMorgans, generationYears });
  const equilibrium = mod.computeSuperGhostEquilibrium({ effectivePopN: popN, autosomesC, mapLengthMorgans });
  return {
    data: {
      constants: mod.GHOST_ANCESTORS_CONSTANTS,
      curve,
      equilibrium,
      benchmarks: mod.SUPER_GHOST_BENCHMARKS,
      citations: Object.values(mod.GHOST_ANCESTORS_CITATIONS),
    },
    text: `Ghost Ancestors (g=1..${maxGen}, N=${popN}): T_MRCA=${equilibrium.tMrcaGen.toFixed(2)} gen, T_IA=${equilibrium.tIdenticalAncestorsGen.toFixed(2)} gen.`,
  };
}

async function cmdPaleodietCnv(flags) {
  const mod = await loadPaleodietCnvModule();
  const d13c = parseOptionalFiniteNum(flags.d13c, '--d13c');
  const d15n = parseOptionalFiniteNum(flags.d15n, '--d15n');
  const cnStart = parseOptionalFiniteNum(flags['cn-start'], '--cn-start');
  const cnEnd = parseOptionalFiniteNum(flags['cn-end'], '--cn-end');
  const tStartBp = parseOptionalFiniteNum(flags['t-start-bp'], '--t-start-bp');
  const tEndBp = parseOptionalFiniteNum(flags['t-end-bp'], '--t-end-bp');
  if (d15n !== undefined && d13c === undefined) {
    throw new CliError('--d15n requires --d13c to rank paleodiet envelopes.', 'MISSING_REQUIRED_FLAG');
  }
  const amyPresent = [cnStart, cnEnd, tStartBp, tEndBp].filter(v => v !== undefined).length;
  if (amyPresent > 0 && amyPresent < 4) {
    throw new CliError(
      'Provide all four flags --cn-start, --cn-end, --t-start-bp, and --t-end-bp together.',
      'MISSING_REQUIRED_FLAG',
    );
  }
  const c4Fraction = d13c !== undefined ? mod.computeC4DietFraction(d13c) : null;
  const rankedEnvelopes =
    d13c !== undefined && d15n !== undefined ? mod.rankPaleodietEnvelopes(d13c, d15n) : null;
  const amy1RatePerGen =
    amyPresent === 4 ? mod.computeAmy1ExpansionRatePerGen(cnStart, cnEnd, tStartBp, tEndBp) : null;
  return {
    data: {
      constants: mod.PALEODIET_CNV_CONSTANTS,
      envelopes: mod.PALEODIET_ISOTOPE_ENVELOPES,
      amy1Trajectories: mod.AMY1_COPY_TRAJECTORIES,
      microarrayBlindSpots: mod.MICROARRAY_CNV_BLIND_SPOTS,
      ...(c4Fraction !== null ? { delta13C: d13c, c4Fraction } : {}),
      ...(rankedEnvelopes ? { delta15N: d15n, rankedEnvelopes } : {}),
      ...(amy1RatePerGen !== null ? { amy1RatePerGen } : {}),
      citations: Object.values(mod.PALEODIET_CNV_CITATIONS),
    },
    text: `Paleodiet & AMY1 CNV: ${mod.PALEODIET_ISOTOPE_ENVELOPES.length} envelopes, ${mod.AMY1_COPY_TRAJECTORIES.length} AMY1 trajectories.`,
  };
}

async function cmdRecombinationAtlas(flags) {
  const mod = await loadRecombinationAtlasModule();
  const rawFemale = parseOptionalFiniteNum(flags['female-meioses'], '--female-meioses');
  const rawMale = parseOptionalFiniteNum(flags['male-meioses'], '--male-meioses');
  const femaleMeioses = rawFemale ?? (rawMale !== undefined ? 0 : 5);
  const maleMeioses = rawMale ?? 0;
  const segmentLengthMb = parseOptionalFiniteNum(flags['segment-mb'], '--segment-mb') ?? 10;
  const chr = flags.chr !== undefined ? parsePositiveInt(flags.chr, 1, 1, 22, '--chr') : undefined;
  const localRateScale = parseOptionalFiniteNum(flags['rate-scale'], '--rate-scale') ?? 1.0;
  const persistence = mod.computeAncestryTractPersistence({
    femaleMeioses,
    maleMeioses,
    segmentLengthMb,
    ...(chr !== undefined ? { chr } : {}),
    localRateScale,
  });
  return {
    data: {
      constants: mod.RECOMBINATION_DECODE_CONSTANTS,
      persistence,
      ...(chr !== undefined ? { chromosomeProfile: mod.getAutosomeRecombinationProfile(chr) } : {}),
      autosomeCount: mod.AUTOSOME_SEX_RECOMBINATION_MAPS.length,
      autosomes: mod.AUTOSOME_SEX_RECOMBINATION_MAPS,
      maternalAgeCgerCurve: mod.MATERNAL_AGE_CGER_CURVE,
      citations: Object.values(mod.RECOMBINATION_ATLAS_CITATIONS),
    },
    text: `Recombination Atlas (f=${femaleMeioses}, m=${maleMeioses}, x=${segmentLengthMb} Mb): E[L]=${persistence.expectedTractLengthMb.toFixed(3)} Mb, surv=${persistence.survivalProbabilityAtLength.toFixed(4)}.`,
  };
}

async function cmdPangenomeBias(flags) {
  const mod = await loadPangenomeBiasModule();
  const superpop = flags.superpop !== undefined ? mod.getSuperpopulationAscertainment(flags.superpop) : null;
  const linearPct = parseOptionalFiniteNum(flags['linear-pct'], '--linear-pct');
  const rawPangenomePct = parseOptionalFiniteNum(flags['pangenome-pct'], '--pangenome-pct');
  const baseUnrel = parseOptionalFiniteNum(flags['baseline-unreliable'], '--baseline-unreliable');
  const impUnrel = parseOptionalFiniteNum(flags['improved-unreliable'], '--improved-unreliable');
  if (rawPangenomePct !== undefined && linearPct === undefined) {
    throw new CliError('--pangenome-pct requires --linear-pct.', 'MISSING_REQUIRED_FLAG');
  }
  if ((baseUnrel !== undefined) !== (impUnrel !== undefined)) {
    throw new CliError(
      'Provide both --baseline-unreliable and --improved-unreliable together.',
      'MISSING_REQUIRED_FLAG',
    );
  }
  const pangenomePct = rawPangenomePct ?? 99.43;
  const blindSpot = linearPct !== undefined ? mod.computeLinearReferenceBlindSpot(linearPct, pangenomePct) : null;
  const unreliableReduction =
    baseUnrel !== undefined && impUnrel !== undefined
      ? mod.computeUnreliableReductionRatio(baseUnrel, impUnrel)
      : null;
  return {
    data: {
      coordinatePolicy: mod.PANGENOME_COORDINATE_POLICY,
      constants: mod.PANGENOME_BIAS_CONSTANTS,
      referenceEras: mod.REFERENCE_ERA_BENCHMARKS,
      superpopulations: mod.SUPERPOPULATION_ASCERTAINMENT,
      challengingLoci: mod.CHALLENGING_STRUCTURAL_LOCI,
      ...(superpop ? { selectedSuperpopulation: superpop } : {}),
      ...(blindSpot !== null ? { linearPct, pangenomePct, blindSpotFraction: blindSpot } : {}),
      ...(unreliableReduction !== null ? { unreliableReductionRatio: unreliableReduction } : {}),
      citations: Object.values(mod.PANGENOME_BIAS_CITATIONS),
    },
    text: `HPRC2 Pangenome Bias (OD-N13-02 GRCh37-safe): ${mod.REFERENCE_ERA_BENCHMARKS.length} reference eras, ${mod.SUPERPOPULATION_ASCERTAINMENT.length} superpopulations.`,
  };
}

async function cmdDomesticateComigration(flags) {
  const mod = await loadDomesticateComigrationModule();
  const species = flags.species ?? 'all';
  const corridors = mod.filterCorridorsBySpecies(species);
  const dH = parseOptionalFiniteNum(flags['delta-h'], '--delta-h');
  const dD = parseOptionalFiniteNum(flags['delta-d'], '--delta-d');
  if ((dH !== undefined) !== (dD !== undefined)) {
    throw new CliError('Provide both --delta-h and --delta-d together for C_HD concordance.', 'MISSING_REQUIRED_FLAG');
  }
  const concordance =
    dH !== undefined && dD !== undefined ? mod.computeHumanDomesticateConcordance(dH, dD) : null;
  return {
    data: {
      snapshotPolicy: mod.DOMESTICATE_SNAPSHOT_POLICY,
      constants: mod.DOMESTICATE_COMIGRATION_CONSTANTS,
      species,
      corridorCount: corridors.length,
      corridors,
      ...(concordance ? { concordance } : {}),
      citations: Object.values(mod.DOMESTICATE_COMIGRATION_CITATIONS),
    },
    text: `Domesticate Co-Migration (species=${species}): ${corridors.length} corridors.`,
  };
}

async function cmdAdnaTaphonomy(flags) {
  const mod = await loadAdnaTaphonomyModule();
  const regionRow = flags.region !== undefined ? mod.getRegionalTaphonomyRow(flags.region) : null;
  const tempC = parseOptionalFiniteNum(flags['temp-c'], '--temp-c') ?? regionRow?.meanAnnualTempC ?? 10.0;
  const burialAge = parseOptionalFiniteNum(flags['burial-age'], '--burial-age') ?? 2000;
  const adsorption = parseOptionalFiniteNum(flags.adsorption, '--adsorption') ?? 0;
  const preservation = mod.computeArrheniusPreservation(tempC, burialAge, adsorption);
  return {
    data: {
      snapshotPolicy: mod.ADNA_TAPHONOMY_SNAPSHOT_POLICY,
      constants: mod.ARRHENIUS_CONSTANTS,
      preservation,
      ...(regionRow ? { selectedRegion: regionRow } : {}),
      regionalCrosswalk: mod.REGIONAL_TAPHONOMY_M64_CROSSWALK,
      sedaDnaRegimes: mod.SEDADNA_DEPOSITIONAL_REGIMES,
      siltToSandEnrichmentRatio: mod.computeSedaDnaEnrichmentRatio(
        'lacustrine_laminated_silt',
        'alluvial_laminated_sand',
      ),
      citations: Object.values(mod.ADNA_TAPHONOMY_CITATIONS),
    },
    text: `aDNA Taphonomy (T=${tempC} C, age=${burialAge} yr): half-life=${preservation.halfLifeYr.toFixed(2)} yr, surviving=${preservation.survivingFraction.toFixed(6)}.`,
  };
}

async function cmdLanguageAtlas(flags) {
  const la = await loadLanguageAtlasModule();
  const VALID_LA_MODES = new Set(['summary', 'nodes', 'node', 'lineage', 'concordance', 'year']);
  const VALID_LA_EPOCHS = new Set(la.LANGUAGE_EXTENDED_EPOCH_IDS);
  const VALID_LA_ATTESTATIONS = new Set(['attested_written', 'reconstructed_consensus', 'hypothesized_substrate']);
  const requireNonEmptyFlag = (val, name) => {
    if (val === undefined) return undefined;
    const trimmed = typeof val === 'string' ? val.trim() : '';
    if (!trimmed) throw new CliError(`${name} must be a non-empty string.`, 'INVALID_ARG');
    return trimmed;
  };
  const mode = validateEnum(
    flags.mode !== undefined
      ? flags.mode
      : flags['node-id'] !== undefined
        ? 'node'
        : flags.glottocode !== undefined ||
            flags.iso !== undefined ||
            flags.query !== undefined ||
            flags.epoch !== undefined ||
            flags.tier !== undefined ||
            flags.scope !== undefined ||
            flags.attestation !== undefined
          ? 'nodes'
          : flags['year-ce'] !== undefined
            ? 'year'
            : 'summary',
    VALID_LA_MODES,
    '--mode',
  );
  const limit = parsePositiveInt(flags.limit, 40, 1, 500, '--limit');
  const tier = flags.tier !== undefined ? parsePositiveInt(flags.tier, 1, 1, 4, '--tier') : undefined;
  const epoch = requireNonEmptyFlag(flags.epoch, '--epoch');
  if (epoch !== undefined && !VALID_LA_EPOCHS.has(epoch)) {
    throw new CliError(`Invalid value "${epoch}" for --epoch.`, 'INVALID_ENUM');
  }
  const scope = requireNonEmptyFlag(flags.scope, '--scope');
  if (
    scope !== undefined &&
    !Object.hasOwn(la.LANGUAGE_SCOPE_TO_WORLD_SCOPE, scope) &&
    !Object.hasOwn(la.WORLD_SCOPE_TO_LANGUAGE_SCOPE, scope)
  ) {
    throw new CliError(`Invalid value "${scope}" for --scope.`, 'INVALID_ENUM');
  }
  const attestation = requireNonEmptyFlag(flags.attestation, '--attestation');
  if (attestation !== undefined && !VALID_LA_ATTESTATIONS.has(attestation)) {
    throw new CliError(`Invalid value "${attestation}" for --attestation.`, 'INVALID_ENUM');
  }
  const gc = requireNonEmptyFlag(flags.glottocode, '--glottocode');
  const iso = requireNonEmptyFlag(flags.iso, '--iso');
  const nodeId = requireNonEmptyFlag(flags['node-id'], '--node-id');
  if (flags.query !== undefined && typeof flags.query !== 'string') {
    throw new CliError('--query must be a string.', 'INVALID_ARG');
  }
  const query = typeof flags.query === 'string' ? flags.query.trim() : '';
  const yearCe = parseOptionalFiniteNum(flags['year-ce'], '--year-ce');
  if (yearCe !== undefined && (yearCe < -10000 || yearCe > 2500)) {
    throw new CliError(`--year-ce "${yearCe}" is outside supported bounds [-10000, 2500].`, 'INVALID_NUMBER');
  }

  if (mode === 'summary') {
    const summary = la.getLanguageAtlasSummary();
    const ds = la.loadLanguageAtlas();
    return {
      data: {
        mode,
        summary,
        epochCheckpoints: ds.epochCheckpoints,
        citations: Object.values(la.LANGUAGE_ATLAS_CITATIONS),
      },
      text: `Language Atlas (Glottolog ${summary.glottologVersion}, ${summary.spdx}): ${summary.totalNodes} nodes (${summary.familiesCount} families, ${summary.subfamiliesCount} subfamilies, ${summary.parentLanguagesCount} parent languages, ${summary.dialectsCount} dialects), ${summary.extendedEpochCount} epochs, ${summary.concordanceCaseCount} concordance cases.`,
    };
  }

  if (mode === 'concordance') {
    const cases = la.listLanguageConcordanceCases(nodeId);
    return {
      data: { mode, count: cases.length, cases },
      text: `Language Atlas Concordance Cases (${cases.length}): ${cases.map(c => c.id).join(', ')}`,
    };
  }

  if (mode === 'year') {
    if (yearCe === undefined) {
      throw new CliError('mode="year" requires --year-ce <year> (e.g. -2400 or 1675).', 'MISSING_REQUIRED_FLAG');
    }
    const resolution = la.resolveLinguisticYear(yearCe);
    const yearFilterOpts = {
      ...(tier !== undefined ? { tier } : {}),
      ...(scope !== undefined ? { scope } : {}),
      ...(attestation !== undefined ? { attestation } : {}),
    };
    const activeNodes = la.getLanguageNodesByEpoch(resolution.effectiveEpoch, yearFilterOpts);
    return {
      data: {
        mode,
        resolution,
        ...(tier !== undefined || scope !== undefined || attestation !== undefined
          ? { filters: { tier: tier ?? null, scope: scope ?? null, attestation: attestation ?? null } }
          : {}),
        activeNodeCount: activeNodes.length,
      },
      text: `Linguistic Year ${yearCe} CE -> effectiveEpoch=${resolution.effectiveEpoch} (nearest=${resolution.nearestCheckpoint}, activeNodes=${activeNodes.length}).`,
    };
  }

  if (mode === 'node' || mode === 'lineage') {
    if (!nodeId) {
      throw new CliError(`mode="${mode}" requires --node-id <id>.`, 'MISSING_REQUIRED_FLAG');
    }
    const node = la.getLanguageNodeById(nodeId);
    if (!node) {
      throw new CliError(`Unknown language atlas node ID "${nodeId}".`, 'UNKNOWN_NODE');
    }
    const breadcrumb = la.getLanguageHierarchyBreadcrumb(nodeId);
    const swatch = la.getLanguageSwatch(nodeId);
    const children = la.getLanguageChildren(nodeId);
    const lineage = la.getDiachronicAncestryChain(nodeId) ?? null;
    const resolvedAttestation = yearCe !== undefined ? la.resolveEpochAttestation(node, yearCe) : null;
    return {
      data: {
        mode,
        node,
        breadcrumb,
        swatch,
        childrenCount: children.length,
        children,
        lineage,
        ...(resolvedAttestation !== null ? { yearCe, resolvedAttestation } : {}),
      },
      text: `Language Node ${node.id} (Tier ${node.tier}, ${node.glottocode}): ${node.name}, children=${children.length}${lineage ? `, ancChain=${lineage.ancestorsRootToNode.map(n => n.id).join(' -> ')}` : ''}.`,
    };
  }

  // mode === 'nodes'
  let matches = la.searchLanguageAtlas(query, {
    ...(tier !== undefined ? { tier } : {}),
    ...(epoch !== undefined ? { epoch } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(attestation !== undefined ? { attestation } : {}),
  });

  if (gc !== undefined) {
    const gcIds = new Set(la.lookupLanguageByGlottocode(gc).map(n => n.id));
    matches = matches.filter(n => gcIds.has(n.id));
  }
  if (iso !== undefined) {
    const isoIds = new Set(la.lookupLanguageByIso6393(iso).map(n => n.id));
    matches = matches.filter(n => isoIds.has(n.id));
  }

  const sliced = matches.slice(0, limit);
  return {
    data: {
      mode,
      ...(gc !== undefined ? { glottocode: gc } : {}),
      ...(iso !== undefined ? { iso } : {}),
      filters: { tier: tier ?? null, epoch: epoch ?? null, scope: scope ?? null, attestation: attestation ?? null, query },
      count: matches.length,
      totalMatched: matches.length,
      returned: sliced.length,
      nodes: sliced,
    },
    text: `Language Atlas nodes matched=${matches.length} (showing ${sliced.length}).`,
  };
}

async function cmdGenUi(flags = {}) {
  const source = typeof flags.source === 'string' ? flags.source.trim() : '';
  if (!source) {
    throw new CliError(
      `Missing required --source <${GENUI_SOURCE_LIST.join('|')}>.`,
      'MISSING_REQUIRED_FLAG',
    );
  }
  if (!VALID_GENUI_SOURCES.has(source)) {
    throw new CliError(
      `Invalid --source "${source}". Expected one of: ${GENUI_SOURCE_LIST.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }

  const format = flags.format !== undefined ? String(flags.format).trim() : 'markdown';
  if (!VALID_GENUI_FORMATS.has(format)) {
    throw new CliError(
      `Invalid --format "${format}". Expected one of: ${GENUI_FORMAT_LIST.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }

  const theme = flags.theme !== undefined ? String(flags.theme).trim() : 'navy-gold-light';
  if (!VALID_GENUI_THEMES.has(theme)) {
    throw new CliError(
      `Invalid --theme "${theme}". Expected one of: ${GENUI_THEME_LIST.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }

  const includePrivateCoords = Boolean(flags['include-private-coords']);
  const params = {};
  if (flags.target !== undefined) params.target = String(flags.target);
  if (flags.preset !== undefined) params.preset = String(flags.preset);
  if (flags.adc !== undefined) params.adc = String(flags.adc);
  if (flags.epoch !== undefined) params.epoch = String(flags.epoch);
  if (flags.slice !== undefined) params.slice = String(flags.slice);
  if (flags.region !== undefined) params.region = String(flags.region);
  if (flags.scope !== undefined) params.scope = String(flags.scope);
  if (flags.era !== undefined) params.era = String(flags.era);
  if (flags.granularity !== undefined) params.granularity = String(flags.granularity);
  if (flags.clade !== undefined) params.clade = String(flags.clade);
  if (flags['focus-composite-id'] !== undefined) params.focusCompositeId = String(flags['focus-composite-id']);
  if (flags.track !== undefined) params.track = String(flags.track);
  if (flags['non-clinical'] !== undefined) params.nonClinical = Boolean(flags['non-clinical']);
  if (flags.variants !== undefined) params.variants = String(flags.variants);
  if (flags['sample-id'] !== undefined) params.sampleId = String(flags['sample-id']);
  if (flags.file !== undefined) params.file = String(flags.file);

  const requestedFormats = flags.json
    ? [...new Set(['json', 'svg', 'markdown', format])]
    : [...new Set(['json', format])];

  let envelope;
  try {
    envelope = await renderGenUiForSource({
      source,
      params,
      formats: requestedFormats,
      theme,
      includePrivateCoords,
      resolveTargetFn: rawTarget => resolveTarget(rawTarget),
      readFileFn: filePath =>
        readLocalFileSafe(filePath, MAX_TEXT_FILE_BYTES, 'target file', flags).text,
    });
  } catch (err) {
    if (err instanceof CliError) throw err;
    throw new CliError(err instanceof Error ? err.message : String(err), 'INVALID_ARGUMENT');
  }

  const text =
    format === 'svg'
      ? envelope.svg
      : format === 'html'
        ? envelope.html
        : format === 'json'
          ? JSON.stringify(envelope.scene, null, 2)
          : envelope.markdown;

  return { data: envelope, text };
}

async function cmdArgTreeExplorer(flags = {}) {
  const mod = await loadArgTreeExplorerModule();
  const n = parseOptionalFiniteNum(flags.n, '--n');
  const lengthBp = parseOptionalFiniteNum(flags['length-bp'], '--length-bp');
  const rho = parseOptionalFiniteNum(flags.rho, '--rho');
  const seed = parseOptionalFiniteNum(flags.seed, '--seed');
  if (n === undefined) throw new CliError('Missing required --n <2..12>.', 'MISSING_REQUIRED_FLAG');
  if (lengthBp === undefined) throw new CliError('Missing required --length-bp <100..10000000>.', 'MISSING_REQUIRED_FLAG');
  if (rho === undefined) throw new CliError('Missing required --rho <0..50>.', 'MISSING_REQUIRED_FLAG');
  if (seed === undefined) throw new CliError('Missing required --seed <0..4294967295>.', 'MISSING_REQUIRED_FLAG');
  const includeEdges = Boolean(flags['include-edges']);
  let sim;
  try {
    sim = mod.simulateArgTreeSequence({ n, lengthBp, rho, seed });
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err), 'INVALID_ARGUMENT');
  }
  const { edges, ...summary } = sim;
  const data = {
    guard: mod.ARG_TREE_EXPLORER_GUARD,
    ...summary,
    ...(includeEdges ? { edges } : {}),
    citations: Object.values(mod.ARG_TREE_EXPLORER_CITATIONS),
  };
  return {
    data,
    text: `ARG Tree Explorer (n=${sim.n}, L=${sim.lengthBp} bp, rho=${sim.rho}, seed=${sim.seed}): trees=${sim.numLocalTrees}, SPR=${sim.sprTransitionCount}, edges=${sim.succinctEdgeCount}/${sim.explicitEdgeCount} (${sim.edgeCompressionRatio.toFixed(2)}x), meanTMRCA=${sim.meanTmrca.toFixed(4)}.`,
  };
}

async function cmdArchaicDeserts(flags = {}) {
  const mod = await loadArchaicDesertsModule();
  if (flags.mode === undefined) {
    throw new CliError('Missing required --mode <tract|pulse|ode|catalog>.', 'MISSING_REQUIRED_FLAG');
  }
  const mode = validateEnum(flags.mode, new Set(['tract', 'pulse', 'ode', 'catalog']), '--mode');
  const allowedByMode = {
    catalog: new Set(['mode']),
    tract: new Set(['mode', 'm', 'r', 'generations', 'threshold-mb']),
    pulse: new Set(['mode', 'sample-age-bp', 'mean-tract-mb', 'm', 'r', 'gen-years']),
    ode: new Set(['mode', 'p0', 's', 'generations', 'p-target']),
  }[mode];
  for (const key of Object.keys(flags)) {
    if (!GLOBAL_FLAGS.has(key) && !allowedByMode.has(key)) {
      throw new CliError(`Flag "--${key}" is not valid for archaic-deserts --mode ${mode}.`, 'UNKNOWN_FLAG');
    }
  }
  if (mode === 'catalog') {
    return {
      data: {
        mode,
        guard: mod.ARCHAIC_DESERT_GUARD,
        deserts: mod.CANONICAL_ARCHAIC_DESERTS,
        citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS),
      },
      text: `Archaic Deserts Catalog (${mod.CANONICAL_ARCHAIC_DESERTS.length} canonical modern deserts, Zlatý kůň chr1 caveat documented).`,
    };
  }
  try {
    if (mode === 'tract') {
      const m = parseOptionalFiniteNum(flags.m, '--m');
      const generations = parseOptionalFiniteNum(flags.generations, '--generations');
      if (m === undefined) throw new CliError('mode="tract" requires --m <0..0.5>.', 'MISSING_REQUIRED_FLAG');
      if (generations === undefined) throw new CliError('mode="tract" requires --generations <1+1e-9..100000>.', 'MISSING_REQUIRED_FLAG');
      const rMorgansPerMb = parseOptionalFiniteNum(flags.r, '--r');
      const thresholdMb = parseOptionalFiniteNum(flags['threshold-mb'], '--threshold-mb');
      const result = mod.computeArchaicTractDecay({
        m,
        generations,
        ...(rMorgansPerMb !== undefined ? { rMorgansPerMb } : {}),
        ...(thresholdMb !== undefined ? { thresholdMb } : {}),
      });
      return {
        data: { mode, guard: mod.ARCHAIC_DESERT_GUARD, result, citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS) },
        text: `Archaic Tract Decay (m=${m}, t=${generations} gen): expectedTract=${result.expectedTractMb.toFixed(4)} Mb, survival=${result.survivalProbAtThreshold.toFixed(4)}.`,
      };
    }
    if (mode === 'pulse') {
      const sampleAgeBp = parseOptionalFiniteNum(flags['sample-age-bp'], '--sample-age-bp');
      const meanTractMb = parseOptionalFiniteNum(flags['mean-tract-mb'], '--mean-tract-mb');
      const m = parseOptionalFiniteNum(flags.m, '--m');
      if (sampleAgeBp === undefined) throw new CliError('mode="pulse" requires --sample-age-bp <0..150000>.', 'MISSING_REQUIRED_FLAG');
      if (meanTractMb === undefined) throw new CliError('mode="pulse" requires --mean-tract-mb <1e-6..500>.', 'MISSING_REQUIRED_FLAG');
      if (m === undefined) throw new CliError('mode="pulse" requires --m <0..0.5>.', 'MISSING_REQUIRED_FLAG');
      const rMorgansPerMb = parseOptionalFiniteNum(flags.r, '--r');
      const genYears = parseOptionalFiniteNum(flags['gen-years'], '--gen-years');
      const result = mod.estimateAdmixturePulseDate({
        sampleAgeBp,
        meanTractMb,
        m,
        ...(rMorgansPerMb !== undefined ? { rMorgansPerMb } : {}),
        ...(genYears !== undefined ? { genYears } : {}),
      });
      return {
        data: { mode, guard: mod.ARCHAIC_DESERT_GUARD, result, citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS) },
        text: `Archaic Pulse Date: ${result.pulseAgeBaselineBp.toFixed(1)} BP (${result.pulseAgeMinBp.toFixed(1)}..${result.pulseAgeMaxBp.toFixed(1)} BP across 26..32 yr/gen, ${result.inferredGenerations.toFixed(2)} gen).`,
      };
    }
    const p0 = parseOptionalFiniteNum(flags.p0, '--p0');
    const s = parseOptionalFiniteNum(flags.s, '--s');
    const generations = parseOptionalFiniteNum(flags.generations, '--generations');
    if (p0 === undefined) throw new CliError('mode="ode" requires --p0 <1e-9..0.5>.', 'MISSING_REQUIRED_FLAG');
    if (s === undefined) throw new CliError('mode="ode" requires --s <1e-12..2>.', 'MISSING_REQUIRED_FLAG');
    if (generations === undefined) throw new CliError('mode="ode" requires --generations <0..100000>.', 'MISSING_REQUIRED_FLAG');
    const pTarget = parseOptionalFiniteNum(flags['p-target'], '--p-target');
    const result = mod.evaluateDesertPurgingOde({
      p0,
      s,
      generations,
      ...(pTarget !== undefined ? { pTarget } : {}),
    });
    return {
      data: { mode, guard: mod.ARCHAIC_DESERT_GUARD, result, citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS) },
      text: `Desert Purging ODE (p0=${p0}, s=${s}, t=${generations}): ancestry=${result.ancestryAtT.toFixed(6)}, purged=${(result.purgedFraction * 100).toFixed(2)}%, cleared=${result.clearedAtT}.`,
    };
  } catch (err) {
    if (err instanceof CliError) throw err;
    throw new CliError(err instanceof Error ? err.message : String(err), 'INVALID_ARGUMENT');
  }
}

async function cmdSelectionSvLab(flags = {}) {
  const mod = await loadSelectionSvLabModule();
  if (flags.mode === undefined) {
    throw new CliError('Missing required --mode <selection|sv-blindspot|sv-classes|presets>.', 'MISSING_REQUIRED_FLAG');
  }
  const mode = validateEnum(flags.mode, new Set(['selection', 'sv-blindspot', 'sv-classes', 'presets']), '--mode');
  const allowedByMode = {
    presets: new Set(['mode']),
    'sv-classes': new Set(['mode']),
    'sv-blindspot': new Set(['mode', 'long-read', 'short-read', 'snp-array', 'preset']),
    selection: new Set(['mode', 'p0', 'h', 'epochs-json']),
  }[mode];
  for (const key of Object.keys(flags)) {
    if (!GLOBAL_FLAGS.has(key) && !allowedByMode.has(key)) {
      throw new CliError(`Flag "--${key}" is not valid for selection-sv-lab --mode ${mode}.`, 'UNKNOWN_FLAG');
    }
  }
  if (mode === 'presets') {
    return {
      data: {
        mode,
        guard: mod.SELECTION_SV_GUARD,
        presets: mod.CANONICAL_SELECTION_PRESETS,
        benchmarks: mod.SCHLOISSNIG_2025_BENCHMARKS,
        svClassBenchmarks: mod.SV_CLASS_RECALL_BENCHMARKS,
        citations: Object.values(mod.SELECTION_SV_CITATIONS),
      },
      text: `Selection & SV Lab Presets (${mod.CANONICAL_SELECTION_PRESETS.length} unembargoed loci, Schloissnig 2025 1,019-genome benchmarks).`,
    };
  }
  if (mode === 'sv-classes') {
    const summaries = mod.summarizeSvClassBlindSpots();
    return {
      data: { mode, guard: mod.SELECTION_SV_GUARD, summaries, citations: Object.values(mod.SELECTION_SV_CITATIONS) },
      text: `SV Class Blind Spots (${summaries.length} classes; VNTR short-read blind spot ${(summaries.find(x => x.svClass === 'vntr_tandem_repeat').shortReadBlindSpotFraction * 100).toFixed(1)}%).`,
    };
  }
  try {
    if (mode === 'sv-blindspot') {
      let lr = parseOptionalFiniteNum(flags['long-read'], '--long-read');
      let sr = parseOptionalFiniteNum(flags['short-read'], '--short-read');
      let arr = parseOptionalFiniteNum(flags['snp-array'], '--snp-array');
      if (flags.preset !== undefined) {
        const preset = validateEnum(flags.preset, new Set(['african', 'non_african']), '--preset');
        if (lr === undefined) {
          lr = preset === 'african'
            ? mod.SCHLOISSNIG_2025_BENCHMARKS.africanMedianSvs
            : mod.SCHLOISSNIG_2025_BENCHMARKS.nonAfricanMedianSvs;
        }
        if (sr === undefined) {
          sr = preset === 'african'
            ? mod.SCHLOISSNIG_2025_BENCHMARKS.africanShortReadMedianSvs
            : mod.SCHLOISSNIG_2025_BENCHMARKS.nonAfricanShortReadMedianSvs;
        }
        if (arr === undefined) arr = mod.SCHLOISSNIG_2025_BENCHMARKS.snpArrayDirectTagSvs;
      }
      if (lr === undefined) throw new CliError('mode="sv-blindspot" requires --long-read or --preset african|non_african.', 'MISSING_REQUIRED_FLAG');
      if (sr === undefined) throw new CliError('mode="sv-blindspot" requires --short-read or --preset african|non_african.', 'MISSING_REQUIRED_FLAG');
      if (arr === undefined) throw new CliError('mode="sv-blindspot" requires --snp-array or --preset african|non_african.', 'MISSING_REQUIRED_FLAG');
      const result = mod.computeSvBlindSpotMetrics({ longReadCount: lr, shortReadCount: sr, snpArrayCount: arr });
      return {
        data: {
          mode,
          guard: mod.SELECTION_SV_GUARD,
          ...(flags.preset !== undefined ? { preset: flags.preset } : {}),
          result,
          africanVsNonAfricanExcessRatio: mod.SCHLOISSNIG_2025_BENCHMARKS.africanVsNonAfricanExcessRatio,
          citations: Object.values(mod.SELECTION_SV_CITATIONS),
        },
        text: `SV Blind-Spot Metrics: short-read recall ${(result.shortReadRecall * 100).toFixed(2)}% (blind spot ${(result.shortReadBlindSpotFraction * 100).toFixed(2)}%, gain ${result.longReadDiscoveryGainVsShortRead.toFixed(2)}x).`,
      };
    }
    const p0 = parseOptionalFiniteNum(flags.p0, '--p0');
    if (p0 === undefined) throw new CliError('mode="selection" requires --p0 <0..1>.', 'MISSING_REQUIRED_FLAG');
    const h = parseOptionalFiniteNum(flags.h, '--h');
    if (typeof flags['epochs-json'] !== 'string' || !flags['epochs-json'].trim()) {
      throw new CliError('mode="selection" requires --epochs-json \'[{"label":"...","generations":100,"s":0.02}]\'.', 'MISSING_REQUIRED_FLAG');
    }
    let epochs;
    try {
      epochs = JSON.parse(flags['epochs-json']);
    } catch {
      throw new CliError('Invalid JSON for --epochs-json.', 'INVALID_ARGUMENT');
    }
    if (!Array.isArray(epochs)) {
      throw new CliError('--epochs-json must decode to a JSON array.', 'INVALID_ARGUMENT');
    }
    for (let i = 0; i < epochs.length; i++) {
      const ep = epochs[i];
      if (!ep || typeof ep !== 'object' || Array.isArray(ep)) {
        throw new CliError(`epochs[${i}] must be a JSON object.`, 'INVALID_ARGUMENT');
      }
      for (const k of Object.keys(ep)) {
        if (k !== 'label' && k !== 'generations' && k !== 's') {
          throw new CliError(`Unknown property "${k}" in epochs[${i}].`, 'INVALID_ARGUMENT');
        }
        if (ep[k] === null) {
          throw new CliError(`Invalid null value for epochs[${i}].${k}.`, 'INVALID_ARGUMENT');
        }
      }
      if (ep.label !== undefined && typeof ep.label !== 'string') {
        throw new CliError(`Invalid type for epochs[${i}].label: expected string.`, 'INVALID_ARGUMENT');
      }
    }
    const result = mod.simulateTimeVariantSelection({
      p0,
      ...(h !== undefined ? { h } : {}),
      epochs,
    });
    return {
      data: { mode, guard: mod.SELECTION_SV_GUARD, result, citations: Object.values(mod.SELECTION_SV_CITATIONS) },
      text: `Selection Trajectory (p0=${p0}, gens=${result.totalGenerations}): final=${result.finalFrequency.toFixed(6)}, peak=${result.peakFrequency.toFixed(6)} at gen ${result.peakGeneration}, reversed=${result.reversedDirection}.`,
    };
  } catch (err) {
    if (err instanceof CliError) throw err;
    throw new CliError(err instanceof Error ? err.message : String(err), 'INVALID_ARGUMENT');
  }
}

/**
 * Pure reusable CLI runner. Never calls process.exit or writes directly to process.stdout/stderr,
 * returning { exitCode, stdout, stderr, data } so tests can invoke it directly.
 */
export async function runCli(argv = []) {
  let wantsJson = Array.isArray(argv) && argv.some(a => /^--json(?:=(?:true|1))?$/i.test(String(a)));
  try {
    const { command, flags, positionals } = parseArgv(argv);
    wantsJson = Boolean(flags.json);
    if (positionals.length > 0) {
      throw new CliError(
        `Unexpected positional argument "${positionals[0]}". Use named --flags (run "help" for usage).`,
        'UNKNOWN_ARGUMENT',
      );
    }

    const provCfg = await validateCliProvenanceFlags(flags, CliError);

    if (flags.version && !command) {
      const data = { name: PACKAGE_NAME, version: CLI_VERSION };
      const provenance = provCfg ? await writeCliProvenanceArtifacts(provCfg, flags, 'version', data, CliError) : undefined;
      return {
        exitCode: 0,
        stdout: wantsJson ? JSON.stringify(data, null, 2) : `${PACKAGE_NAME} v${CLI_VERSION}`,
        stderr: '',
        data,
        ...(provenance ? { provenance } : {}),
      };
    }

    if (!command || command === 'help' || flags.help) {
      const text = buildUsageText();
      const data = {
        name: PACKAGE_NAME,
        version: CLI_VERSION,
        commands: [
          'help',
          'catalog',
          'list-epochs',
          'list-groups',
          'list-haplogroups',
          'list-traits',
          'list-historical',
          'territories',
          'admixture',
          'ghost',
          'closest',
          'kriging',
          'pies',
          'ydna',
          'migration',
          'trait-map',
          'gedmatch',
          'estimate-ancestry',
          'genome',
          'identifiability',
          'chronology',
          'duo-phase',
          'atlas',
          'demographics',
          'mtdna',
          'prehistoric-atlas',
          'rsid-explorer',
          'open-basis-pane',
          'frame-migration',
          'sex-biased-mobility',
          'phylotree-audit',
          'm64-shards',
          'ancient-pathogens',
          'gene-language-entropy',
          'ghost-ancestors',
          'paleodiet-cnv',
          'recombination-atlas',
          'pangenome-bias',
          'domesticate-comigration',
          'adna-taphonomy',
          'language-atlas',
          'genui',
          'arg-tree-explorer',
          'archaic-deserts',
          'selection-sv-lab',
          ...V310_COMMAND_NAMES,
          ...V320_COMMAND_NAMES,
          ...V330_COMMAND_NAMES,
        ],
      };
      const provenance = provCfg ? await writeCliProvenanceArtifacts(provCfg, flags, 'help', data, CliError) : undefined;
      return {
        exitCode: 0,
        stdout: wantsJson ? JSON.stringify(data, null, 2) : text,
        stderr: '',
        data,
        ...(provenance ? { provenance } : {}),
      };
    }

    validateCommandFlags(command, flags);

    let result;
    switch (command) {
      case 'catalog':
        result = await cmdCatalog(flags);
        break;
      case 'list-epochs':
        result = await cmdListEpochs(flags);
        break;
      case 'list-groups':
        result = await cmdListGroups(flags);
        break;
      case 'list-haplogroups':
        result = cmdListHaplogroups(flags);
        break;
      case 'list-traits':
        result = cmdListTraits(flags);
        break;
      case 'list-historical':
        result = cmdListHistorical();
        break;
      case 'territories':
        result = await cmdTerritories(flags);
        break;
      case 'admixture':
        result = cmdAdmixture(flags);
        break;
      case 'ghost':
        result = cmdGhost(flags);
        break;
      case 'closest':
        result = await cmdClosest(flags);
        break;
      case 'kriging':
        result = await cmdKriging(flags);
        break;
      case 'pies':
        result = cmdPies(flags);
        break;
      case 'ydna':
        result = await cmdYdna(flags);
        break;
      case 'migration':
        result = cmdMigration(flags);
        break;
      case 'trait-map':
        result = await cmdTraitMap(flags);
        break;
      case 'gedmatch':
        result = cmdGedmatch(flags);
        break;
      case 'estimate-ancestry':
        result = await cmdEstimateAncestry(flags);
        break;
      case 'genome':
        result = cmdGenome(flags);
        break;
      case 'identifiability':
        result = await cmdIdentifiability(flags);
        break;
      case 'chronology':
        result = await cmdChronology(flags);
        break;
      case 'duo-phase':
        result = cmdDuoPhase(flags);
        break;
      case 'atlas':
        result = await cmdAtlas(flags);
        break;
      case 'demographics':
        result = cmdDemographics(flags);
        break;
      case 'mtdna':
        result = await cmdMtDna(flags);
        break;
      case 'prehistoric-atlas':
        result = await cmdPrehistoricAtlas(flags);
        break;
      case 'rsid-explorer':
        result = await cmdRsidExplorer(flags);
        break;
      case 'open-basis-pane':
        result = await cmdOpenBasisPane(flags);
        break;
      case 'frame-migration':
        result = await cmdFrameMigration(flags);
        break;
      case 'sex-biased-mobility':
        result = await cmdSexBiasedMobility(flags);
        break;
      case 'phylotree-audit':
        result = await cmdPhylotreeAudit(flags);
        break;
      case 'm64-shards':
        result = await cmdM64Shards(flags);
        break;
      case 'ancient-pathogens':
        result = await cmdAncientPathogens(flags);
        break;
      case 'gene-language-entropy':
        result = await cmdGeneLanguageEntropy(flags);
        break;
      case 'ghost-ancestors':
        result = await cmdGhostAncestors(flags);
        break;
      case 'paleodiet-cnv':
        result = await cmdPaleodietCnv(flags);
        break;
      case 'recombination-atlas':
        result = await cmdRecombinationAtlas(flags);
        break;
      case 'pangenome-bias':
        result = await cmdPangenomeBias(flags);
        break;
      case 'domesticate-comigration':
        result = await cmdDomesticateComigration(flags);
        break;
      case 'adna-taphonomy':
        result = await cmdAdnaTaphonomy(flags);
        break;
      case 'language-atlas':
        result = await cmdLanguageAtlas(flags);
        break;
      case 'genui':
        result = await cmdGenUi(flags);
        break;
      case 'arg-tree-explorer':
        result = await cmdArgTreeExplorer(flags);
        break;
      case 'archaic-deserts':
        result = await cmdArchaicDeserts(flags);
        break;
      case 'selection-sv-lab':
        result = await cmdSelectionSvLab(flags);
        break;
      default:
        if (V310_COMMAND_NAMES.includes(command)) {
          result = await dispatchV310Cli(command, flags, CliError);
          break;
        }
        if (V320_COMMAND_NAMES.includes(command)) {
          result = await dispatchV320Cli(command, flags, CliError);
          break;
        }
        if (V330_COMMAND_NAMES.includes(command)) {
          result = await dispatchV330Cli(command, flags, CliError);
          break;
        }
        throw new CliError(
          `Unknown command "${command}". Run "help" to see available commands.`,
          'UNKNOWN_COMMAND',
        );
    }

    const provenance = provCfg
      ? await writeCliProvenanceArtifacts(provCfg, flags, command, result.data, CliError)
      : undefined;

    return {
      exitCode: 0,
      stdout: wantsJson ? JSON.stringify(result.data, null, 2) : result.text,
      stderr: '',
      data: result.data,
      ...(provenance ? { provenance } : {}),
    };
  } catch (err) {
    const code = err instanceof CliError ? err.code : 'RUNTIME_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    const details = err instanceof CliError && err.details !== undefined ? err.details : undefined;
    const errorPayload = {
      ok: false,
      code,
      error: message,
      ...(details !== undefined ? { details } : {}),
    };
    return {
      exitCode: 1,
      stdout: '',
      stderr: wantsJson ? JSON.stringify(errorPayload, null, 2) : `Error [${code}]: ${message}`,
      data: errorPayload,
    };
  }
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const invokedPath = path.resolve(process.argv[1]);
  if (selfPath === invokedPath) return true;
  try {
    return realpathSync(selfPath) === realpathSync(invokedPath);
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const res = await runCli(process.argv.slice(2));
  if (res.stdout) {
    process.stdout.write(res.stdout.endsWith('\n') ? res.stdout : `${res.stdout}\n`);
  }
  if (res.stderr) {
    process.stderr.write(res.stderr.endsWith('\n') ? res.stderr : `${res.stderr}\n`);
  }
  process.exitCode = res.exitCode;
}
