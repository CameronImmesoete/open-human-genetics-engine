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
  | 'associativeOverdominanceFalsifier';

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
const CORE_LICENSE_ENTRIES = th('c');
export const M64_LICENSE_ENTRIES = th('m'), STUDIO_12_13_LICENSE_ENTRIES = th('s'), LANGUAGE_ATLAS_LICENSE_ENTRIES = th('l'), GENUI_LICENSE_ENTRIES = th('g'), STUDIO_14_LICENSE_ENTRIES = th('s14'), MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES = th('m84'), M73_LICENSE_ENTRIES = th('m73'), M89_LICENSE_ENTRIES = th('m89'), V310_LICENSE_ENTRIES = th('v31'), V320_LICENSE_ENTRIES = th('v32'), V330_LICENSE_ENTRIES = th('v33'), V500_LICENSE_ENTRIES = th('v5');
const R: readonly DatasetLicenseMeta[] = fr([...CORE_LICENSE_ENTRIES, ...M64_LICENSE_ENTRIES, ...STUDIO_12_13_LICENSE_ENTRIES, ...LANGUAGE_ATLAS_LICENSE_ENTRIES, ...GENUI_LICENSE_ENTRIES, ...STUDIO_14_LICENSE_ENTRIES, ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES, ...M73_LICENSE_ENTRIES, ...M89_LICENSE_ENTRIES, ...V310_LICENSE_ENTRIES, ...V320_LICENSE_ENTRIES, ...V330_LICENSE_ENTRIES, ...V500_LICENSE_ENTRIES]);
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
