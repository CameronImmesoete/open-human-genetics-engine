import type { GranularityMode, MapEpoch } from './types.js';
import { G25_CITATIONS } from './citations.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

/**
 * Default canonical source basis across all G25 admixture calculators and Map Explore modes (m12-7).
 */
export const DEFAULT_SOURCE_BASIS: MapEpoch = 'migration';

/**
 * Default Known Group Pinning posture (`v4.7.1`, P0 m109-46): retired (`false`) so all default
 * fits rely purely on universal regularized simplex geometry without per-population floors or
 * blocklists. Callers may still opt in explicitly via `knownGroupPinning: true`.
 */
export const DEFAULT_KNOWN_GROUP_PINNING = false;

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
    if (!Array.isArray(rawTuple) || rawTuple.length < 3 || rawTuple.length > 4) {
      throw new RangeError(`Malformed known-group pin tuple at index ${i}`);
    }
    const group: unknown = rawTuple[0];
    const minShare: unknown = rawTuple[1];
    const rIdx: unknown = rawTuple[2];
    const cIdx: unknown = rawTuple[3];
    if (typeof group !== 'string' || typeof minShare !== 'number' || !Number.isFinite(minShare)) {
      throw new RangeError(`Malformed known-group pin values at index ${i}`);
    }
    if (typeof rIdx !== 'number' || !Number.isInteger(rIdx) || rIdx < 0 || rIdx >= rTable.length) {
      throw new RangeError(`Malformed known-group pin rationale index at ${i}`);
    }
    if (cIdx !== undefined && (typeof cIdx !== 'number' || !Number.isInteger(cIdx) || cIdx < 0 || cIdx >= cTable.length)) {
      throw new RangeError(`Malformed known-group pin citation index at ${i}`);
    }
    out[i] = {
      group,
      minShare,
      rationale: rTable[rIdx],
      ...(cIdx !== undefined ? cTable[cIdx] : {}),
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
    !parsed.r.every(v => typeof v === 'string') ||
    (parsed.c !== undefined && !Array.isArray(parsed.c)) ||
    !isPlainRecord(parsed.reg) ||
    !isPlainRecord(parsed.mod) ||
    !isPlainRecord(parsed.anc)
  ) {
    throw new RangeError('Malformed known-group pinning payload fields');
  }
  const rTable = parsed.r as readonly string[];
  const cTable = parsed.c !== undefined ? parsed.c.map(pinCitation) : [];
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
 * West Germanic ancestry. Applies to subgroup sources of the Iron Age and Migration Period for modern
 * German, Austrian, Alsatian, and Swiss German targets, except diaspora groups and demographic composites.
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
