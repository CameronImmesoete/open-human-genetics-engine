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
  | 'pbwtHaplotypeIndex';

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
