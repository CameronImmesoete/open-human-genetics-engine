/**
 * Closed 14-component declarative AST (`GenUiSceneV1`), hard structural bounds (`GENUI_AST_LIMITS`),
 * semantic WCAG 2.2 AA/AAA palettes, and `U081` attribution/snapshot types (`./genui/schema`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

export const GENUI_SCHEMA_VERSION = 'genui.scene.v1' as const;

export const GENUI_AST_LIMITS = Object.freeze({
  maxDepth: 6,
  maxNodes: 64,
  maxTitleChars: 120,
  maxSubtitleChars: 240,
  maxLabelChars: 80,
  maxTextChars: 600,
  maxTotalTextChars: 12_000,
  maxArrayItems: 24,
  maxPlotPoints: 48,
  maxTableColumns: 6,
  maxTableRows: 30,
  maxTableCells: 180,
  maxStoryboardFrames: 10,
  maxStoryboardArrowsPerFrame: 12,
  maxControlsPerBar: 12,
  maxHrefChars: 512,
} as const);

export const GENUI_PRECEDENCE = Object.freeze({
  ENGINE_NATIVE: 100,
  SITE_DOMAIN: 50,
  FALLBACK_STUB: 10,
} as const);

export const GENUI_SURFACE_IDS = Object.freeze([
  'genetics',
  'tools',
  'research',
  'journal',
  'projects',
] as const);
export type GenUiSurfaceId = (typeof GENUI_SURFACE_IDS)[number];

export const GENUI_COLOR_TOKEN_IDS = Object.freeze([
  'navy',
  'gold',
  'chartreuse',
  'teal',
  'indigo',
  'amber',
  'slate',
  'emerald',
  'violet',
] as const);
export type GenUiColorTokenId = (typeof GENUI_COLOR_TOKEN_IDS)[number];

export const GENUI_PROVENANCE_TIERS = Object.freeze([
  'engine_verified',
  'agent_unverified',
] as const);
export type GenUiProvenanceTier = (typeof GENUI_PROVENANCE_TIERS)[number];

export const GENUI_GLYPH_SHAPES = Object.freeze([
  'circle',
  'square',
  'triangle',
  'diamond',
  'cross',
  'ring',
] as const);
export type GenUiGlyphShape = (typeof GENUI_GLYPH_SHAPES)[number];

export const GENUI_NODE_TYPES = Object.freeze([
  'MetricStrip',
  'AdmixtureBar',
  'PcaMiniPlot',
  'AtlasSnapshot',
  'LineageStoryboard',
  'TraitCard',
  'RsidExplorerCard',
  'CalculatorScenarioCard',
  'CitationLedger',
  'CaveatBanner',
  'ComparisonTable',
  'ControlBar',
  'LocalFileDropzone',
  'AudioSignalDeck',
] as const);
export type GenUiNodeType = (typeof GENUI_NODE_TYPES)[number];

export const GENUI_SOURCE_KINDS = Object.freeze([
  'v2_core',
  'v2_prehistoric',
  'v2_rsid_non_clinical',
  'v2_rsid',
  'v2_demographics',
  'v2_4_m64_shards',
  'v2_1_pane',
  'v2_1_frame_lite',
  'v2_1_phylotree',
  'site_tools',
  'site_research',
  'site_journal',
  'site_projects',
] as const);
export type GenUiSourceKind = (typeof GENUI_SOURCE_KINDS)[number];

export const GENUI_SUITE_IDS = Object.freeze([
  'marketing',
  'macroeconomics',
  'sales-management',
  'pricing',
  'microeconomics',
  'finance',
  'operations',
  'strategy',
  'genetics',
  'journal',
  'research',
  'projects',
] as const);
export type GenUiSuiteId = (typeof GENUI_SUITE_IDS)[number];

export const GENUI_THEME_IDS = Object.freeze([
  'navy-gold-light',
  'navy-gold-dark',
  'chartreuse-light',
  'chartreuse-dark',
] as const);
export type GenUiThemeId = (typeof GENUI_THEME_IDS)[number];

export const GENUI_EXPORT_FORMATS = Object.freeze([
  'json',
  'svg',
  'markdown',
  'html',
] as const);
export type GenUiExportFormat = (typeof GENUI_EXPORT_FORMATS)[number];

export const GENUI_ADC_PENALTIES = Object.freeze([0, 0.25, 0.5, 1, 2] as const);
export type GenUiAdcPenalty = (typeof GENUI_ADC_PENALTIES)[number];

export const GENUI_CONTINENTAL_AF_POPS = Object.freeze([
  'EUR',
  'AFR',
  'EAS',
  'SAS',
  'AMR',
] as const);
export type GenUiContinentalAfPop = (typeof GENUI_CONTINENTAL_AF_POPS)[number];

export const GENUI_AUDIO_INSTRUMENTS = Object.freeze([
  'bb-trumpet',
  'f-horn',
  'c-trombone',
  'bb-tuba',
] as const);
export type GenUiAudioInstrumentId = (typeof GENUI_AUDIO_INSTRUMENTS)[number];

export const GENUI_DROPZONE_ACCEPTS = Object.freeze([
  'raw_dna',
  'workout_csv',
  'g25_csv',
] as const);
export type GenUiDropzoneAccept = (typeof GENUI_DROPZONE_ACCEPTS)[number];

export interface GenUiThemePalette {
  readonly id: GenUiThemeId;
  readonly mode: 'light' | 'dark';
  readonly background: string;
  readonly foreground: string;
  readonly muted: string;
  readonly surface: string;
  readonly surfaceRecessed: string;
  readonly border: string;
  readonly accent: string;
  readonly accentText: string;
  readonly dangerBg: string;
  readonly dangerText: string;
  readonly dangerBorder: string;
  readonly swatches: Readonly<Record<GenUiColorTokenId, string>>;
}

const DARK_SWATCHES: Readonly<Record<GenUiColorTokenId, string>> = Object.freeze({
  navy: '#3b82f6',
  gold: '#fdb515',
  chartreuse: '#b8e600',
  teal: '#2dd4bf',
  indigo: '#818cf8',
  amber: '#f59e0b',
  slate: '#94a3b8',
  emerald: '#34d399',
  violet: '#c084fc',
});

const LIGHT_SWATCHES: Readonly<Record<GenUiColorTokenId, string>> = Object.freeze({
  navy: '#002676',
  gold: '#8a5a00',
  chartreuse: '#446b00',
  teal: '#0f766e',
  indigo: '#4338ca',
  amber: '#92400e',
  slate: '#475569',
  emerald: '#047857',
  violet: '#6d28d9',
});

export const GENUI_THEME_PALETTES: Readonly<Record<GenUiThemeId, GenUiThemePalette>> = (() => {
  const rec = Object.create(null) as Record<GenUiThemeId, GenUiThemePalette>;
  rec['navy-gold-light'] = Object.freeze({
    id: 'navy-gold-light',
    mode: 'light',
    background: '#f7f8fc',
    foreground: '#0f172a',
    muted: '#3d4b6a',
    surface: '#ffffff',
    surfaceRecessed: '#eef2f9',
    border: '#64748b',
    accent: '#8a5a00',
    accentText: '#002676',
    dangerBg: '#fef2f2',
    dangerText: '#7f1d1d',
    dangerBorder: '#b91c1c',
    swatches: LIGHT_SWATCHES,
  });
  rec['navy-gold-dark'] = Object.freeze({
    id: 'navy-gold-dark',
    mode: 'dark',
    background: '#010133',
    foreground: '#ededed',
    muted: '#c3c7da',
    surface: '#0b0d47',
    surfaceRecessed: '#04052a',
    border: '#656ba8',
    accent: '#fdb515',
    accentText: '#fdb515',
    dangerBg: '#3b1129',
    dangerText: '#fecdd3',
    dangerBorder: '#f43f5e',
    swatches: DARK_SWATCHES,
  });
  rec['chartreuse-light'] = Object.freeze({
    id: 'chartreuse-light',
    mode: 'light',
    background: '#f6faee',
    foreground: '#101f07',
    muted: '#334721',
    surface: '#ffffff',
    surfaceRecessed: '#ebf3dc',
    border: '#5c7838',
    accent: '#446b00',
    accentText: '#2b4d00',
    dangerBg: '#fef9c3',
    dangerText: '#4d3800',
    dangerBorder: '#715100',
    swatches: LIGHT_SWATCHES,
  });
  rec['chartreuse-dark'] = Object.freeze({
    id: 'chartreuse-dark',
    mode: 'dark',
    background: '#0a1204',
    foreground: '#f1f7e8',
    muted: '#c6d9af',
    surface: '#132009',
    surfaceRecessed: '#070d03',
    border: '#6b8e42',
    accent: '#b8e600',
    accentText: '#c8f514',
    dangerBg: '#302604',
    dangerText: '#fef08a',
    dangerBorder: '#eab308',
    swatches: DARK_SWATCHES,
  });
  return Object.freeze(rec);
})();

/** U081 Dual-Credit & Plumbing Attribution (impersonation blocked by `auditGenUiConduct`). */
export interface GenUiAttributionV1 {
  readonly agentName: string;
  readonly agentRuntime?: string;
  readonly plumbingNoticeVersion: 'v1';
}

/** U081 Anti-Breakage Frozen Snapshot enabling 1-click Frozen vs Live Re-Compute toggle. */
export interface GenUiFrozenSnapshotV1 {
  readonly capturedAtIso: string;
  readonly engineVersion: string;
  readonly sha256: string;
  readonly aadrRelease?: string;
  readonly blockOutputs: Readonly<Record<string, unknown>>;
}

export interface GenUiBaseNode {
  readonly id: string;
  readonly type: GenUiNodeType;
  readonly title?: string;
  readonly span?: 1 | 2;
  readonly sourceKind?: GenUiSourceKind;
}

export type ControlBarSliderItem = {
  readonly kind: 'slider';
  readonly varId: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly unit?: string;
};

export type ControlBarToggleItem = {
  readonly kind: 'toggle';
  readonly varId: string;
  readonly label: string;
  readonly defaultValue: boolean;
};

export type ControlBarSelectItem = {
  readonly kind: 'select' | 'segmented';
  readonly varId: string;
  readonly label: string;
  readonly defaultValue: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
};

export type ControlBarPresetPillsItem = {
  readonly kind: 'presetPills';
  readonly varId: string;
  readonly label: string;
  readonly presets: readonly {
    readonly id: string;
    readonly label: string;
    readonly values: Readonly<Record<string, number | string | boolean>>;
  }[];
};

export type ControlBarItem =
  | ControlBarSliderItem
  | ControlBarToggleItem
  | ControlBarSelectItem
  | ControlBarPresetPillsItem;

export interface ControlBarNode extends GenUiBaseNode {
  readonly type: 'ControlBar';
  readonly controls: readonly ControlBarItem[];
}

export interface LocalFileDropzoneNode extends GenUiBaseNode {
  readonly type: 'LocalFileDropzone';
  readonly accept: GenUiDropzoneAccept;
  readonly maxFileBytes: number;
  readonly requireConsentGate: boolean;
  readonly ramOnlyTainted: true;
  readonly demoProfileId?: string;
}

export interface AudioSignalDeckNode extends GenUiBaseNode {
  readonly type: 'AudioSignalDeck';
  readonly instrumentId: GenUiAudioInstrumentId;
  readonly fundamentalHz: number;
  readonly maxPartial: number;
  readonly temperament: 'just' | '12tet';
  readonly maxGain: 0.35;
  readonly requireUserGesture: true;
}

export interface MetricStripNode extends GenUiBaseNode {
  readonly type: 'MetricStrip';
  readonly items: readonly {
    readonly label: string;
    readonly value: string;
    readonly unit?: string;
    readonly delta?: string;
    readonly tone?: GenUiColorTokenId;
  }[];
}

export type GenUiDistanceBand = '< 0.025' | '0.025 to 0.050' | '> 0.050';

export interface AdmixtureBarNode extends GenUiBaseNode {
  readonly type: 'AdmixtureBar';
  readonly targetLabel: string;
  readonly presetId: string;
  readonly adcPenalty: GenUiAdcPenalty;
  readonly fitDistance: number;
  readonly fitDistanceBand?: GenUiDistanceBand;
  readonly riskTier?: 'low' | 'moderate' | 'high';
  readonly segments: readonly {
    readonly group: string;
    readonly sharePct: number;
    readonly tone: GenUiColorTokenId;
  }[];
}

export interface PcaMiniPlotNode extends GenUiBaseNode {
  readonly type: 'PcaMiniPlot';
  readonly xAxisLabel: string;
  readonly yAxisLabel: string;
  readonly xVariancePct: number;
  readonly yVariancePct: number;
  readonly planeStress?: number;
  readonly points: readonly {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly group: string;
    readonly tone: GenUiColorTokenId;
    readonly glyph: GenUiGlyphShape;
    readonly isTarget?: boolean;
  }[];
}

export interface AtlasSnapshotNode extends GenUiBaseNode {
  readonly type: 'AtlasSnapshot';
  readonly region: string;
  readonly epochOrSlice: string;
  readonly bounds: {
    readonly minLon: number;
    readonly maxLon: number;
    readonly minLat: number;
    readonly maxLat: number;
  };
  readonly markers: readonly {
    readonly label: string;
    readonly lon: number;
    readonly lat: number;
    readonly metricValue: number;
    readonly metricLabel: string;
    readonly tone: GenUiColorTokenId;
    readonly glyph: GenUiGlyphShape;
    readonly figureId?: string;
    readonly claimedClade?: string;
  }[];
  readonly voidCounts?: {
    readonly supported: number;
    readonly unsampled: number;
    readonly cremationDip: number;
  };
}

export interface LineageStoryboardArrow {
  readonly sourceLabel: string;
  readonly targetLabel: string;
  readonly p0: readonly [number, number];
  readonly p1: readonly [number, number];
  readonly p2: readonly [number, number];
  readonly p3: readonly [number, number];
  readonly weightPct: number;
  readonly kind: 'pulse_migration' | 'continuity';
  readonly sexBias: 'male_biased' | 'balanced' | 'female_biased' | 'insufficient_uniparental';
  readonly fisherP?: number;
  readonly tone: GenUiColorTokenId;
}

export interface LineageStoryboardFrame {
  readonly fromSlice: string;
  readonly toSlice: string;
  readonly yearRangeLabel: string;
  readonly caption: string;
  readonly arrows: readonly LineageStoryboardArrow[];
}

export interface LineageStoryboardNode extends GenUiBaseNode {
  readonly type: 'LineageStoryboard';
  readonly region: string;
  readonly frames: readonly LineageStoryboardFrame[];
}

export interface TraitCardNode extends GenUiBaseNode {
  readonly type: 'TraitCard';
  readonly traitId: string;
  readonly displayName: string;
  readonly epoch: string;
  readonly bars: readonly {
    readonly group: string;
    readonly derivedAllelePct: number;
    readonly sampleCount: number;
    readonly tone: GenUiColorTokenId;
  }[];
}

export interface RsidExplorerCardNode extends GenUiBaseNode {
  readonly type: 'RsidExplorerCard';
  readonly rsid: string;
  readonly gene: string;
  readonly domain: string;
  readonly evidenceTier: 'Tier A' | 'Tier B' | 'Tier C';
  readonly sensitiveLocked: boolean;
  readonly summary: string;
  readonly continentalAf: readonly {
    readonly pop: GenUiContinentalAfPop;
    readonly freqPct: number;
  }[];
  readonly pharmwatchCoveragePct?: number;
}

export interface CalculatorScenarioCardNode extends GenUiBaseNode {
  readonly type: 'CalculatorScenarioCard';
  readonly suiteId: GenUiSuiteId;
  readonly calculatorId: string;
  readonly calculatorName: string;
  readonly formulaText: string;
  readonly inputs: readonly { readonly label: string; readonly value: string }[];
  readonly outputs: readonly {
    readonly label: string;
    readonly value: string;
    readonly tone?: GenUiColorTokenId;
  }[];
}

export interface CitationLedgerNode extends GenUiBaseNode {
  readonly type: 'CitationLedger';
  readonly entries: readonly {
    readonly citationId: string;
    readonly shortLabel: string;
    readonly doi?: string;
    readonly year?: number;
  }[];
}

export interface CaveatBannerNode extends GenUiBaseNode {
  readonly type: 'CaveatBanner';
  readonly severity: 'info' | 'caution' | 'critical';
  readonly caveatId?: string;
  readonly text: string;
}

export interface ComparisonTableNode extends GenUiBaseNode {
  readonly type: 'ComparisonTable';
  readonly columns: readonly {
    readonly label: string;
    readonly align: 'left' | 'right';
  }[];
  readonly rows: readonly (readonly string[])[];
}

export type GenUiNodeV1 =
  | MetricStripNode
  | AdmixtureBarNode
  | PcaMiniPlotNode
  | AtlasSnapshotNode
  | LineageStoryboardNode
  | TraitCardNode
  | RsidExplorerCardNode
  | CalculatorScenarioCardNode
  | CitationLedgerNode
  | CaveatBannerNode
  | ComparisonTableNode
  | ControlBarNode
  | LocalFileDropzoneNode
  | AudioSignalDeckNode;

export interface GenUiSceneV1 {
  readonly schemaVersion: typeof GENUI_SCHEMA_VERSION;
  readonly sceneId: string;
  readonly surface: GenUiSurfaceId;
  readonly title: string;
  readonly subtitle?: string;
  readonly engineVersion: string;
  readonly layout: 'stack' | 'grid-2';
  readonly privacyMode: 'private_redacted' | 'public_reference';
  readonly createdIso: string;
  readonly attribution: GenUiAttributionV1;
  readonly frozenSnapshot?: GenUiFrozenSnapshotV1;
  readonly nodes: readonly GenUiNodeV1[];
}

/** Normalize IEEE-754 signed negative zero (`-0`) to canonical positive `0`. */
export function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

/** Recursively freeze an object or array graph in place. */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      deepFreeze(value[i]);
    }
    return Object.freeze(value);
  }
  const keys = Object.keys(value as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    deepFreeze((value as Record<string, unknown>)[keys[i]]);
  }
  return Object.freeze(value);
}

/** Pure-ES2022 RFC 3629 UTF-8 encoder replacing lone UTF-16 surrogates with U+FFFD (zero DOM/Node globals). */
export function encodeUtf8Safe(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      if (i + 1 < str.length) {
        const lo = str.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
          i += 1;
        } else {
          cp = 0xfffd;
        }
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >>> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >>> 12), 0x80 | ((cp >>> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >>> 18),
        0x80 | ((cp >>> 12) & 0x3f),
        0x80 | ((cp >>> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}
