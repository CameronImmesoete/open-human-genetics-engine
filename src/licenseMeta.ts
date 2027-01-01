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
  | 'diemGenomePolarization';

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
  const out:string[]=[];
  if(!m||typeof m!=='object')return['Metadata record must be an object'];
  const id=m.datasetId;
  if(!str(id))out.push('Missing datasetId');
  if(!str(m.title))out.push(`${id}: missing title`);
  if(!isCommercialSafeSpdx(m.spdx))out.push(`${id}: SPDX "${String(m.spdx)}" is not in the commercial-safe allowlist`);
  if(m.commercialSafe!==true)out.push(`${id}: commercialSafe must be true`);
  if(!str(m.attribution)||m.attribution.trim().length<10)out.push(`${id}: attribution must be a non-empty attribution string`);
  if(!str(m.sourceUrl)||!VALID_HTTPS_URL_RE.test(m.sourceUrl))out.push(`${id}: sourceUrl must be a valid HTTPS URL`);
  if(!str(m.version))out.push(`${id}: missing version`);
  if(!Array.isArray(m.primaryDois)){out.push(`${id}: primaryDois must be an array`);}else{
    const req=(CANONICAL_DATASET_IDS as readonly string[]).includes(id)||(STUDIO_12_13_DATASET_IDS as readonly string[]).includes(id)||(LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(id)||(STUDIO_14_DATASET_IDS as readonly string[]).includes(id);
    if(req&&m.primaryDois.length===0)out.push(`${id}: canonical dataset must include at least one verified DOI`);
    for(const d of m.primaryDois){if(!str(d)||!VALID_DOI_RE.test(d))out.push(`${id}: malformed primary DOI "${String(d)}"`);else if(PREPRINT_DOI_RE.test(d)||EMB_DOI_RE.test(d))out.push(`${id}: forbidden preprint or embargoed DOI "${d}"`);}
  }
  return out;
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
