/** Commercial-safe SPDX DatasetLicenseMeta registry (`./license-meta`, 0 B eager FLJS). */
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

export const COMMERCIAL_SAFE_SPDX_IDS = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'CC0-1.0', 'CC-BY-4.0'] as const;
export type CommercialSafeSpdxId = (typeof COMMERCIAL_SAFE_SPDX_IDS)[number];
export const COMMERCIAL_SAFE_SPDX_ALLOWLIST: ReadonlySet<string> = new Set<string>(COMMERCIAL_SAFE_SPDX_IDS);

export type CanonicalDatasetId =
  | 'datasets'
  | 'extendedCorpus'
  | 'mtdnaBaselines'
  | 'prehistoricAtlas'
  | 'rsidExplorer'
  | 'phylotreeAuditor'
  | 'openBasisPane'
  | 'frameMigration'
  | 'sexBiasedMobility';

export type SupplementaryDatasetId =
  | 'worldGeo'
  | 'epochDensity'
  | 'alternativeModernEras'
  | 'historicalFiguresExtended'
  | 'traitsCatalog';

export type M64DatasetId =
  | 'm64OhgeFormatCodec'
  | 'm64TrackACalibratedG25'
  | 'm64TrackBAadrCore'
  | 'm64TrackBPoseidonAndPrimaryCcBy'
  | 'm64EarlyModernCorpus'
  | 'm64PrehistoricExpansion';

export type Studio1213CanonicalDatasetId =
  | 'ancientPathogens'
  | 'geneLanguageEntropy'
  | 'ghostAncestors'
  | 'paleodietCnv'
  | 'recombinationAtlas'
  | 'pangenomeBias'
  | 'domesticateComigration'
  | 'adnaTaphonomy';

export type LanguageAtlasDatasetId = 'languageAtlas';

export type GenUiDatasetId = 'genuiRuntime';

export type Studio14CanonicalDatasetId =
  | 'argTreeExplorer'
  | 'archaicDeserts'
  | 'selectionSvLab';

export type MultiComponentAffinityDatasetId = 'multiComponentAffinity';

export type M73DatasetId = 'ohgeV2Codec' | 'm73PhaseBShards';

export type M89DatasetId = 'm89Wave3aShards';

export type V310DatasetId =
  | 'hervKPhylogeny'
  | 'imputationBiasLab'
  | 'multiAncestryFinemap'
  | 'radiocarbonReservoirBayes'
  | 'trackBProcrustes';

export type V320DatasetId =
  | 'centromereHorDynamics'
  | 'xparDosageEvolution'
  | 'mitonuclearDisequilibrium'
  | 'rohEndogamyLab'
  | 'pcaMissingnessLab'
  | 'qpadmFdrSslAuditor';

export type V330DatasetId =
  | 'structuredCoalescentIicr'
  | 'adnaCaptureBias';

export type V500DatasetId =
  | 'diemGenomePolarization'
  | 'pbwtHaplotypeIndex'
  | 'associativeOverdominanceFalsifier'
  | 'ga4ghDuoAuditor'
  | 'personalizedPangenomeSampler';

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId
  | Studio14CanonicalDatasetId
  | MultiComponentAffinityDatasetId
  | M73DatasetId
  | M89DatasetId
  | V310DatasetId
  | V320DatasetId
  | V330DatasetId
  | V500DatasetId;

export interface DatasetLicenseMeta {
  readonly datasetId: DatasetId;
  readonly title: string;
  readonly spdx: CommercialSafeSpdxId;
  readonly commercialSafe: boolean;
  readonly attribution: string;
  readonly sourceUrl: string;
  readonly version: string;
  readonly primaryDois: readonly string[];
  readonly subpaths: readonly string[];
}

const FORBIDDEN_LICENSE_RE=/(?:\bCC[\s-]+BY[\s-]+NC\b|\bCC[\s-]+BY[\s-]+NC\d|\bCC[\s-]+BY[\s-]+SA\b|\bCC[\s-]+BY[\s-]+SA\d|\bBY[\s-]+SA\b|\bNC[\s-]+(?:SA|ND)\b|\b(?:A|L)?GPL(?:[-.\s]?v?\d|\b)|\b(?:MPL|EPL|EUPL|SSPL|BSL)(?:[-.\s]?v?\d|\b)|\bODbL\b|\bUNLICENSED\b|\bALL[\s-]+RIGHTS[\s-]+RESERVED\b|\bPROPRIETARY\b|\bNON[\s-]?COMMERCIAL\b)/i;
const VALID_DOI_RE=/^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const PREPRINT_DOI_RE=/^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const VALID_HTTPS_URL_RE=/^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?::\d{1,5})?(?:\/[^\s]*)?$/;
const EMB_DOI_RE=/^10\.1038\/s41586-026-10358-1$/i;
const str=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;

export function isCommercialSafeSpdx(spdx:string):spdx is CommercialSafeSpdxId{return typeof spdx==='string'&&spdx.length>0&&!FORBIDDEN_LICENSE_RE.test(spdx)&&COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(spdx);}
export function isForbiddenLicenseSpdx(spdx:string):boolean{return typeof spdx!=='string'||FORBIDDEN_LICENSE_RE.test(spdx);}

export function validateDatasetLicenseMeta(m:DatasetLicenseMeta):readonly string[]{
  const o:string[]=[],p=(s:string)=>o.push(s);
  if(!m||typeof m!=='object')return['Metadata record must be an object'];
  const id=m.datasetId;
  if(!str(id))p('Missing datasetId');
  if(!str(m.title))p(`${id}: missing title`);
  if(!isCommercialSafeSpdx(m.spdx))p(`${id}: SPDX "${String(m.spdx)}" is not in the commercial-safe allowlist`);
  if(m.commercialSafe!==true)p(`${id}: commercialSafe must be true`);
  if(!str(m.attribution)||m.attribution.trim().length<10)p(`${id}: attribution must be non-empty`);
  if(!str(m.sourceUrl)||!VALID_HTTPS_URL_RE.test(m.sourceUrl))p(`${id}: invalid HTTPS sourceUrl`);
  if(!str(m.version))p(`${id}: missing version`);
  if(!Array.isArray(m.primaryDois))p(`${id}: primaryDois must be array`);else{
    const req=[CANONICAL_DATASET_IDS,STUDIO_12_13_DATASET_IDS,LANGUAGE_ATLAS_DATASET_IDS,STUDIO_14_DATASET_IDS].some(g=>(g as readonly string[]).includes(id));
    if(req&&!m.primaryDois.length)p(`${id}: missing verified DOI`);
    for(const d of m.primaryDois){if(!str(d)||!VALID_DOI_RE.test(d))p(`${id}: malformed DOI "${String(d)}"`);else if(PREPRINT_DOI_RE.test(d)||EMB_DOI_RE.test(d))p(`${id}: forbidden DOI "${d}"`);}
  }
  return o;
}
export function assertCommercialSafeLicenseMeta(m:DatasetLicenseMeta):void{const o=validateDatasetLicenseMeta(m);if(o.length>0)throw new RangeError(`Invalid DatasetLicenseMeta: ${o.join('; ')}`);}

const LICENSE_META_MAX_INFLATED_BYTES = 36864 as const;
const LICENSE_META_Z64 = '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';

type RawMetaTuple = readonly [
  DatasetId,
  string,
  CommercialSafeSpdxId,
  string,
  string,
  string,
  readonly string[],
  readonly string[],
];

interface RawLicenseMetaBundle {
  readonly c: readonly RawMetaTuple[];
  readonly m: readonly RawMetaTuple[];
  readonly s: readonly RawMetaTuple[];
  readonly l: readonly RawMetaTuple[];
  readonly g: readonly RawMetaTuple[];
  readonly s14: readonly RawMetaTuple[];
  readonly m84: readonly RawMetaTuple[];
  readonly m73: readonly RawMetaTuple[];
  readonly m89: readonly RawMetaTuple[];
  readonly v31: readonly RawMetaTuple[];
  readonly v32: readonly RawMetaTuple[];
  readonly v33: readonly RawMetaTuple[];
  readonly v5: readonly RawMetaTuple[];
}

const fr = Object.freeze;
const thaw = (t: RawMetaTuple): DatasetLicenseMeta => fr({ datasetId: t[0], title: t[1], spdx: t[2], commercialSafe: true, attribution: t[3], sourceUrl: t[4], version: t[5], primaryDois: fr([...t[6]]), subpaths: fr([...t[7]]) });
const B = JSON.parse(decodeUtf8Bytes(inflateRawBase64(LICENSE_META_Z64, LICENSE_META_MAX_INFLATED_BYTES))) as RawLicenseMetaBundle;
const th = (k: keyof RawLicenseMetaBundle): readonly DatasetLicenseMeta[] => fr(B[k].map(thaw));
const ids = <T extends DatasetId>(l: readonly DatasetLicenseMeta[]): readonly T[] => fr(l.map(e => e.datasetId as T));
const G = Object.fromEntries((Object.keys(B) as (keyof RawLicenseMetaBundle)[]).map(k => [k, th(k)])) as Record<keyof RawLicenseMetaBundle, readonly DatasetLicenseMeta[]>;
export const M64_LICENSE_ENTRIES = G.m, STUDIO_12_13_LICENSE_ENTRIES = G.s, LANGUAGE_ATLAS_LICENSE_ENTRIES = G.l, GENUI_LICENSE_ENTRIES = G.g, STUDIO_14_LICENSE_ENTRIES = G.s14, MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES = G.m84, M73_LICENSE_ENTRIES = G.m73, M89_LICENSE_ENTRIES = G.m89, V310_LICENSE_ENTRIES = G.v31, V320_LICENSE_ENTRIES = G.v32, V330_LICENSE_ENTRIES = G.v33, V500_LICENSE_ENTRIES = G.v5;
const R: readonly DatasetLicenseMeta[] = fr(Object.values(G).flat());
export const V500_DATASET_IDS = ids<V500DatasetId>(V500_LICENSE_ENTRIES), V330_DATASET_IDS = ids<V330DatasetId>(V330_LICENSE_ENTRIES), V320_DATASET_IDS = ids<V320DatasetId>(V320_LICENSE_ENTRIES), V310_DATASET_IDS = ids<V310DatasetId>(V310_LICENSE_ENTRIES), M89_DATASET_IDS = ids<M89DatasetId>(M89_LICENSE_ENTRIES), M73_DATASET_IDS = ids<M73DatasetId>(M73_LICENSE_ENTRIES), STUDIO_14_DATASET_IDS = ids<Studio14CanonicalDatasetId>(STUDIO_14_LICENSE_ENTRIES), GENUI_DATASET_IDS = ids<GenUiDatasetId>(GENUI_LICENSE_ENTRIES), M64_DATASET_IDS = ids<M64DatasetId>(M64_LICENSE_ENTRIES), STUDIO_12_13_DATASET_IDS = ids<Studio1213CanonicalDatasetId>(STUDIO_12_13_LICENSE_ENTRIES), LANGUAGE_ATLAS_DATASET_IDS = ids<LanguageAtlasDatasetId>(LANGUAGE_ATLAS_LICENSE_ENTRIES);
export const DATASET_LICENSE_REGISTRY: Readonly<Record<DatasetId, DatasetLicenseMeta>> = (() => { const rec = Object.create(null) as Record<DatasetId, DatasetLicenseMeta>; for (const e of R) rec[e.datasetId] = e; return fr(rec); })();
export const DATASET_LICENSE_LIST = R;
export const CANONICAL_DATASET_IDS: readonly CanonicalDatasetId[] = fr(['datasets', 'extendedCorpus', 'mtdnaBaselines', 'prehistoricAtlas', 'rsidExplorer', 'phylotreeAuditor', 'openBasisPane', 'frameMigration', 'sexBiasedMobility']);
export function getDatasetLicenseMeta(datasetId: DatasetId): DatasetLicenseMeta {
  if (typeof datasetId !== 'string' || !Object.hasOwn(DATASET_LICENSE_REGISTRY, datasetId)) throw new RangeError(`Unknown datasetId "${String(datasetId)}"`);
  return DATASET_LICENSE_REGISTRY[datasetId];
}
export function getDatasetLicenseMetaBySubpath(subpath: string): DatasetLicenseMeta | undefined {
  if (typeof subpath !== 'string' || !subpath) return undefined;
  for (const e of R) if (e.subpaths.includes(subpath)) return e;
  if (subpath.includes('..') || subpath.includes('\\')) return undefined;
  let best: DatasetLicenseMeta | undefined; let bestLen = -1;
  for (const e of R) for (const sp of e.subpaths) if (sp.endsWith('/*')) { const p = sp.slice(0, -1); if (subpath.startsWith(p) && subpath.length > p.length && p.length > bestLen) { bestLen = p.length; best = e; } }
  return best;
}
