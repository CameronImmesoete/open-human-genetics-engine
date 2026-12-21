/**
 * Shared fail-closed GenUI scene runner for CLI (`genui`) and STDIO MCP (`ohge_render_genui` / `g25_render_genui`).
 * Lazily loads `../dist/genui/index.js` and domain shards on demand; zero external dependencies.
 */

import * as g25 from '../dist/index.js';
import {
  ensureMtDnaBaselinesLoaded,
  loadFrameMigrationModule,
  loadGenUiModule,
  loadM64ManifestModule,
  loadM64ShardFromDisk,
  loadNonClinicalRsidModule,
  loadOpenBasisPaneModule,
  loadPhylotreeAuditorModule,
  loadPrehistoricAtlasOnce,
  loadRsidExplorerModule,
} from './shard-loader.mjs';

export const GENUI_SOURCE_LIST = Object.freeze([
  'admixture',
  'mtdna',
  'ydna',
  'prehistoric-atlas',
  'demographics',
  'm64-shards',
  'rsid-explorer',
  'pane',
  'frame-lite',
  'phylotree',
]);

export const GENUI_FORMAT_LIST = Object.freeze(['json', 'svg', 'markdown', 'html']);
export const GENUI_THEME_LIST = Object.freeze([
  'navy-gold-light',
  'navy-gold-dark',
  'chartreuse-light',
  'chartreuse-dark',
]);

export const VALID_GENUI_SOURCES = new Set(GENUI_SOURCE_LIST);
export const VALID_GENUI_FORMATS = new Set(GENUI_FORMAT_LIST);
export const VALID_GENUI_THEMES = new Set(GENUI_THEME_LIST);

const VALID_EPOCHS = new Set(['modern', 'medieval', 'migration', 'iron_age', 'copper_bronze']);
const VALID_M64_EPOCHS = new Set([
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
  'modern',
]);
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
const VALID_GRANULARITIES = new Set(['parent', 'subgroup']);
const VALID_HAPLO_GRANULARITIES = new Set(['macro', 'subclade', 'ancestral']);
const VALID_ADC = new Set([0, 0.25, 0.5, 1, 2]);
const VALID_ALT_ERAS = new Set(['modern_1900', 'modern_2026']);
const VALID_TRACKS = new Set(['track_a', 'track_b']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ALLOWED_PARAMS_BY_SOURCE = Object.freeze({
  'admixture': new Set(['target', 'file', 'scope', 'granularity', 'preset', 'adc']),
  'mtdna': new Set(['epoch', 'region', 'granularity']),
  'ydna': new Set(['epoch', 'region', 'granularity', 'clade']),
  'prehistoric-atlas': new Set(['slice', 'region']),
  'demographics': new Set(['era', 'focusCompositeId']),
  'm64-shards': new Set(['track', 'epoch', 'scope']),
  'rsid-explorer': new Set(['nonClinical']),
  'pane': new Set(['target']),
  'frame-lite': new Set(['epoch']),
  'phylotree': new Set(['variants', 'sampleId']),
});

function assertNoForbiddenOrNullParams(params, source) {
  if (params === undefined) return {};
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new RangeError('"params" must be a non-null plain object.');
  }
  const allowed = ALLOWED_PARAMS_BY_SOURCE[source];
  for (const key of Object.getOwnPropertyNames(params)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new RangeError(`Forbidden prototype key "${key}" in "params".`);
    }
    if (params[key] === null) {
      throw new RangeError(`Invalid null value for "params.${key}".`);
    }
    if (allowed && !allowed.has(key)) {
      throw new RangeError(
        `Parameter "${key}" is not valid for GenUI source "${source}". Allowed keys: ${Array.from(allowed).join(', ')}.`,
      );
    }
  }
  return params;
}

function checkOptionalNonEmptyString(val, field, fallback = undefined) {
  if (val === undefined) return fallback;
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new RangeError(`"params.${field}" must be a non-empty string.`);
  }
  return val.trim();
}

function checkEnum(val, validSet, field, fallback) {
  const effective = val === undefined ? fallback : val;
  if (typeof effective !== 'string' || !validSet.has(effective)) {
    throw new RangeError(`Invalid "${field}": "${String(effective)}". Expected one of ${Array.from(validSet).join(', ')}.`);
  }
  return effective;
}

function checkAdc(val, fallback = 0) {
  if (val === undefined) return fallback;
  if (typeof val === 'string') {
    if (val.trim() === '') {
      throw new RangeError('Invalid "adc": empty string is not allowed. Expected one of 0, 0.25, 0.5, 1, 2.');
    }
    const n = Number(val);
    if (!Number.isFinite(n) || !VALID_ADC.has(n)) {
      throw new RangeError(`Invalid "adc": "${val}". Expected one of 0, 0.25, 0.5, 1, 2.`);
    }
    return n;
  }
  if (typeof val !== 'number' || !Number.isFinite(val) || !VALID_ADC.has(val)) {
    throw new RangeError(`Invalid "adc": "${String(val)}". Expected one of 0, 0.25, 0.5, 1, 2.`);
  }
  return val;
}

/**
 * Compile a live engine GenUI scene for one of the 10 supported sources and return
 * the validated envelope (`scene`, `citationReport`, `conductStatus`, `svg`, `markdown`, `html`, `shareHash`).
 */
export async function renderGenUiForSource({
  source,
  params: rawParams,
  formats: rawFormats,
  theme: rawTheme,
  includePrivateCoords: rawIncludePrivate,
  resolveTargetFn,
  readFileFn,
}) {
  if (typeof source !== 'string' || !VALID_GENUI_SOURCES.has(source)) {
    throw new RangeError(`Invalid "source": "${String(source)}". Expected one of ${GENUI_SOURCE_LIST.join(', ')}.`);
  }
  const params = assertNoForbiddenOrNullParams(rawParams, source);

  const formats = rawFormats === undefined ? ['json', 'svg', 'markdown'] : rawFormats;
  if (!Array.isArray(formats) || formats.length === 0) {
    throw new RangeError('"formats" must be a non-empty array subset of json, svg, markdown, html.');
  }
  const formatSet = new Set();
  for (let i = 0; i < formats.length; i++) {
    const f = formats[i];
    if (typeof f !== 'string' || !VALID_GENUI_FORMATS.has(f)) {
      throw new RangeError(`Invalid format "${String(f)}". Expected one of ${GENUI_FORMAT_LIST.join(', ')}.`);
    }
    formatSet.add(f);
  }

  const theme = checkEnum(rawTheme, VALID_GENUI_THEMES, 'theme', 'navy-gold-light');
  if (rawIncludePrivate !== undefined && typeof rawIncludePrivate !== 'boolean') {
    throw new RangeError('"includePrivateCoords" must be a boolean.');
  }
  const includePrivateCoords = rawIncludePrivate === true;

  const genui = await loadGenUiModule();
  let scene;

  switch (source) {
    case 'admixture': {
      let targetInput;
      if (params.file !== undefined) {
        if (params.target !== undefined) {
          throw new RangeError('Provide either "params.file" or "params.target" for "admixture", not both.');
        }
        const filePath = checkOptionalNonEmptyString(params.file, 'file');
        if (!readFileFn) {
          throw new RangeError('"params.file" is not supported without a file reader.');
        }
        targetInput = readFileFn(filePath);
      } else {
        targetInput = checkOptionalNonEmptyString(params.target, 'target', 'mod_de_ni');
      }
      const targetSpec = resolveTargetFn(targetInput);
      const targetOrigin = targetSpec.id ? 'public' : 'custom';
      const scope = checkEnum(params.scope, VALID_SCOPES, 'scope', 'europe');
      const granularity = checkEnum(params.granularity, VALID_GRANULARITIES, 'granularity', 'parent');
      const presetId = checkOptionalNonEmptyString(
        params.preset,
        'preset',
        g25.getWorldScope(scope).defaultPresetId,
      );
      if (!g25.G25_MODEL_PRESETS.some(p => p.id === presetId)) {
        throw new RangeError(`Unknown preset "${presetId}".`);
      }
      const adcPenalty = checkAdc(params.adc, 0);
      const built = g25.buildCustomPresetSources(presetId, granularity);
      const fit = g25.fitAdmixture(
        built.sources,
        targetSpec.coords,
        targetSpec.label,
        adcPenalty,
        built.groupOrder,
      );
      const identifiability = g25.computeSourceIdentifiability(
        built.sources,
        targetSpec.coords,
        { adcPenalty, targetLabel: targetSpec.label },
      );
      scene = genui.buildAdmixtureGenUiScene(
        { fit, presetId, identifiability },
        { includePrivateCoords, targetOrigin },
      );
      break;
    }

    case 'mtdna': {
      await ensureMtDnaBaselinesLoaded();
      const epoch = checkEnum(params.epoch, VALID_EPOCHS, 'epoch', 'iron_age');
      const region = checkEnum(params.region, VALID_REGIONS, 'region', 'europe');
      const granularity = checkEnum(params.granularity, VALID_HAPLO_GRANULARITIES, 'granularity', 'macro');
      const diversity = g25.computeMtDnaDiversityMap(epoch, region, { granularity, metric: 'nei' });
      scene = genui.buildMtDnaGenUiScene({ diversity, epoch, region }, { includePrivateCoords });
      break;
    }

    case 'ydna': {
      const epoch = checkEnum(params.epoch, VALID_EPOCHS, 'epoch', 'iron_age');
      const region = checkEnum(params.region, VALID_REGIONS, 'region', 'europe');
      const granularity = checkEnum(params.granularity, VALID_HAPLO_GRANULARITIES, 'granularity', 'macro');
      const points = g25.computeHaplogroupMapPoints(epoch, granularity, region, {});
      const cladeLabel = checkOptionalNonEmptyString(params.clade, 'clade', 'R1b');
      scene = genui.buildYDnaGenUiScene(
        { points, epoch, region, granularity, cladeLabel },
        { includePrivateCoords },
      );
      break;
    }

    case 'prehistoric-atlas': {
      const [shard] = await Promise.all([loadPrehistoricAtlasOnce(), ensureMtDnaBaselinesLoaded()]);
      const slice = checkEnum(params.slice, VALID_PREHISTORIC_SLICES, 'slice', 'S3_early_bronze');
      const region = checkEnum(params.region, VALID_PREHISTORIC_REGIONS, 'region', 'eurasia');
      const horizonTable = g25.computePrehistoricHorizonTable(shard.cohorts, slice, { region });
      const contactGrid = g25.computePrehistoricContactGrid(shard.cohorts, slice, region, {
        cols: 24,
        rows: 16,
      });
      const transitions = g25.computeFullTimelineLineageVectors({
        prehistoricCohorts: shard.cohorts,
        region,
        maxVectorsPerStep: 6,
      });
      scene = genui.buildPrehistoricAtlasGenUiScene(
        { contactGrid, horizonTable, transitions },
        { includePrivateCoords },
      );
      break;
    }

    case 'demographics': {
      const era = checkEnum(params.era, VALID_ALT_ERAS, 'era', 'modern_2026');
      const populations = g25.buildAlternativeModernPopulations(era, g25.MODERN_POPULATIONS);
      const focusCompositeId = checkOptionalNonEmptyString(params.focusCompositeId, 'focusCompositeId');
      scene = genui.buildDemographics2026GenUiScene(
        { era, populations, focusCompositeId },
        { includePrivateCoords },
      );
      break;
    }

    case 'm64-shards': {
      const track = checkEnum(params.track, VALID_TRACKS, 'track', 'track_b');
      const epoch = checkEnum(params.epoch, VALID_M64_EPOCHS, 'epoch', 'medieval');
      const scope = checkEnum(params.scope, VALID_SCOPES, 'scope', 'europe');
      if (scope === 'global') {
        throw new RangeError('M64 shard source requires a regional worldScope (not "global").');
      }
      const m64Manifest = await loadM64ManifestModule();
      const shardEntry = m64Manifest.M64_SHARD_MANIFEST.shards.find(
        s => s.track === track && s.epoch === epoch && s.worldScope === scope,
      );
      if (!shardEntry) {
        throw new RangeError(`No M64 shard found for track="${track}", epoch="${epoch}", scope="${scope}".`);
      }
      const decoded = await loadM64ShardFromDisk(track, epoch, scope);
      scene = genui.buildM64ShardGenUiScene(
        { shardEntry, rows: decoded.pooledRows, track, epoch, worldScope: scope },
        { includePrivateCoords },
      );
      break;
    }

    case 'rsid-explorer': {
      if (params.nonClinical !== undefined && typeof params.nonClinical !== 'boolean') {
        throw new RangeError('"params.nonClinical" must be a boolean.');
      }
      const nonClinical = params.nonClinical !== false;
      if (nonClinical) {
        const nc = await loadNonClinicalRsidModule();
        const nonClinicalCatalog = nc.loadNonClinicalRsidCatalog();
        scene = genui.buildRsidExplorerGenUiScene(
          { nonClinicalCatalog, maxCards: 6 },
          { includePrivateCoords },
        );
      } else {
        const rx = await loadRsidExplorerModule();
        const catalog = rx.loadRsidExplorerCatalog();
        scene = genui.buildRsidExplorerGenUiScene(
          { markers: catalog.markers, maxCards: 6 },
          { includePrivateCoords },
        );
      }
      break;
    }

    case 'pane': {
      const pane = await loadOpenBasisPaneModule();
      const targetInput = checkOptionalNonEmptyString(params.target, 'target', 'mod_de_ni');
      const targetSpec = resolveTargetFn(targetInput);
      const targetOrigin = targetSpec.id ? 'public' : 'custom';
      const built = g25.buildCustomPresetSources('iron_age_eur', 'parent');
      const res = pane.analyzeOpenBasisPane({
        target: targetSpec.coords,
        targetLabel: targetSpec.label,
        sources: built.sources.map(s => ({
          id: s.id,
          label: s.label,
          group: s.group,
          coords: s.coords,
        })),
        minRank: 4,
        maxRank: 16,
      });
      scene = genui.buildV21PaneGenUiScene(res, { includePrivateCoords, targetOrigin });
      break;
    }

    case 'frame-lite': {
      const fm = await loadFrameMigrationModule();
      const epoch = checkEnum(params.epoch, VALID_EPOCHS, 'epoch', 'iron_age');
      const pool =
        epoch === 'modern'
          ? g25.MODERN_POPULATIONS
          : g25.ANCIENT_COHORTS.filter(c => c.epoch === epoch);
      const demes = fm.buildFrameDemesFromCohorts(pool, { groupBy: 'parentGroup', maxDemes: 6 });
      const res = fm.estimateFrameMigration(demes, {
        bootstrapReplicates: 6,
        maxIterations: 25,
        seed: 42,
      });
      scene = genui.buildV21FrameLiteGenUiScene(res, { includePrivateCoords });
      break;
    }

    case 'phylotree': {
      const pt = await loadPhylotreeAuditorModule();
      const customVariants = checkOptionalNonEmptyString(params.variants, 'variants');
      const hasCustomVariants = customVariants !== undefined;
      const variantsText = hasCustomVariants
        ? customVariants
        : '73G 263G 750G 1438G 2706G 4769G 7028T 8860G 11719A 14766T 15326G';
      const sampleId = checkOptionalNonEmptyString(params.sampleId, 'sampleId', 'reference_mt');
      const res = pt.auditPhylotreeVariants(variantsText, {
        sampleId,
        rangePreset: 'full',
      });
      scene = genui.buildV21PhyloTreeGenUiScene(res, {
        includePrivateCoords,
        targetOrigin: hasCustomVariants ? 'custom' : 'public',
      });
      break;
    }
  }

  const citationReport = genui.validateGenUiCitations(scene);
  const conduct = genui.auditGenUiConduct(scene);
  if (!conduct.ok) {
    throw new RangeError(`GenUI scene blocked by conduct audit (${conduct.findings.map(f => f.code).join(', ')}).`);
  }

  const hashResult = genui.encodeGenUiHash(scene, { includePrivateCoords });
  const svg = formatSet.has('svg') ? genui.renderGenUiSceneSvg(scene, { theme, includePrivateCoords }) : undefined;
  const markdown = formatSet.has('markdown') ? genui.renderGenUiSceneMarkdown(scene, { includePrivateCoords }) : undefined;
  const html = formatSet.has('html') ? genui.renderGenUiScenePrintHtml(scene, { theme, includePrivateCoords, embedSceneJson: true }) : undefined;

  return {
    ok: true,
    schemaVersion: scene.schemaVersion,
    source,
    theme,
    privacyMode: scene.privacyMode,
    ...(formatSet.has('json') ? { scene } : {}),
    citationReport,
    conductStatus: conduct.status,
    ...(svg !== undefined ? { svg } : {}),
    ...(markdown !== undefined ? { markdown } : {}),
    ...(html !== undefined ? { html } : {}),
    hashLengthBytes: hashResult.hashLengthBytes,
    shareHash: hashResult.ok && conduct.status === 'pass' ? hashResult.shareHash : null,
    ...(hashResult.promotionHint ? { promotionHint: hashResult.promotionHint } : {}),
  };
}
