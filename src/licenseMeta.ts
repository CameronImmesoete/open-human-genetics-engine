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
  | 'personalizedPangenomeSampler'
  | 'mixsIsaAuditor';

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

const fr=Object.freeze,thaw=(t:RawMetaTuple):DatasetLicenseMeta=>fr({datasetId:t[0],title:t[1],spdx:t[2],commercialSafe:true,attribution:t[3],sourceUrl:t[4],version:t[5],primaryDois:fr([...t[6]]),subpaths:fr([...t[7]])});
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
export function getDatasetLicenseMeta(id:DatasetId):DatasetLicenseMeta{if(typeof id!=='string'||!Object.hasOwn(DATASET_LICENSE_REGISTRY,id))throw new RangeError(`Unknown datasetId "${String(id)}"`);return DATASET_LICENSE_REGISTRY[id];}
export function getDatasetLicenseMetaBySubpath(sp:string):DatasetLicenseMeta|undefined{if(typeof sp!=='string'||!sp)return;for(const e of R)if(e.subpaths.includes(sp))return e;if(sp.includes('..')||sp.includes('\\'))return;let b:DatasetLicenseMeta|undefined,l=-1;for(const e of R)for(const x of e.subpaths)if(x.endsWith('/*')){const p=x.slice(0,-1);if(sp.startsWith(p)&&sp.length>p.length&&p.length>l){l=p.length;b=e;}}return b;}
