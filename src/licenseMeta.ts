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
  | 'ga4ghDuoAuditor';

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
const LICENSE_META_Z64 = 'zX1bc9u4tuZfWeWHlDwtSLxfktk1JUu+dSxHYznJ6d7V5xREwhLaJKEGScXOqfln8zZ/bGoBJEVScjrd2733fooFgCCItbCu30L++yQ6efv3v5/EtKA5K/KT4clUSAaXiVjRxHLhjj0wybKIwawaAjSLYS5ilsBCMtUycE0TJlnEWVYMwQwN1S+zIdhuPej0ZHgy2dJow4g1Mk6GJ2LLMrIpU5qRNctYwaOcsGzNMwaDKU3hOk1ZLljBhrB/Dr7wYgO3H+6vp+enEJWSFjxbwxWVOypjuGM82sANXcFkMruDneeNtiYMplODmCPjVC998v589uF2siSXlgvbcpXwCCIhZMwzWjDIM7rNN0LtxaYotvnb8TgWfCTkemwaIz80jfHs0+344uJ6Nv18MjyxRi5+0N9Pjvaaxsg07GCcO6Yb+sSwHGLYhm0Sv9WZ0aKUzHRs0z/5Zfj3k9G4RZDROOIFLbjI9K+UZvyB5YX68UXIJF5GYst054ZuE7GWotzq32sWp7SINurHYya+ZJfYueBZxrO1ak14xLKckZQVtN0wx9+/4HLYU8GymMVTIbclznvH1lxkNIHlhsqYxXt+edPZ+fPqQdBPwsB04O5iSszQNeGG0Qc9QT4E0xyGfgBTsRFSM8t0Ss5+Io7ilUmSsKzmMJjdTuCO5aKUEYMBvu+0IfUBJwyhof4PsBA547HIYCrStMx48QwTGW34jsFgvrgm558mcMP49itf43PVAvDJLWOSSLbj7AuLwTIsg1iG5Wn+yTcshrwoY87aXPPly5fRtnojoXFGFQ+9DsdgZ+ARw7KJ4QWeS4yKcQ5oNRpH6k+906ohxz/PSym2rP97KrZbJs+kyL4e9F1LkU3WB81zvpaKPQ86WMzZjiYH7Uo47FvnLKPdXxWlu439x5aiLDaTnNMjTQcTND39Wc5pXnQnqVsO5qg7ji6EHcyzLFdLuqGSZpMHyaNWz8HvlGFDrk9bWsQZPaM5S3im+GlOCybxtKUFsn59DM5KyWmSw5tK2kJzKpuHYWAaQ98NYDFZLpsHfgDHqZ9ZSPHAE1adOHVQ/sh5U/PSalzKCxFtRBbja2AviSCiSZK3xPCWcsliLcv3B6h7xGT9MfqjV9UnwYNkv5UM3/iaAtqwxpsyLUeWEVpm3Wh6419HDzlf5/nIMkx3ZIQj03Wrg6bIRFYtOlVtZ4dNmrBbyTY8L4Tk0aRIqBKkNOYionIlMjKjBYtRXdaDlGyiTFTqEdRDWmLCwHUNAwoBpmEYcDY9H4IHS5TcKEyHtuX947L0VQSn0tEH1G1txRHB+c9Xt631EFrR5kgriVkkYvZCpzrLmtQy5/H50zYRkknc/4TRjNwJkcLl3XRj+3AjIpqAzK9nUI+DN3ArMjJNeMaxc5Ik4kvC8wKmtKCJWMPADB1Y3i6QxL4Bsw/Xh2aVfpXEV9EsE5XhALQsNgIPHc/gT1lepxBxZWvhm6dS5LlkD2THJH/gB+TFlQ3hPMtZukqqTx5qVr1kmUhZDosNzRnYQ2WTrTORTmYtDljzYlOuRpFIx1OaMimyZlHjl5ff4442rV07tI+pT4NYthGQmg+QboTtCadbzvsNzZCK5oftxXNtkXXax5nISFRR+GD+W5FN+33HH23z2nbznIhCMjYpY14IXOX8+p7caCsuhgX230vGwPRHNsjp3RLmHVF9RqPHlcjYED4zvt4UuabKFUrwS8m2YMN1hgb/XZlojXR9fzI8wd3f8nHzfiIjmRPTh4Ku9bsG8+t7qBYyhKnYPkucHwbRKdpQFlxnecGLsmAgHpA1lJw73/KYpVwkYv08BLQi8Dh8zPiOyRxFj3iA6yzLV7KMHk/fwY5m8GHHMngD7+lzziRYhhG22lF4v4MlfvCGSQmsAJqMcAX2cZ576cuQg/yR3eYv0/b98E+pkao7tMcZleP1I42twKnlUfNm2hC11To51lgPbfFk/4HlnmvwFJ3RnOcLqg7OBzxVqgHylMpiG1EYw2Jyew7v/2aNRpYLy4KueIIEUH4UWd4u4CIRQsJUZHlBM+Wu/ONO3inwdJuwlGVK4Kg14BvPry/Pb5cfLu73K1Tzr9Sqt1L8yiKUdpCyYiNixT+vLlPMwBvnpm24ITEslxi2E5rka0VM2zfHv4oSjbXRds2ykWFYhhkabd2zNgOnFjf75ZOtJoNu2xNG0epB0rRjZl/cTebn5IYXDGZcsggV7CR/TlNWoEZdFrKMUOzFZCpowvIIVX0zAZznBU+pZqBXJ1e+f3m0fzndry5t1tGiEwyWG3WCb8WOpSvJ8HR672BOZVTmrRNrnv4laiJ3TMdDe8EjvmNaIbE0zXzXdcbshj+wkWeGVk04RRGSdjyfHpUU5XL2dMZpzuK50EdHmfORFHDxX8v7//wJdrn+Ky1gQQvJE7QL8IiNYd75/THjWypZVtAE6slgktHk+Sv7S+j4mXFJpiJ6ZHJDUxjDVRnnIlPLhbK1mpw9kZX6SEjrhfGsChu9PrHCYCzz7WpkGZY7MgKzEaSmP2YbFLGWh6LY8Y7pe4cYgWOEpN1pG0FQ0XX/LSTdU0y19+ioyKuiL5dMnAxPbtHOoAmcU1lswHzrGilq3lzprhsUXwuRPK/RFnsDZ1ysmVhLut3wCM6olJxJmNP8Me/4Yd+c9BOLCiFzGCx0/GomUsozGDcBjyHMWFJQ8jNf/0zX8IlKnhUQiXQrWZ7/ni3YC2RkeikMV4LBKUXHk+GJOzJH1snw73r/WhsyGlePfNgxmdDnyrtlWxFtZizLq8OAgUQWw1VlStMEFmJbJlpAVOOgmqLP5nU3Shgm8yHk5VZ9Gz77VWSsMmRqB1WtDgpRoBdMJQO63UrxhLJQGcmr5++3jU9Hr8HadsXaVeymvTdqt2iiXP+C76qoyblUvsmSp7hHLMZoqwHTc3ijBCb+dY/fR+5YzmPl4bG04bSpSLci5wVGBjwLFXrB80Lt+lK5gK8Upj2FL8qQRDmyd/BlE0uOtGuK/msVgM0UCWiCtMxLHWT+eAtxa/GSRUJHsF5VovR9SE2K4xuvaLJpWPWCr0vJ8jrKiUe38nYvaCrKvM3V1dg6jK5CoSrU/gPYrg039OtzPea1aFA5bF3XjLYc/8rzVpu9/ypY8XrPMfzCCorn/a/e9uO+mRcEpJbNB/uuA94vUkMRq5CUF3nlQJ8MTzru95xHUlAp6TNMrueABlcCg9A+HcJPyrqtWqzgVAuSKUfi3qs5W155YLwaySr+eZAihcD64Xc97cvPk6VaGtuJpFRnSD7DGp1sHuXKEf83cKv7VKhapp28hmqa0yZxgXEC7cVQmTOJp++X4Umq8lWp53zYrNmFkCktpiJm0cnw5GcmBZmxLZI/i55hJDZrBjsTzrjaFR0508+AemgIy+csguXVhFiuB5/0HsshvIHrrGBridplvs+3vHYCq1nhtpSM3D9v2TKSfFvASq9YeXLwoFeMVE4EjZW59088i70wWuW5bNasHQ3D37PuTxLJ520hmt/T/c/Uc0gnjZV6zrz3m/SyXp4z7TeQZjvUz5vOL+0G5+P+e+r2g+nrjmpSHYv3nHtJo8fJlCZ8pc7mpYUW59xz4DPdMZjAD/qPM1AjYQK3rCC37AvsnwHLne1zZAsh0OTRCRkY2EPDCuto7RD8oe2peAvf8bikyUEA93uTnd+O2n4juyUeHniEcaFo/wGYKz3U3+jJ5DlYgQ+NfEKR05oetvprY5HyjGYRO/0nBnpfzJK1yF0g1Qgla8sleq3j/7FPzeQ49PiYDoOc1Xs9yeKF5CmVz9Po7LniFM0ZZ13Kv9V0+xaZhlW4FBNLpmG8B23qD7W15+oU5H6rqxfDsomot/nmT8bwX1hDm4OGxzlQ60wlhWgUMWSUI4veVotujBHNU7bt/Tme+q6sa4c7zJCYfmg3UZy6rw7xWL5pkKeXOGelQjcVW6gk+kv8c3Rkl4smNJZoFX5TwpxBK1jX3vk3cH25vFNx9ku4/elyWmu0uMn91cTRtmfFjzxrZtas2c0GHhE4fyaH1KytyQGoJdqWYcGGrzckEjsm6ZrB58slbLXpteelfMO3W7VYdGzgpS3VOjOHMouZbLGZVqUNx/yzhJAK/kYsSTAuYY2MYGQYzl/MSudUJs/aa2lQAMhNMxVJR2muRtQp4HP0OmFg1gnFwEWH8rSffTx/2tJMedYD0/YaZTcGMwj6Au6l1OPr6qnOV9Duamtposytuechv+xYwiT8VmJKvuhGOF6HB1QEEaWJabs+Cb9L1zD8iP9K1UdU1P4evjjy2Lf11fc88PvvqVmslaVu+KLisnYCe/A/wa7y06fwEZElsKAJEwkvNqjG5ixv/n4Dt3VHm9d802nz2tD+V3FbO2XddqJrW0hzmuXBRkj+VWSYBfvXJrW/zXit7/kDfHf41LfZ7jvG/+5blN+XK7+v2vgFLTZ41FW+qaLFeSlpzmkGdaeyPn4WIhNKfKVMrpXxqmEUA3NomzYsH1nCCpHlQ7D9oeLVBUrBGrvUZ6olfxSSDuEzTxIm84Tt6tyEitUy8Bx7EBi+ffrWNEyTmIYZwuDHMlG2T8uuggeO4a59dEwlN0UGIkueT4dNJCDa5/N/J3XfiiMcZ7uuSewSIzRDiwTfMo1ao6q4mN5tsm1RoGndk0XJCVzhDc3WJV2z86yQYov28HUudHSX7HIyFVlBo0Klfkk9tslfYeRbP6doOfuvyxuViH6CwSTh66zGEF0moigwjQTuyOlT7FLSh4ch3PFszbIh/EwfN1Q+iiEsC5GxR56th7Dc8JR/LYdwxqNHlmjD9YzKFWeSD2FxO1mCadkDMziFwZw+q1hrB+jShjR1lqOm+jy5WcKHLNGxgf1T/zhFfXu8zWg+slzL8z3LVBntLjmPDjGNkWsF5vgry0QsRqYRGI7t+oc9vh24rm1X5MclkqSiE2ENUXVPn9iaCzYiLyZZxPA8510wzIxvE8FjmJSFyEVKE7hjkUgx+qHi/8tS7viOJugku7YP0VxjeJfllklyiTPDgsV8jeiG8zq08RIe5oHLvCBbybOIbxOWQyvgktJiwzAPgHHBJg+mV/H9VKpDrjclz1mScLXYG/ogshgGVP4H3721XMMbma7vOTtzCD+WmRIM+rOmG5oplE8YvkBwJ3BdY6xmGu1nOiC5sjoLlSRDvIGFeehKVVh2OKZ0OzYNKwxd13K9mrS4m4S2CFW17Wmn4SaowGPOimm208d5IqMrOBMZI1ORJBRF76IeBOfZjiUIT+4wPn6tjofAZP6T2T7x09tPqOB/VdmtQy+2fh/G0RF815p2CDwXaAeOWIn6exltGAbzMPtG1eFeb2iqD/eleIzKFAVCJbcrYyCqUkGm/9YOLAupKw9P+w/wE09S+rWW/UsUfxEDO/BgYBmW0xLgryW1m/S06bjGi1L7cNSeIWK+0l6IaQRuWOVNncC1jXG9cTqpapov9Hkjw65xLabljXP93SMaZ4Zn1AZvwyEkUizSakGe0QC59jmv0ZAxm36Yndc4oFylqxJWMLjCvYMleyLLLYv4A6ayPig63k4/9GRGpd4tq5Yq7MAyXNAkz0U2hCuaJLGQ+sd7oVRBwR5ohi01cQe9ZZ02POPZ4VvfMIhv+DD4kWaVjl/Mp6YZWpbvmd1AymuzRCul7RrE/aYi34+qkG7tTWthHo8Qpjr2mQ7JYx4cgwKLu6lVEWZR97XKRe5YwvB4WjBwPENjyRQo7hRueMaoJDiRouEkj5gsKM9Q5MKyTDEe1I1AvPgaRB4JWfAybb9RLQ6la1Kd3ZdS5PDDUVRiN7j1WmTznCAMxvoY+SPLHPl26JvGN8mGgcvQ9cnTC1FNNwi9Tmc7MVMfx2rbFLKhOo9tYir6xvj9hYoPTEUb2NLY1YoIZLYfB1NB9qCi2qw2gyYwtNwwtlUk9u19tEis8yFMsqzErHNVbPMtGOsDjQocW3n4iVgrJb0v2cnrJD/LC/lMilJmGEmCXHPSn9DfM5o8H8r21iHXGuxnpa/740IDBrdip8e9cIB7wtMywgMlfnzIYU9pBXatw1tEJJHowpNeILCGGcQZvafbjchEqlAWUm5YxsscZmxbylq03m+YTGlCJmsG77nexiHkLKboCM+YwhboNH4zm1a3GBhoyhNmDPMLhc5tfqHJY188o7l9y57KHNxBcPp2u6ZryzdhMCnXx3SxikYW4qGoSbGQIhrB3QiW+O8ZqmTTwpHveV5gDKh22SZ3qs/vTYirrXAIUb3GVxDaoTbEM/yycfVRh/Cm44N60CfTGpm+c4ghfbK9Lu4UwZ9aq5toBTZuHNYuFC2K66Y9DyifO1E+d23u11p6kiRExwwdco+4pcqQa9y3ShJ03KAhOKEHtyJGTI6qXTibnqOjXaFWDry2jg81uKJ4lPNCinSIGVzlpF3RfMsStNxrhy17rPjjm/mM6c3soivhX/DP9LTXyw+o6Ymtwu4ImslijCV/P0O8g69MCjgvNhl+UslASFBwbpGmTKpcWx9jUX//PnvhNVzysuem9YPCZ1mGGYwsw/09l67x5vY2QJ/i/UEthHFnaA0v/mV4slass2ZZye/KrOAqlX+r8DSobD9ew4xFCZW6pRoyVPGzZSHk80rgFqMByBO04fFI6vz9MmIZg7OSJzF2fDQCrD0tODmTjD4i/2lHUBNvIfmORgitkewLTZI/kMR/cZkH6f2aaLxuGkXoZ7yQ9X+d7L3fwo2pba698JJXgTb9dx6hX9tq2NGEx7RGj+u2rd6lVstK72/enqmhS6uRPW2FLLoDI4XH0FE709FxO7nGCoRWIcWMFUymPFP4sxpbukcrE9wx0rPs7y4r7z+KeBYVgFOSpa4HY9Ca/CVTouXwV28cmGFgn0LUe3HHClYvLfJHXgCL14wUdJUwyDUET8g/IAiGtYHxI3t4YPK5FzucKzx0rlxIT8E39+ZFNaTxjQbKvBjCGS3TGKNWjVbrDLEqIfaeJQnb7Actbj4s1fEqixHCUdHPsQzT+z2PI7SUe2nYtuUSrb2CQ9P1YFTHdA2qtKptYpJkr8LqnRvzZ7qyrPAYqD5acQXuDRyrpecMwzGIGxjhILBPQ8Mw7X3AUq6Jqo7oVPX0+VFbQWhg8mjGciZVKcMiYRiFVgJnojthEqf8SZFiUSY5g3ueIkEHjovazAnhkWrjcFFK/vDMszVZsqQqTLjGwNi6RqjuX9SJMP+//5uiYLsT5VphkT7xJKHJipK5KCMxhKuSHrCFZwdvfdMkvunD4IKt+tHmU3SGJI+GMGF5tFkhR8oK0ybEVrNDm3FMr/s0jmyFotEffqwswJqnr2nO+8ZwHQz5xGQmiiO9JvL5kmaPVFJJ0cvrfhgOcU7reiQpuTb2bzlLcpb1lnz6V3jWlqH8q6N8fjDq0Dz/zTZM41gPjUPH9A49NytsTLiDchLTMDzbqadzbac5MyPT9EZm4AWh0TC+YlgSN1zWtNWMV5UoVNy53N3Q1cnw5J6njCBYnKK3pspLqmL/ho/zQXG6D9I9V2A5JQxVxFNka3LHaAzLT+NPt/d3cJbwLCbLrSiU0KGyUkAdxo82ieB5nqG9tqAZH8L5Sin/K3Tae3xxJKWCha+Ybknw9RJfr51cjNhcyx0exYWKEBywmOV0uV0j8n9/XO9UxFU4u9lSzDo3gcz6nMxpseGsFWBqsTpK9H0/Tn/P5EbIvKhCFAi0YEjGRrqfY+IIE0iHq8XuszJ6TFijaeZn59rlqRGtNM953HQr1+svOUuYSLJCQ6UsXz5L7VG9c+GZrvUStMs3jqiZutMzgwbaYxrmeC1Hlu8FnjUyraMzWsRwDbO1iNAepyJZsd04zZ9Mo0G81pkV0zUDx3FN027KSCoGIPmOJOpUtRr1QdNo1kDbR2mZFFyh8zOWFZOHB55V9RHYQZoeqLswNfJA0erZ0aRUJ2+QBg6xhgjVIw+YEEFQqUpsHEZX2vYrDF4mc9uIHVYGLCwr5nYG8SnQopB8pZDHr2TZBqqepE0uI3QMF8PWYce3pb9u1ujm2CPDGxmW8Q2paTmufVxqWiOMlNtNzlztd1TvN6F7UlSdh1TSlPRtRUlEun6yakjyh6vLc9hZMBVJmWZU1lBk1Q+DeRD+Hm2O+hanHefiu2p4/gGChC1XQwF7d1YD6v1kVZgQ31ax07PmmpG5b1fh1DMsXlMotH3ooEE+1yhYhXCz/iTWdfidoA4t8/q4Do0/PA4gaos2WlCUtWy00asasbisL+oZPW2KNPlfW0zi5wXLiuv4b7Hgb19Ae4TfgfaoAR2uGxwTRDQ2A6vmWt/u4al9e9773QFL+/ZN51eN++hCNHy7Rl+kQajlVBAioWy6J3MQqrjIYooYerB1SKgib4vxG7SzMQxsG+7EF8Q6m0PLdJE9fitZG/M8BGcY2C5MIuV4V7MuseB1kkWoEIfguFZzBcJLuJ83cPWhRog13PLuCLeM5xwvSyhlXUi1uOtkLN/B/Pz+I1RxXa/bhapWw1rxJGFyYay6x1j+XiPRBjljrxkCcEam+Y9ghjrG6Cp1LOdI9t9yXCcMnKO61SOm4dg+sY9iHbEGc2Q43WgkzyNedZq+H9RPdmqq0W0MvYC4L3Q6lu/vP6LfaTou6cXJabwb0fg58EznCFzPcoln+0FIzGNPfQksM3xxlY5NvqV0vND3jky6Era312R96ycwzf0H9GvNfcMnVuuyAfrrlo58w3a7BLIMw9ZPIBKpWWNHa1qOIpBlHSWQOzJN2wi8F1YZIFy6D7QPA7UvnmeETm1w2XYQjh+QeSuyB57jN3ac/j4rNN0qImAFfpOzbm8ZW9me7b1APT80PPJ8rFOnwf2+adh0Gp7pNhGIDt3L0LPco3ztjgx3ZBhHn1rbtt9D/parKm/ujFoVyRjsWLEx21FmeNUpcHzLCcab7Xpt2YZtOAZG64+s2yJWEFjIB5XsD8Ke7A/Cee93v5YmCKf9ho56CMKbzq/j6iEIa/Wws02lHjZM7t6r+0bWLEOSXJ3ffSLvYXA1vyHWKYQhWUix47LMoRk2hJv7O5gmInocwlIkguDv86eIY5REq2ybYK0qg6vP5zC4tUxyeX5LDPfAeHr/LDl9FCVeikXXXMhHjDBWwTJdN88UatP03lrmO4TxxXm0KYui8fYq7wc9oXfwo9hk6Im9gSlWxWQVOKfqfc/TUlIVQzRO4UeYiwTOdyJ5B99tYL9WGbF5cEOFaRj6VBm2G+6RII3P4hmWbXvos/R6QjymI9OwXKffZdiGHxiGaTQnyvDHZxeG6dumG5h1oSaTO/JIti0+0I0t1lBGI8fwo2JDzEPr6MON+EKmdSFAu8Lg8uZ6vlieW+P//fH65t6C6+ZhaJAEDS6ATAoEl6petBr3PGMd8MwNb5Ee2eRWlQeiYfAOPvU7FY0jkVQVD+/grsQ4cRR1Btp6FhWeegczukMLoNVvdvqXoswpxBTmoqBHpqkX86/kqgOpa5nBXmea5tj0XdRfYTDyDcMJjwV9bWKYjh0Q+1inSQwj8H1iHBN6NrFDy7Ca+q095yhQQ+NjH3KU9k7QcZtUAIELnrGUbmvnelku+TnevJXzbF0mVMJnIeJVKZ9BO9/1c4APkjndbjGKo+JcM3CKDZkLBVyZi7hMWIvVvANWuxM5Ri1bFPY6jPC5FdnFXpQqd8slOXsHP4uy3WOdtmK27+CnknamdTrT/hvwzT7qX0OVar6Reb5CWGIQvGxKKbDiMaZxiGEGvkG+dtz3Bgry0JC66urzgMai7S/hw+ia3Akuz+izcv7Uv4h+uc6KKU0sYzzHazSYZYyXV6oB5vyJxWSGYMfmcWhd7NfUgVbR0WWB6cTmSoYN5VmOXGNprgn6/swd4+k+cVOxRb2cfTjyHVwxWoisN7BebmegWPfZrP6Y1qgl40n3ve5p+7veAV4T+gh3NM3ZMw4wwt6AP8d4PCsimqgwYlTKHcvHB0xl+uO72bSyVA3T81qXwFQdxqjlfLRaveBYqxu2WpeGYSP60zLUH16DmWvd1ihrUpNVxSqd/gNG6j6tv6t9e9y+c6r6Wld1FbrAVIpIlnmhZmsVADY1gRLB9ypQvx8KCievxBOynmmQC5HULKhCMtNPcImW1QDNPGcI6jYqDE/9zT4QX+oGNZbSTNlBHlpJ+XO0Eepip0f6DksvMBfcYUIDh92IRlQtJI9Yr78lq2KV48yoFD3Oq+LfmKvEa6GShEePPZG3jLjCBf+LJZ62iSwrCB3X/MM3gw1//5qxb1bmN0U1bX6pmttMVBnuljLcIwXlT5lkV0LOnjOKt0egHKrbMfOZbDeULGmByHa0xT/cwURdnvEGfvrNtGBeNhfEVTaX9aLNJdZ53JVVzhAa86uUDIM0slzlj8+H1pnq/qeT2PpWiYxjkJfum/It/4jJU3vSITp0Fen2VCAbIUm8p0O7r00hJR+etlTORI6FF/UlIIjbrO/eXkzuTBiwxeTuFN40odj/mF6DfkhlF1iWa1taJ/6iGkXTouKhPFgIyfMvNOP5pkekyY9Xl+/gojza/C+lXCcGglj3kWF5RwMkrnLam2pd3GUS6x1jrX3WPf3912YnL0RWYoJQznjOfis5GgK8TNH23PfBpRAxrv29LPNHmkBBS1gwmdb+zRuNOsBCeJ7jJUjHCeQfEOhSZF9pwr6SD1J8jfoSFcXlHdv+exylUNuHpumF3j62sd8kEvd3sNPd219t14nNeRaLNU2ftW+55Nk6YaTOpH64AiwnKGSZIsxLZDX1MAZskbp8AK5jdVdb2pNq5qF+fBSlLGjGRdF3G6csSQ7t+5Y4W/JkR3v6rAHp1FqPZ1nv8R8Rlt2oVl3X8D0C8686Wa0wmT8yTPvFO/jMfYT3CMDHtFyvI09Nw7ArD8K0bZO8PHG7xkFsCKs4oHERe1yhixsiOuc5OoAZy6tAxEKKlVJnCqC2xBtHF9MJVOPwtm6KhlZ95+hU7GrJWbGJ3WKTtj3/M12xpEejs/lUGziIZbG8t1js1kkx/Lkj2oGc62Br4DnVQfMt7cB3qPjCqKqSIKIk3e9Ts6WH26d29bctjdOLWC7zZH9h7W/bSZzCnbqYGrFRkWQsg4vZ3RDOxBNYcMmUPfmsLjmZwRV7otqqXS5voJqntb0HKcOLhK1FVojuadIGpMYKWbYxME/f8mf6YDivvs99JBu+4+CsHBuj91htGnmIJcnzpHP775HtrGw4nXneX7y6h1Fe8wgfPn4hrF3lYqf38+kQzp+wEPf6eno3KE5x8z8M3p/Ccj4leK0Mg5u7exikoU1yy8bNIJFYSUoJ55Hs02AqypxjTfUSr/5XpJyVcoXx07ZM2pPE9d8GrkcCz3l1cvTjD6bpV2xvfyNKoUdVaI5jN9qq79bh8Jf2vSmtmNIt9leVU636V1U3UfWqMoaER2T5yL4MdXEE0RfQfbq+GMLH2TVcCRV8wv38ibMk1qKmQxQ9Gckf2Rc8n98qrGlBCNhvZVX4yLN8q0qZV88qbhkfKpSWJ4Y391reW/wvfwYK4x6JLVqX5TYvJKMpIBZ4rACz+ytZ4OwncjsltzNQdfAYrz39a9ST/Y17mz3LIl67HKLeuqZKqk86fdpc/R8mcZbqfViIhEr+tS602YegL1RR8rzervY4GODzaI7rUzcfsG1++p/EhI/Zg0hiFpPlxRKus/pSgL38/A5i9sqXK9jZkqFv3os9XtrwBu5pQWU5PqMF5Ukistr8mJ+dv1Kiui/67Erdj399pGuzATR28Q3M8OtwL+4WqYrYtt391p1HSKEV++pL0ZQeqqsDMKbHC7Kg0SP6Rmef7+EN3NHF9cyCcymFJPciYXhDDFyfzfZ1i9VRnON/psS+kxDd2Y+T5b5nEnrIFcsNfXzu6a9XIoXdJcWKCxrvxrsVXRt+k3r1/bHpun7geZ7lmlgu0pACd5Rsml3h1Z7qjt5WawGY5yLiqoACr/FtbmC6oEmublvEvdyPgc4g3D22LRN1CBYfZnhf9r0sGZzRBC+d6KCrOzP+PnXqWn2WF6Vcc1aVDi1pgiJPY0vvyq88eqTq1ysRwPnWWbDNl7LcpmuFexijaY5XcjfyDUQjVjJsv4dEtPeQPLT2pTPuBXroaxuos97MSrGXPJcT5/IKZh8/wM5SF4hlOVoRb6r7dwjexqPu6xcJj57/mMjqzZ2zlCe0KLi6a1C/R92jYU/hw+zuBu8CZljFUYNRFzSLeYFkct7BDf1SUdBUMSUblQta8vr++BctBeXAPGFwDsdhIM+wAk20fYWebdn2OP9CLMd2gy70pX7UHilvxTza2Zr3pU67NjwUDUhcio4d2KfML7/88n/+Pw==';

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
