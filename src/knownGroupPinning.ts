import type { GranularityMode, MapEpoch } from './types.js';
import { G25_CITATIONS } from './citations.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

/**
 * Default canonical source basis across all G25 admixture calculators and Map Explore modes (m12-7).
 */
export const DEFAULT_SOURCE_BASIS: MapEpoch = 'migration';

/**
 * Default ModelPresetId for the G25 Admixture Calculator (Migration Period Europe, m12-7).
 */
export const DEFAULT_ADMIXTURE_PRESET_ID = 'migration_period_europe' as const;

export interface KnownGroupPin {
  readonly group: string;
  readonly minShare: number;
  readonly rationale: string;
  /**
   * Short label of a paper documenting this source group or its continuity. The floor in
   * `minShare` is an engine calibration, never a figure taken from the paper.
   */
  readonly citation?: string;
  /** DOI of `citation`, always resolved from `G25_CITATIONS`. Absent when no registry paper applies. */
  readonly doi?: string;
}

export interface KnownPinConstituent {
  readonly sourceId: string;
  readonly weight: number;
  readonly macroGroup?: string;
  readonly subgroup?: string;
}

export interface KnownPinTargetDescriptor {
  readonly id?: string;
  readonly display?: string;
  readonly country?: string;
  readonly macroGroup?: string;
  readonly subgroup?: string;
  readonly parentGroup?: string;
  readonly targetEpoch?: MapEpoch;
  readonly isDemographicComposite?: boolean;
  readonly constituents?: readonly KnownPinConstituent[];
}

type EpochPinSpec = Readonly<
  Partial<
    Record<
      MapEpoch,
      {
        readonly parent?: readonly KnownGroupPin[];
        readonly subgroup?: readonly KnownGroupPin[];
        readonly fallbackParent?: readonly KnownGroupPin[];
        readonly fallbackSubgroup?: readonly KnownGroupPin[];
      }
    >
  >
>;

interface RegionalOverrideMatcher {
  readonly id: string;
  readonly match: (ctx: NormalizedTargetCtx) => boolean;
}

export interface KnownGroupPinCatalog {
  readonly regionalPins: Readonly<Record<string, EpochPinSpec>>;
  readonly modernSubgroupPins: Readonly<Record<string, EpochPinSpec>>;
  readonly ancientGroupPins: Readonly<Record<string, EpochPinSpec>>;
}

interface NormalizedTargetCtx {
  readonly id: string;
  readonly display: string;
  readonly idDisplay: string;
  readonly country: string;
  readonly macroGroup: string;
  readonly subgroup: string;
  readonly parentGroup: string;
  readonly targetEpoch: MapEpoch;
  readonly isDemographicComposite: boolean;
}

function normalizeCtx(target: KnownPinTargetDescriptor): NormalizedTargetCtx {
  const id = (target.id ?? '').toLowerCase();
  const display = (target.display ?? '').toLowerCase();
  return {
    id,
    display,
    idDisplay: `${id} ${display}`,
    country: (target.country ?? '').toLowerCase(),
    macroGroup: (target.macroGroup ?? '').trim(),
    subgroup: (target.subgroup ?? '').trim(),
    parentGroup: (target.parentGroup ?? '').trim(),
    targetEpoch: target.targetEpoch ?? 'modern',
    isDemographicComposite: Boolean(target.isDemographicComposite) || /^m(?:1900|2026)_/.test(id),
  };
}

const EXCLUDE_ADMIXED_OR_COMPOSITE_RE =
  /(?:[-+_]mixed\b|\bmixed\b|\bafrikaner\b|\bcape_?coloured\b|\bafro[-_ ]|\bacadian\b)/i;

const EXCLUDE_DIASPORA_RE =
  /\b(?:ashkenazi|sephardic|mizrahi|jew(?:ish|s)?|roma(?:ni)?|sinti|kalderash|tatar|kalmyk|nogai|chuvash|mordvin|mari|udmurt|komi|saami|sami|afrikaner|cape_?coloured)\b/i;

const DEDICATED_DIASPORA_SUBGROUPS = new Set<string>([
  'Jewish Diaspora',
  'Levantine & Jewish Diaspora', // m60-allow: legacy fallback alias
  'Romani (European Diaspora)',
  'Baltic-Finnic & Saami',
  'Volga-Uralic',
  'Hungarian & Volga-Uralic',
  'Central Asian Turkic',
  'Mongolic & Tungusic',
]);

function isNonDiaspora(ctx: NormalizedTargetCtx): boolean {
  return !EXCLUDE_DIASPORA_RE.test(ctx.idDisplay);
}

function isGermanic(ctx: NormalizedTargetCtx): boolean {
  return (
    ctx.macroGroup === 'Germanic' ||
    ctx.subgroup === 'North Germanic (Scandinavian)' ||
    ctx.subgroup === 'Northwest Germanic (North Sea)' ||
    ctx.subgroup === 'Continental West Germanic (Central & Alpine)' ||
    ctx.subgroup === 'East-Contact Germanic (Elbe-Oder)' ||
    (!ctx.macroGroup && !ctx.subgroup)
  );
}

function isCeltic(ctx: NormalizedTargetCtx): boolean {
  return (
    ctx.macroGroup === 'Celtic & Insular' ||
    ctx.macroGroup === 'Insular Celtic' ||
    ctx.subgroup === 'Gaelic (Irish & Scottish)' ||
    ctx.subgroup === 'Brittonic (Welsh, Cornish & Breton)' ||
    (!ctx.macroGroup && !ctx.subgroup)
  );
}

function isGalloRomance(ctx: NormalizedTargetCtx): boolean {
  return (
    ctx.subgroup === 'Gallo-Romance (French & Walloon)' ||
    (!ctx.macroGroup && !ctx.subgroup)
  );
}

function isItaloRomance(ctx: NormalizedTargetCtx): boolean {
  return (
    ctx.subgroup === 'Italo-Romance & Sardinian' ||
    (!ctx.macroGroup && !ctx.subgroup)
  );
}

function isIberian(ctx: NormalizedTargetCtx): boolean {
  return (
    ctx.macroGroup === 'Vasconic' ||
    ctx.subgroup === 'Vasconic (Basque)' ||
    ctx.subgroup === 'Ibero-Romance' ||
    ctx.subgroup === 'Ibero-Romance & Basque' ||
    (!ctx.macroGroup && !ctx.subgroup)
  );
}

/** Tight fail-closed output ceiling guarding known-group pinning raw-DEFLATE decoding against bombs. */
export const KNOWN_GROUP_PINNING_MAX_INFLATED_BYTES = 126976 as const;

const KNOWN_GROUP_PINNING_Z64 = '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';

type PackedPinTuple = readonly [group: string, minShare: number, rationaleIdx: number, citationIdx?: number];
type PinCitation = Pick<KnownGroupPin, 'citation' | 'doi'>;
interface PackedEpochBlock {
  readonly p?: readonly PackedPinTuple[];
  readonly s?: readonly PackedPinTuple[];
  readonly fp?: readonly PackedPinTuple[];
  readonly fs?: readonly PackedPinTuple[];
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function assertSafeDictKey(key: string): void {
  if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
    throw new RangeError(`Forbidden dictionary key ${key}`);
  }
}

function pinCitation(id: unknown): PinCitation {
  if (typeof id !== 'string' || !Object.hasOwn(G25_CITATIONS, id)) {
    throw new RangeError(`Unknown known-group pin citation ${String(id)}`);
  }
  const c = G25_CITATIONS[id];
  return { citation: `${c.authors.split(',')[0]} et al. ${c.year}, ${c.journal}`, doi: c.doi };
}

function unpackPins(
  arr: unknown,
  rTable: readonly string[],
  cTable: readonly PinCitation[],
): readonly KnownGroupPin[] | undefined {
  if (arr === undefined) return undefined;
  if (!Array.isArray(arr)) {
    throw new RangeError('Malformed known-group pin array');
  }
  const out: KnownGroupPin[] = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const rawTuple: unknown = arr[i];
    if (!Array.isArray(rawTuple) || rawTuple.length < 3) {
      throw new RangeError(`Malformed known-group pin tuple at index ${i}`);
    }
    const t = rawTuple as unknown as PackedPinTuple;
    if (t[3] !== undefined && !cTable[t[3]]) {
      throw new RangeError(`Malformed known-group pin citation index at ${i}`);
    }
    out[i] = {
      group: t[0],
      minShare: t[1],
      rationale: rTable[t[2]] ?? '',
      ...(t[3] !== undefined ? cTable[t[3]] : {}),
    };
  }
  return out;
}

function unpackSpecMap(
  raw: Record<string, unknown>,
  rTable: readonly string[],
  cTable: readonly PinCitation[],
): Readonly<Record<string, EpochPinSpec>> {
  const out = Object.create(null) as Record<string, EpochPinSpec>;
  for (const [key, rawEpMap] of Object.entries(raw)) {
    assertSafeDictKey(key);
    if (!isPlainRecord(rawEpMap)) {
      throw new RangeError(`Malformed epoch pin map for ${key}`);
    }
    const spec = Object.create(null) as Partial<Record<MapEpoch, {
      readonly parent?: readonly KnownGroupPin[];
      readonly subgroup?: readonly KnownGroupPin[];
      readonly fallbackParent?: readonly KnownGroupPin[];
      readonly fallbackSubgroup?: readonly KnownGroupPin[];
    }>>;
    for (const [ep, rawBlk] of Object.entries(rawEpMap)) {
      assertSafeDictKey(ep);
      if (!isPlainRecord(rawBlk)) {
        throw new RangeError(`Malformed pin block for ${key}.${ep}`);
      }
      const blk = rawBlk as PackedEpochBlock;
      spec[ep as MapEpoch] = {
        ...(blk.p !== undefined ? { parent: unpackPins(blk.p, rTable, cTable) } : {}),
        ...(blk.s !== undefined ? { subgroup: unpackPins(blk.s, rTable, cTable) } : {}),
        ...(blk.fp !== undefined ? { fallbackParent: unpackPins(blk.fp, rTable, cTable) } : {}),
        ...(blk.fs !== undefined ? { fallbackSubgroup: unpackPins(blk.fs, rTable, cTable) } : {}),
      };
    }
    out[key] = spec;
  }
  return out;
}

/**
 * Decode a raw-DEFLATE Base64 known-group pinning payload under a strict fail-closed `maxOutputBytes` cap.
 */
export function decodeKnownGroupPinningPayload(
  payloadZ64: string,
  maxOutputBytes: number = KNOWN_GROUP_PINNING_MAX_INFLATED_BYTES,
): KnownGroupPinCatalog {
  if (
    !Number.isInteger(maxOutputBytes) ||
    maxOutputBytes < 0 ||
    maxOutputBytes > KNOWN_GROUP_PINNING_MAX_INFLATED_BYTES
  ) {
    throw new RangeError(
      `Invalid known-group pinning maxOutputBytes ${String(maxOutputBytes)} (limit ${KNOWN_GROUP_PINNING_MAX_INFLATED_BYTES})`,
    );
  }
  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));
  if (!isPlainRecord(parsed)) {
    throw new RangeError('Invalid known-group pinning JSON payload');
  }
  if (
    !Array.isArray(parsed.r) ||
    !isPlainRecord(parsed.reg) ||
    !isPlainRecord(parsed.mod) ||
    !isPlainRecord(parsed.anc)
  ) {
    throw new RangeError('Malformed known-group pinning payload fields');
  }
  const rTable = parsed.r as readonly string[];
  const cTable = Array.isArray(parsed.c) ? parsed.c.map(pinCitation) : [];
  return {
    regionalPins: unpackSpecMap(parsed.reg, rTable, cTable),
    modernSubgroupPins: unpackSpecMap(parsed.mod, rTable, cTable),
    ancientGroupPins: unpackSpecMap(parsed.anc, rTable, cTable),
  };
}

let cachedPinCatalog: KnownGroupPinCatalog | null = null;

function freezeTree<T extends object>(node: T): T {
  for (const child of Object.values(node)) if (child !== null && typeof child === 'object') freezeTree(child);
  return Object.freeze(node);
}

/** Decode, freeze, and memoize all Layer 1-3 known-group pinning tables lazily on first access. */
export function getKnownGroupPinCatalog(): KnownGroupPinCatalog {
  if (!cachedPinCatalog) {
    cachedPinCatalog = freezeTree(decodeKnownGroupPinningPayload(KNOWN_GROUP_PINNING_Z64));
  }
  return cachedPinCatalog;
}

const REGIONAL_OVERRIDE_MATCHERS: readonly RegionalOverrideMatcher[] = [
  {
    id: 'icelandic',
    match: ctx => isNonDiaspora(ctx) && isGermanic(ctx) && /\b(?:iceland\w*|faroese)\b/.test(ctx.idDisplay),
  },
  {
    id: 'scandinavian_danish',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      !/new zealand/.test(ctx.idDisplay) &&
      /\b(?:danish|denmark|jutland|zealand|funen|bornholm|mod_dk_)/.test(ctx.idDisplay),
  },
  {
    id: 'scandinavian_norwegian',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:norw\w*|trondelag|rogaland|troms|mod_no_)/.test(ctx.idDisplay),
  },
  {
    id: 'scandinavian_swedish',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:swed\w*|gotland|skane|dalarna|jamtland|vasterbotten|mod_se_)/.test(ctx.idDisplay),
  },
  {
    id: 'irish_gaelic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isCeltic(ctx) &&
      /\b(?:irish|ireland|ulster|munster|connacht|leinster|mod_ie_)/.test(ctx.idDisplay) &&
      !/northern ireland|mod_ie_ni/.test(ctx.idDisplay),
  },
  {
    id: 'welsh_cornish_breton',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isCeltic(ctx) &&
      /\b(?:welsh|wales|cornish|cornwall|breton|brittany|mod_fr_bret|mod_wal)/.test(ctx.idDisplay),
  },
  {
    id: 'scottish_orkney',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isCeltic(ctx) &&
      /\b(?:scottish|scotland|orcadian|orkney|shetland|hebrides|western isles|grampian|northern ireland|mod_sc_|mod_ie_ni)/.test(ctx.idDisplay),
  },
  {
    id: 'english',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      !/new england|cornwall|cornish/.test(ctx.idDisplay) &&
      /\b(?:english|england|east anglia|yorkshire|kent|sussex|devon|dorset|somerset|mod_en_)/.test(ctx.idDisplay),
  },
  {
    id: 'north_sea_germanic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:fris\w*|friesland|lower saxony|niedersachsen|schleswig|holstein|hamburg|bremen|groningen|drenthe|overijssel|mod_de_ni|mod_de_sh|mod_de_hh|mod_nl_fr|mod_nl_gr)/.test(ctx.idDisplay),
  },
  {
    id: 'weser_rhine_germanic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:dutch|netherlands|holland|flemish|flanders|belgi(?:an|um)\w*|rhineland|rheinland|westphal\w*|nordrhein|north rhine|nrw|hesse|hessen|palatinate|pfalz|saarland|luxembourg\w*|mod_nl_|mod_nl\b|mod_be_|mod_be\b|mod_de_nrw|mod_de_nw|mod_de_he|mod_de_rp|mod_de_sl)/.test(ctx.idDisplay),
  },
  {
    id: 'prussian_baltic_german',
    match: ctx => isNonDiaspora(ctx) && isGermanic(ctx) && /\bprussia/.test(ctx.idDisplay),
  },
  {
    id: 'east_german_elbe_slavic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:saxony|sachsen|brandenburg|berlin|mecklenburg|pomerania|pommern|silesia|schlesien|lausitz|lusatia|sorb\w*|mod_de_sn|mod_de_st|mod_de_bb|mod_de_be|mod_de_mv)/.test(ctx.idDisplay) &&
      !/lower saxony|niedersachsen/.test(ctx.idDisplay),
  },
  {
    id: 'swiss_german',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:swiss.*german|liechtenstein\w*|mod_ch_de)\b/.test(ctx.idDisplay),
  },
  {
    id: 'elbe_alpine_germanic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGermanic(ctx) &&
      /\b(?:bavaria\w*|bayern|swabia\w*|schwaben|baden|wurttemberg|thuring\w*|austria\w*|tyrol|tirol|carinthia|salzburg|styria|vorarlberg|burgenland|vienna|alsat\w*|alsace|mod_german\b|mod_de_by|mod_de_bw|mod_de_th|mod_at_|mod_at\b)/.test(ctx.idDisplay) &&
      (!/italian|french|ticino/.test(ctx.idDisplay) || /\b(?:alsac\w*|alsat\w*)\b/.test(ctx.idDisplay)),
  },
  {
    id: 'southern_france_occitania',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGalloRomance(ctx) &&
      /\b(?:provenc\w*|occitani\w*|aquitain\w*|nouvelle|auvergne|languedoc|gascon\w*|gascogn\w*|corsic\w*|bearn|bigorre|chalosse|southfrench|french south|pyrenees|toulouse|bordeaux|limousin|perigord|charente|poitou|mod_fr_occ|mod_fr_naq|mod_fr_paca|mod_fr_ara|mod_fr_cor)/.test(ctx.idDisplay),
  },
  {
    id: 'northern_france_wallonia',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isGalloRomance(ctx) &&
      /\b(?:french|france|ile-de-france|norman\w*|picard\w*|pas-de-calais|champagne|lorraine|burgund\w*|bourgogne|paris|walloon|romandie|belgian.*luxembourg|mod_fr_|mod_fr\b|mod_ch_fr)/.test(ctx.idDisplay) &&
      !/canadian|quebec|acadian|breton|brittany|alsace|alsat/.test(ctx.idDisplay),
  },
  {
    id: 'sardinia_nuragic',
    match: ctx => isNonDiaspora(ctx) && isItaloRomance(ctx) && /\b(?:sardin\w*|mod_it_sar)/.test(ctx.idDisplay),
  },
  {
    id: 'northern_italy_alpine',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isItaloRomance(ctx) &&
      /\b(?:lombard\w*|piedmont\w*|piemonte|liguria\w*|venet\w*|trentino|friuli|emilia|aosta|bergamo|milan|south tyrol|swiss.*italian|ticino|mod_it_pie|mod_it_ven|mod_it_lom|mod_it_fvg|mod_it_emr|mod_ch_it)/.test(ctx.idDisplay),
  },
  {
    id: 'central_southern_italy_lazio',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isItaloRomance(ctx) &&
      /\b(?:italian|italy|lazio|rome|tuscan\w*|toscana|umbria|marche|abruzzo|campania|apulia|puglia|calabria|basilicata|sicil\w*|maltese|malta|mod_it_tus|mod_it_laz|mod_it_apu|mod_it_sic|mod_it_cam|mod_it_cal|mod_mt_|mod_mt\b)/.test(ctx.idDisplay),
  },
  {
    id: 'southern_cone_pampas_patagonia',
    match: ctx =>
      isNonDiaspora(ctx) &&
      ctx.subgroup === 'Amazonian & Southern Cone' &&
      /\b(?:mapuche|wichi|chane|patagon\w*|pampas|selknam|yamana|argentin\w*|chile\w*|paraguay\w*|uruguay\w*)\b/.test(ctx.idDisplay),
  },
  {
    id: 'gansu_qinghai_mongolic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      (ctx.macroGroup === 'Steppe Mongolic & Turkic' || ctx.macroGroup === 'Tibetic & Highland') &&
      /\b(?:bonan|baoan|dongxiang|yugur|tu)\b/.test(ctx.idDisplay),
  },
  {
    id: 'iberian_vasconic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      (ctx.subgroup === 'Vasconic (Basque)' ||
        (isIberian(ctx) &&
          /\b(?:basque|vascon\w*|pais[_ ]?vasco|araba|alava|baztan|biscay|bizkaia|gipuzkoa|guipuzcoa|mod_basque)\b/.test(
            ctx.idDisplay,
          ))),
  },
  {
    id: 'iberian_northern_spanish',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isIberian(ctx) &&
      /\b(?:navarr\w*|cantabr\w*|astur\w*|la[_ ]?rioja|rioja\w*|castill\w*|castile|leon|galic\w*|aragon\w*|soria|burgos|mod_es_ast|mod_es_gal|mod_es_cyl)\b/.test(
        ctx.idDisplay,
      ),
  },
  {
    id: 'iberian_med_ne',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isIberian(ctx) &&
      /\b(?:catal\w*|valenc\w*|balear\w*|mallorc\w*|menorc\w*|ibiz\w*|eiviss\w*|giron\w*|barcelon\w*|tarragon\w*|lleid\w*|penedes|castello|alacant|alicant\w*|pirineu|ebre|andorr\w*|mod_es_cat|mod_es_val)\b/.test(
        ctx.idDisplay,
      ),
  },
  {
    id: 'iberian_north_atlantic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isIberian(ctx) &&
      /\b(?:minho|porto|douro|tras[_ -]?os[_ -]?montes|beira\w*|coimbra|aveiro|braga|viseu|guarda|mod_pt_min)\b/.test(
        ctx.idDisplay,
      ),
  },
  {
    id: 'iberian_south_atlantic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      isIberian(ctx) &&
      /(?:\b(?:andalus\w*|andaluc\w*|murci\w*|extremadur\w*|portug\w*|algarv\w*|alentej\w*|azore\w*|madeir\w*|canar\w*|gibraltar\w*|mod_es_and|mod_portuguese)\b|\bmod_pt_)/.test(
        ctx.idDisplay,
      ),
  },
  {
    id: 'southern_balkan_slavic',
    match: ctx =>
      isNonDiaspora(ctx) &&
      (ctx.subgroup === 'South Slavic' || (!ctx.macroGroup && !ctx.subgroup)) &&
      /\b(?:macedoni\w*|pomak\w*|torbesh\w*|torbesi\w*|mod_macedonian)\b/.test(ctx.idDisplay) &&
      !/greek|albanian/.test(ctx.idDisplay),
  },
  {
    id: 'czech_moravian',
    match: ctx =>
      isNonDiaspora(ctx) &&
      (ctx.subgroup === 'West Slavic' || (!ctx.macroGroup && !ctx.subgroup)) &&
      /\b(?:czech\w*|bohemia\w*|moravia\w*|mod_cz_|mod_cz\b)/.test(ctx.idDisplay),
  },
];

/**
 * South American ancient parent groups and subgroups excluded from modeling targets
 * located north or west of the Darien Gap and Isthmus of Panama so North American and
 * Mesoamerican populations model with local lineages rather than borrowing across 6,000 km.
 */
export const TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS: ReadonlySet<string> = new Set<string>([
  'Andean Ancient',
  'South American Lowland & Cone',
  'Pre-Inca & Moche/Tiwanaku Andes',
  'Late Intermediate & Inca Horizon',
  'Northern Andes (Colombia / Muisca)',
  'Brazil Coastal & Amazonian',
  'Pampas & Patagonian Cone',
]);

/**
 * Modern South American macro-groups and subgroups that must never have South American
 * ancient source groups excluded even if a sample lies near the Caribbean rim.
 */
export const TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS: ReadonlySet<string> = new Set<string>([
  'Andean & South American',
  'Andean',
  'Amazonian & Southern Cone',
]);

/**
 * Return true when `(lon, lat)` lies in the Americas north or west of the Darien Gap and
 * Isthmus of Panama (North America, Greenland, Mesoamerica, Central America, and Caribbean),
 * strictly excluding South American mainland sites (Colombia, Venezuela, Andes, Amazon, Cone)
 * and Old World Atlantic islands (Iceland, Canaries, Europe).
 */
export function isTransIsthmusNorthOfPanama(lon: number, lat: number): boolean {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lon >= -180.0 && lon <= -52.0 && (lat >= 12.0 || (lat >= 8.5 && lon <= -77.5))) {
    return true;
  }
  if (lon > -52.0 && lon <= -25.0 && lat >= 59.0) {
    return true;
  }
  return false;
}

function extractActivePins(
  epochSpec:
    | {
        readonly parent?: readonly KnownGroupPin[];
        readonly subgroup?: readonly KnownGroupPin[];
        readonly fallbackParent?: readonly KnownGroupPin[];
        readonly fallbackSubgroup?: readonly KnownGroupPin[];
      }
    | undefined,
  granularity: GranularityMode,
  availSet: ReadonlySet<string>,
): { readonly lowerBounds: Readonly<Record<string, number>>; readonly appliedPins: readonly KnownGroupPin[] } | null {
  if (!epochSpec) return null;
  const primary =
    granularity === 'subgroup'
      ? (epochSpec.subgroup ?? epochSpec.parent ?? [])
      : (epochSpec.parent ?? []);
  let active = primary.filter(pin => availSet.has(pin.group) && pin.minShare > 0);
  if (active.length === 0) {
    const fallbacks =
      granularity === 'subgroup'
        ? (epochSpec.fallbackSubgroup ?? epochSpec.fallbackParent ?? [])
        : (epochSpec.fallbackParent ?? []);
    active = fallbacks.filter(pin => availSet.has(pin.group) && pin.minShare > 0);
  }
  if (active.length === 0) return null;

  let sum = 0;
  for (let i = 0; i < active.length; i++) sum += active[i].minShare;
  const scale = sum > 0.9 ? 0.9 / sum : 1;
  const lowerBounds: Record<string, number> = {};
  const appliedPins: KnownGroupPin[] = [];
  for (let i = 0; i < active.length; i++) {
    const floorVal = Number((active[i].minShare * scale).toFixed(4));
    if (floorVal <= 0) continue;
    lowerBounds[active[i].group] = floorVal;
    appliedPins.push({ ...active[i], minShare: floorVal });
  }
  return appliedPins.length > 0 ? { lowerBounds, appliedPins } : null;
}

const CONTINENTAL_GERMAN_RULES: ReadonlySet<string> = new Set([
  'prussian_baltic_german',
  'east_german_elbe_slavic',
  'swiss_german',
  'elbe_alpine_germanic',
]);

/**
 * Source groups a modern target must not be modeled with. The Gothic (Wielbark and Chernyakhiv)
 * `East Germanic` centroid sits close to Elbe Germanic in 25D space, so without this it absorbs
 * West Germanic ancestry. Applies to subgroup sources of the Iron Age and Migration Period for every
 * modern German, Austrian, Alsatian, and Swiss German target.
 */
export function getExcludedSourceGroups(
  target: KnownPinTargetDescriptor,
  sourceBasis: MapEpoch,
  granularity: GranularityMode,
): readonly string[] {
  if (granularity !== 'subgroup' || (sourceBasis !== 'iron_age' && sourceBasis !== 'migration')) return [];
  const ctx = normalizeCtx(target);
  if (ctx.targetEpoch !== 'modern' || ctx.isDemographicComposite || !isGermanic(ctx) || !isNonDiaspora(ctx)) return [];
  if (ctx.country === 'germany' || /\bmod_de_/.test(ctx.id)) return ['East Germanic'];
  const rule = REGIONAL_OVERRIDE_MATCHERS.find(r => r.match(ctx));
  const german = rule
    ? CONTINENTAL_GERMAN_RULES.has(rule.id)
    : /^(?:East-Contact|Continental West) Germanic/.test(ctx.subgroup);
  return german ? ['East Germanic'] : [];
}

const HIGH_FIDELITY_SELF_EPOCH_GROUPS = new Set<string>([
  'Gaelic & Pictish (Scotland & Ireland)',
  'Sahul & Melanesian',
  'South American Lowland & Cone',
  'Pampas & Patagonian Cone',
  'Late Antique South Asia',
  'Late Antique South Asia (Swat Historical / Roopkund)',
  'Swat Valley IA',
  'Siberian IA',
  'Medieval Japan',
]);

/**
 * Resolve conservative known-group lower-bound pins (`group -> minShare`) for ANY target
 * population (modern or ancient) and ANY historical or modern source panel (`sourceBasis` x `granularity`).
 * Supports census-weighted constituent pins for demographic composites (`modern_1900`, `modern_2026`)
 * when modeled on `sourceBasis === 'modern'`, conservative self-epoch pins on same-epoch ancient maps,
 * and abstains on multi-continental demographic composites on ancient source bases and `*-Mixed` cohorts.
 */
export function resolveKnownGroupPins(
  target: KnownPinTargetDescriptor,
  sourceBasis: MapEpoch,
  granularity: GranularityMode,
  availableGroups: readonly string[],
): {
  readonly lowerBounds: Readonly<Record<string, number>>;
  readonly appliedPins: readonly KnownGroupPin[];
  readonly ruleId: string | null;
} {
  if (availableGroups.length === 0) {
    return { lowerBounds: {}, appliedPins: [], ruleId: null };
  }
  const ctx = normalizeCtx(target);
  const availSet = new Set(availableGroups);

  if (sourceBasis === 'modern' && ctx.targetEpoch === 'modern') {
    if (ctx.isDemographicComposite) {
      const weightsByGroup = new Map<string, number>();
      if (target.constituents && target.constituents.length > 0) {
        for (let i = 0; i < target.constituents.length; i++) {
          const c = target.constituents[i];
          if (!Number.isFinite(c.weight) || c.weight <= 0) continue;
          const grp = granularity === 'subgroup' ? (c.subgroup || c.macroGroup || '') : (c.macroGroup || '');
          if (!grp || !availSet.has(grp)) continue;
          weightsByGroup.set(grp, (weightsByGroup.get(grp) ?? 0) + c.weight);
        }
      }
      const rawPins: KnownGroupPin[] = [];
      for (const [grp, w] of weightsByGroup.entries()) {
        if (w < 0.15) continue;
        const floor =
          w >= 0.75
            ? Math.min(0.80, Math.max(0.72, w * 0.92))
            : w >= 0.65
              ? Math.min(0.72, Math.max(0.55, w * 0.78))
              : w * 0.72;
        rawPins.push({
          group: grp,
          minShare: floor,
          rationale: `Census-weighted modern demographic constituent floor (${Math.round(w * 100)}% share)`,
        });
      }
      if (rawPins.length > 0) {
        let sum = 0;
        for (let i = 0; i < rawPins.length; i++) sum += rawPins[i].minShare;
        const scale = sum > 0.9 ? 0.9 / sum : 1;
        const lowerBounds: Record<string, number> = {};
        const appliedPins: KnownGroupPin[] = [];
        for (let i = 0; i < rawPins.length; i++) {
          const floorVal = Number((rawPins[i].minShare * scale).toFixed(4));
          if (floorVal <= 0) continue;
          lowerBounds[rawPins[i].group] = floorVal;
          appliedPins.push({
            group: rawPins[i].group,
            minShare: floorVal,
            rationale: rawPins[i].rationale,
          });
        }
        if (appliedPins.length > 0) {
          return { lowerBounds, appliedPins, ruleId: `modern_composite:${ctx.id || 'composite'}` };
        }
      }
      return { lowerBounds: {}, appliedPins: [], ruleId: null };
    }

    if (
      EXCLUDE_ADMIXED_OR_COMPOSITE_RE.test(ctx.idDisplay) ||
      (EXCLUDE_DIASPORA_RE.test(ctx.idDisplay) && !DEDICATED_DIASPORA_SUBGROUPS.has(ctx.subgroup))
    ) {
      return { lowerBounds: {}, appliedPins: [], ruleId: null };
    }
    if (
      granularity === 'parent' &&
      ctx.subgroup === 'Eastern Romance (Romanian & Moldovan)' &&
      availSet.has('Romance') &&
      availSet.has('Slavic')
    ) {
      const lowerBounds: Record<string, number> = {
        Romance: 0.50,
        Slavic: 0.28,
      };
      const appliedPins: KnownGroupPin[] = [
        {
          group: 'Romance',
          minShare: 0.50,
          rationale: 'Eastern Romance continuity in Romanians and Moldovans',
        },
        {
          group: 'Slavic',
          minShare: 0.28,
          rationale: 'Documented Early Slavic Balkan-Carpathian component preventing Baltic simplex collinearity (Olalde 2023)',
          ...pinCitation('olalde2023'),
        },
      ];
      if (availSet.has('Hellenic & Paleo-Balkan')) {
        lowerBounds['Hellenic & Paleo-Balkan'] = 0.10;
        appliedPins.push({
          group: 'Hellenic & Paleo-Balkan',
          minShare: 0.10,
          rationale: 'Paleo-Balkan substrate in Eastern Romance populations (Lazaridis 2022)',
          ...pinCitation('lazaridis2022'),
        });
      }
      return { lowerBounds, appliedPins, ruleId: 'modern_eastern_romance:parent' };
    }
    const selfGroup = granularity === 'subgroup' ? (ctx.subgroup || ctx.macroGroup) : ctx.macroGroup;
    if (selfGroup && availSet.has(selfGroup)) {
      const minShare = 0.85;
      return {
        lowerBounds: { [selfGroup]: minShare },
        appliedPins: [
          {
            group: selfGroup,
            minShare,
            rationale: 'Canonical modern macro-group/subgroup continuity preventing coarse centroid drift',
          },
        ],
        ruleId: `modern_self:${selfGroup}`,
      };
    }
    return { lowerBounds: {}, appliedPins: [], ruleId: null };
  }

  if (
    ctx.isDemographicComposite ||
    EXCLUDE_ADMIXED_OR_COMPOSITE_RE.test(ctx.idDisplay) ||
    (EXCLUDE_DIASPORA_RE.test(ctx.idDisplay) && !DEDICATED_DIASPORA_SUBGROUPS.has(ctx.subgroup))
  ) {
    return { lowerBounds: {}, appliedPins: [], ruleId: null };
  }

  if (ctx.targetEpoch === 'modern') {
    const pinCatalog = getKnownGroupPinCatalog();
    for (let i = 0; i < REGIONAL_OVERRIDE_MATCHERS.length; i++) {
      const rule = REGIONAL_OVERRIDE_MATCHERS[i];
      if (!rule.match(ctx)) continue;
      const rulePins = Object.hasOwn(pinCatalog.regionalPins, rule.id)
        ? pinCatalog.regionalPins[rule.id]
        : undefined;
      const epochSpec = rulePins ? rulePins[sourceBasis] : undefined;
      const resolved = extractActivePins(epochSpec, granularity, availSet);
      if (resolved) {
        return { ...resolved, ruleId: `region:${rule.id}` };
      }
      if (epochSpec !== undefined) {
        return { lowerBounds: {}, appliedPins: [], ruleId: null };
      }
    }

    if (ctx.subgroup && Object.hasOwn(pinCatalog.modernSubgroupPins, ctx.subgroup)) {
      const resolved = extractActivePins(pinCatalog.modernSubgroupPins[ctx.subgroup][sourceBasis], granularity, availSet);
      if (resolved) {
        return { ...resolved, ruleId: `subgroup:${ctx.subgroup}` };
      }
    }
  } else if (ctx.targetEpoch === sourceBasis) {
    const selfGroup =
      granularity === 'subgroup'
        ? (ctx.subgroup || ctx.parentGroup || ctx.macroGroup)
        : (ctx.parentGroup || ctx.macroGroup);
    if (selfGroup && availSet.has(selfGroup)) {
      const isEastAsiaWesternMigration =
        sourceBasis === 'migration' &&
        (selfGroup === 'Sixteen Kingdoms & Northern Wei' ||
          selfGroup === 'Rouran, Turkic & Kushan Steppe' ||
          selfGroup === 'Northern Wei & Hexi Corridor' ||
          selfGroup === 'Rouran & Gokturk Steppe');
      const isNorthAmericanSelfEpoch =
        selfGroup === 'North American & Arctic Ancient';
      const minShare = isEastAsiaWesternMigration
        ? 0.74
        : isNorthAmericanSelfEpoch
          ? 0.76
          : granularity === 'subgroup'
            ? 0.62
            : HIGH_FIDELITY_SELF_EPOCH_GROUPS.has(selfGroup)
              ? 0.58
              : 0.55;
      return {
        lowerBounds: { [selfGroup]: minShare },
        appliedPins: [
          {
            group: selfGroup,
            minShare,
            rationale: 'Conservative self-epoch group continuity preventing cross-region centroid jump',
          },
        ],
        ruleId: `ancient_self:${selfGroup}`,
      };
    }
    if (
      sourceBasis === 'migration' &&
      (selfGroup === 'Himalayan IA' || selfGroup === 'Himalayan Mustang IA (Mebrak / Samdzong)')
    ) {
      const fallbackGroup =
        granularity === 'subgroup' ? 'Northern Wei & Hexi Corridor' : 'Sixteen Kingdoms & Northern Wei';
      if (availSet.has(fallbackGroup)) {
        const minShare = 0.72;
        return {
          lowerBounds: { [fallbackGroup]: minShare },
          appliedPins: [
            {
              group: fallbackGroup,
              minShare,
              rationale: 'Sino-Tibetan regional fallback preventing Kofun/Korea bleed when Himalayan IA is outside scope',
            },
          ],
          ruleId: `ancient_self_fallback:${fallbackGroup}`,
        };
      }
    }
    const selfKey = ctx.parentGroup || ctx.macroGroup;
    const selfAncPins = getKnownGroupPinCatalog().ancientGroupPins;
    if (selfKey && Object.hasOwn(selfAncPins, selfKey)) {
      const resolved = extractActivePins(selfAncPins[selfKey][sourceBasis], granularity, availSet);
      if (resolved) return { ...resolved, ruleId: `ancient_self_anc:${selfKey}` };
    }
  } else {
    const key = ctx.parentGroup || ctx.macroGroup;
    if (
      sourceBasis === 'iron_age' &&
      (ctx.subgroup === 'Kofun Period Japan' || (key === 'Three Kingdoms Korea & Kofun Japan' && ctx.country === 'japan')) &&
      availSet.has('Yayoi Japan')
    ) {
      return {
        lowerBounds: { 'Yayoi Japan': 0.65 },
        appliedPins: [{ group: 'Yayoi Japan', minShare: 0.65, rationale: 'Japanese archipelago Yayoi continuity' }],
        ruleId: 'ancient_jp:yayoi',
      };
    }
    if (
      granularity === 'subgroup' &&
      key === 'North American & Arctic Ancient' &&
      ctx.subgroup &&
      availSet.has(ctx.subgroup)
    ) {
      const isPaleoEskimoMedievalMismatch =
        ctx.subgroup === 'Alaska Athabaskan & Beringian' &&
        ((ctx.targetEpoch === 'medieval' &&
          (sourceBasis === 'copper_bronze' || sourceBasis === 'iron_age')) ||
          ((ctx.targetEpoch === 'copper_bronze' || ctx.targetEpoch === 'iron_age') &&
            sourceBasis === 'medieval'));
      const minShare = isPaleoEskimoMedievalMismatch ? 0.30 : 0.60;
      return {
        lowerBounds: { [ctx.subgroup]: minShare },
        appliedPins: [
          {
            group: ctx.subgroup,
            minShare,
            rationale: isPaleoEskimoMedievalMismatch
              ? 'Conservative symmetric Beringian lower bound between Paleo-Inuit (Saqqaq/Dorset) and Medieval Na-Dene/Aleut cohorts'
              : 'Direct cross-epoch North American subgroup continuity preserving Arctic, Western, and SW/NE lineages',
          },
        ],
        ruleId: `ancient_subgroup:${ctx.subgroup}`,
      };
    }
    if (key) {
      let pin: string | null = null;
      let share = 0.55;
      const isSub = granularity === 'subgroup';
      const c = ctx.country;
      const sub = ctx.subgroup;
      if (sourceBasis === 'migration') {
        if (isSub && (key === 'Medieval Slavic & Rus' || key === 'Slavic')) {
          pin =
            sub === 'Medieval East Slavic'
              ? 'Eastern Early Slavic (Antes)'
              : sub === 'Medieval South Slavic'
                ? 'Southern Early Slavic (Sclaveni)'
                : sub === 'Medieval West Slavic'
                  ? 'Western Early Slavic (Venethi)'
                  : null;
          share = 0.6;
        } else if (isSub && (key === 'Germanic' || key === 'Insular Celtic') && sub && availSet.has(sub)) {
          pin = sub;
        } else if (key === 'Medieval Iberian & Med') {
          if (sub === 'Medieval Italian & Sicilian') {
            pin = !isSub
              ? c === 'croatia'
                ? 'Balkan & Daco-Roman'
                : 'Italic Roman'
              : c === 'croatia'
                ? 'Balkan Roman'
                : /\b(?:lombardy|piedmont|liguria|veneto|friuli|trentino|emilia|romagn|tuscany|milan|bologna|verona|turin|genoa|north italy)\b/i.test(ctx.idDisplay)
                  ? 'Northern Italic (Cisalpine / Annonaria)'
                  : 'Southern & Imperial Italic (Suburbicaria)';
            if (isSub && c === 'croatia') share = 0.45;
          } else if (sub === 'Medieval Balkan Romance & Illyrian-Descended') {
            pin = !isSub
              ? 'Balkan & Daco-Roman'
              : c === 'romania' || c === 'moldova'
                ? 'Daco-Roman & Paleo-Balkan'
                : 'Balkan Roman';
          }
        }
      } else if (sourceBasis === 'iron_age') {
        if (isSub && key === 'Iberian') {
          pin = sub.startsWith('Northern & Vasconic Iberia')
            ? 'Aquitanian (Vasconic)'
            : sub.startsWith('Southern & Atlantic Hispano-Roman')
              ? 'Turdetani (Tartessian)'
              : sub.startsWith('Mediterranean & Visigothic NE Iberia')
                ? 'Mediterranean Iberian'
                : null;
        } else if (isSub && (key === 'Germanic' || key === 'Insular Celtic') && sub && availSet.has(sub)) {
          pin = sub;
        } else if (key === 'Medieval Iberian & Med') {
          if (sub === 'Medieval Italian & Sicilian') {
            pin = c === 'croatia' ? (isSub ? 'Illyrian' : 'Paleo-Balkan') : isSub ? 'Latin & Italic' : 'Italic';
          } else if (sub === 'Medieval Balkan Romance & Illyrian-Descended') {
            pin = !isSub
              ? 'Paleo-Balkan'
              : c === 'romania' || c === 'moldova'
                ? 'Dacian / North Paleo-Balkan'
                : 'Illyrian';
          }
          if (pin) share = 0.4;
        }
      } else if (sourceBasis === 'copper_bronze' && key === 'Medieval Iberian & Med') {
        const balkanBa = isSub ? 'Carpathian-Balkan BA' : 'Balkan & Carpathian BA';
        if (sub === 'Medieval Italian & Sicilian') {
          pin = c === 'croatia' ? balkanBa : 'Italic & Nuragic BA';
        } else if (sub === 'Medieval Balkan Romance & Illyrian-Descended') {
          pin = balkanBa;
        }
        if (pin) share = 0.4;
      } else if (sourceBasis === 'modern') {
        share = 0.62;
        if (key === 'Balkan & Daco-Roman' && c === 'albania') {
          pin = isSub ? 'Albanian' : 'Hellenic & Paleo-Balkan';
        } else if (key === 'Medieval Byzantine & Greek') {
          pin =
            c === 'turkey'
              ? isSub ? 'Anatolian Turkish' : 'Anatolian & Turkic'
              : c === 'italy'
                ? isSub ? 'Italo-Romance & Sardinian' : 'Romance'
                : c === 'croatia'
                  ? isSub ? 'South Slavic' : 'Slavic'
                  : isSub ? 'Hellenic (Greek & Aegean)' : 'Hellenic & Paleo-Balkan';
        } else if (key === 'Medieval Central Euro') {
          pin =
            c === 'serbia' || c === 'croatia' || c === 'slovenia' || c === 'bosnia' || c === 'bosnia & herzegovina'
              ? isSub ? 'South Slavic' : 'Slavic'
              : c === 'austria' || c === 'germany' || c === 'switzerland'
                ? isSub ? 'Continental West Germanic (Central & Alpine)' : 'Germanic'
                : c === 'czechia' || c === 'czech republic' || c === 'slovakia' || c === 'poland'
                  ? isSub ? 'West Slavic' : 'Slavic'
                  : c === 'russia'
                    ? isSub ? 'East Slavic' : 'Slavic'
                    : null;
        } else if (key === 'Medieval Iberian & Med') {
          pin =
            c === 'albania'
              ? isSub ? 'Albanian' : 'Hellenic & Paleo-Balkan'
              : !isSub
                ? null
                : c === 'spain' || c === 'portugal'
                  ? 'Ibero-Romance'
                  : c === 'romania' || c === 'moldova'
                    ? 'Eastern Romance (Romanian & Moldovan)'
                    : null;
        } else if (isSub && (key === 'Slavic' || key === 'Medieval Slavic & Rus')) {
          if (
            sub === 'Medieval East Slavic' &&
            (c === 'moldova' || c === 'romania') &&
            availSet.has('East Slavic') &&
            availSet.has('Eastern Romance (Romanian & Moldovan)')
          ) {
            return {
              lowerBounds: {
                'East Slavic': 0.55,
                'Eastern Romance (Romanian & Moldovan)': 0.30,
              },
              appliedPins: [
                { group: 'East Slavic', minShare: 0.55, rationale: 'Cross-epoch subgroup continuity' },
                { group: 'Eastern Romance (Romanian & Moldovan)', minShare: 0.30, rationale: 'Carpathian-Dniester Eastern Romance substrate preventing distant Western Balkan drift' },
              ],
              ruleId: 'ancient_ctx:East Slavic+Eastern Romance',
            };
          }
          pin =
            sub === 'Eastern Early Slavic (Antes)' || sub === 'Medieval East Slavic'
              ? 'East Slavic'
              : sub === 'Southern Early Slavic (Sclaveni)' || sub === 'Medieval South Slavic'
                ? 'South Slavic'
                : null;
        } else if (isSub && key === 'Germanic') {
          if (
            sub === 'East Germanic' &&
            (c === 'bulgaria' || c === 'romania') &&
            availSet.has('North Germanic (Scandinavian)')
          ) {
            const localSub = availSet.has('Eastern Romance (Romanian & Moldovan)')
              ? 'Eastern Romance (Romanian & Moldovan)'
              : availSet.has('South Slavic')
                ? 'South Slavic'
                : null;
            if (localSub) {
              return {
                lowerBounds: {
                  'North Germanic (Scandinavian)': 0.45,
                  [localSub]: 0.35,
                },
                appliedPins: [
                  { group: 'North Germanic (Scandinavian)', minShare: 0.45, rationale: 'East Germanic Gothic continuity' },
                  { group: localSub, minShare: 0.35, rationale: 'Lower Danube Moesian local substrate preventing Albanian drift' },
                ],
                ruleId: `ancient_ctx:East Germanic+${localSub}`,
              };
            }
            pin = 'North Germanic (Scandinavian)';
          } else {
            pin =
              sub === 'West Germanic (North Sea)' || sub === 'West Germanic (Weser-Rhine)'
                ? 'Northwest Germanic (North Sea)'
                : sub === 'West Germanic (Elbe)' || c === 'germany' || c === 'austria' || c === 'switzerland'
                  ? 'Continental West Germanic (Central & Alpine)'
                  : sub === 'North Germanic'
                    ? 'North Germanic (Scandinavian)'
                    : null;
          }
        }
      }
      if (pin && availSet.has(pin)) {
        return {
          lowerBounds: { [pin]: share },
          appliedPins: [{ group: pin, minShare: share, rationale: 'Cross-epoch subgroup continuity' }],
          ruleId: `ancient_ctx:${pin}`,
        };
      }
    }
    const ancPins = getKnownGroupPinCatalog().ancientGroupPins;
    if (key && Object.hasOwn(ancPins, key)) {
      const resolved = extractActivePins(ancPins[key][sourceBasis], granularity, availSet);
      if (resolved) {
        return { ...resolved, ruleId: `ancient:${key}` };
      }
    }
  }

  return { lowerBounds: {}, appliedPins: [], ruleId: null };
}

/** Return total number of codified known-group pinning rules across all layers, regions, and epochs. */
export function getKnownGroupPinRuleCount(): number {
  const cat = getKnownGroupPinCatalog();
  return (
    REGIONAL_OVERRIDE_MATCHERS.length +
    Object.keys(cat.modernSubgroupPins).length +
    Object.keys(cat.ancientGroupPins).length
  );
}
