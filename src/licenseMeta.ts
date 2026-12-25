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
  | V330DatasetId;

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

const FORBIDDEN_LICENSE_RE =
  /(?:\bCC[\s-]+BY[\s-]+NC\b|\bCC[\s-]+BY[\s-]+NC\d|\bCC[\s-]+BY[\s-]+SA\b|\bCC[\s-]+BY[\s-]+SA\d|\bBY[\s-]+SA\b|\bNC[\s-]+(?:SA|ND)\b|\b(?:A|L)?GPL(?:[-.\s]?v?\d|\b)|\b(?:MPL|EPL|EUPL|SSPL|BSL)(?:[-.\s]?v?\d|\b)|\bODbL\b|\bUNLICENSED\b|\bALL[\s-]+RIGHTS[\s-]+RESERVED\b|\bPROPRIETARY\b|\bNON[\s-]?COMMERCIAL\b)/i;
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const VALID_HTTPS_URL_RE =
  /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?::\d{1,5})?(?:\/[^\s]*)?$/;

export function isCommercialSafeSpdx(spdx: string): spdx is CommercialSafeSpdxId {
  return typeof spdx === 'string' && spdx.length > 0 && !FORBIDDEN_LICENSE_RE.test(spdx) && COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(spdx);
}

export function isForbiddenLicenseSpdx(spdx: string): boolean {
  return typeof spdx !== 'string' || FORBIDDEN_LICENSE_RE.test(spdx);
}

export function validateDatasetLicenseMeta(meta: DatasetLicenseMeta): readonly string[] {
  const issues: string[] = [];
  if (!meta || typeof meta !== 'object') return ['Metadata record must be an object'];
  if (!meta.datasetId) issues.push('Missing datasetId');
  if (!meta.title || meta.title.trim().length === 0) issues.push(`${meta.datasetId}: missing title`);
  if (!isCommercialSafeSpdx(meta.spdx)) issues.push(`${meta.datasetId}: SPDX "${String(meta.spdx)}" is not in the commercial-safe allowlist`);
  if (meta.commercialSafe !== true) issues.push(`${meta.datasetId}: commercialSafe must be true`);
  if (!meta.attribution || meta.attribution.trim().length < 10) issues.push(`${meta.datasetId}: attribution must be a non-empty attribution string`);
  if (typeof meta.sourceUrl !== 'string' || !VALID_HTTPS_URL_RE.test(meta.sourceUrl)) issues.push(`${meta.datasetId}: sourceUrl must be a valid HTTPS URL`);
  if (!meta.version || meta.version.trim().length === 0) issues.push(`${meta.datasetId}: missing version`);
  if (!Array.isArray(meta.primaryDois)) {
    issues.push(`${meta.datasetId}: primaryDois must be an array`);
  } else {
    const req = (CANONICAL_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (STUDIO_12_13_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (STUDIO_14_DATASET_IDS as readonly string[]).includes(meta.datasetId);
    if (req && meta.primaryDois.length === 0) issues.push(`${meta.datasetId}: canonical dataset must include at least one verified DOI`);
    for (let i = 0; i < meta.primaryDois.length; i++) {
      if (!VALID_DOI_RE.test(meta.primaryDois[i])) issues.push(`${meta.datasetId}: malformed primary DOI "${meta.primaryDois[i]}"`);
      else if (PREPRINT_DOI_RE.test(meta.primaryDois[i])) issues.push(`${meta.datasetId}: unrefereed preprint DOI forbidden "${meta.primaryDois[i]}"`);
    }
  }
  return issues;
}

export function assertCommercialSafeLicenseMeta(meta: DatasetLicenseMeta): void {
  const issues = validateDatasetLicenseMeta(meta);
  if (issues.length > 0) throw new RangeError(`Invalid DatasetLicenseMeta: ${issues.join('; ')}`);
}

const LICENSE_META_MAX_INFLATED_BYTES = 32768 as const;
const LICENSE_META_Z64 = 'zX1tc9s21+ZfOeMPGXkrSHyRKDLZe3ZkSX5pLEcrucmTdrr3QCQsoSYBFSQVKzv7z/bb/rGdA5AUKclJmrrt/SkWAIIgzoWD83IB+d9n4dnrX345i2hGU5alZ+2zkVQMrmK5pLHThzl7YIqJkMG4aAJURDCVEYthppguafVtG4Yi5ExkbbADS9cr0Qa3XzY6P2ufDTc0XDPidKyz9pncMEHWeUIFWTHBMh6mhIkVFwxaI5rATZKwVLKMtWH/HHzi2Rru3t3fjCbnEOaKZlys4JqqLVURzBkP13BLlzAcjuew9bzOxobWaGQRu2Odm6EP307G7+6GC3Ll9GGTL2MeQiilirigGYNU0E26lnou1lm2SV93u5HkHalWXdvqDALb6o7f33UvL2/Gow9n7TOn08cP+uXsZK1tdWzL9btpz+4HA2I5PWK5lmuTQa1S0CxXzO659uDs1/YvZ51uTSCdbsgzmnEpzK+ECv7A0kz/+CRVHC1CuWGmck03sVwpmW/M7xWLEpqFa/3jUchP4gorZ1wILla6NOYhEykjCctovWCKv3/F4bCnjImIRSOpNjn2O2crLgWNYbGmKmLRHi+vGjM/KR4E8yS07B7ML0fEDvo23DL6YDpI22Db7WDgw0iupTJgGY3IxUfS01gZxjETJcJgfDeEOUtlrkIGLXzfeSXqIyS0oZL+DzCTKeORFDCSSZILnu1gqMI13zJoTWc3ZPJ+CLeMbz7zFT5XDACf3DCmiGJbzj6xCBzLsYhjOZ7BT7pmEaRZHnFWR82nT586m+KNhEaCagy9DGKw0veI5bjE8nyvT6wCOEey6nRD/aeZaV2Q4p+TXMkNO/w9kpsNUxdKis9HdTdKiuHqqHjKV0rD86iCRZxtaXxUrpXDvnTKBG3+KiTdLDx8bCHzbD1MOT1RdNRBVXPYy4SmWbOTsuSoj7Li5EDYUT+LfLmga6qoGD4oHtZqjn4nDAtSs9qSLBL0gqYs5kLjaUozpnC1JRlCv1wGF7niNE7hVaFtoVqV1cPQsq32oO/DbLhYVA/8AL1e+cxMyQces2LF6YXyR9ab7pcW7RKeyXAtRYSvgb0mgpDGcVpTwxvKFYuMLt8voOYSU+XHmI9eFp8ED4r9njN840sqaMvprvMk7zhW4Nhloe11f+s8pHyVph3HsvsdK+jY/X6x0LSYyLImp6Ls4rjICHaj2JqnmVQ8HGYx1YqURlyGVC2lIGOasQi3y7KR1k2UyWJ7BP2Q0ZjQ6vctCzIJtmVZcDGatMGDBWpuVKZt1/H+vC59EcWp9+gj6dam4oTi/Pu329p4CC1kc6KURCyUEXumUq9lI2qV8mjytImlYgrnP2ZUkLmUCVzNR2t3ALcypDGo9GYMZTt4BXdSkFHMBcfKYRzLTzFPMxjRjMZyBS076MHiboYiHlgwfndzbFaZVyl8FRVCFoYD0DxbS1x0XMB3WV7nEHJta+GbR0qmqWIPZMsUf+BH4sWRtWEiUpYs4+KT2waqV0zIhKUwW9OUgdvWNtlKyGQ4riFgxbN1vuyEMumOaMKUFNWgus8P/wAddVn33cA9tX1axHEtn5Q4QLkRthecKZkcFlRNCpkfl2e70iJrlHeFFCQsJHzU/50Uo8O604/WsbZZ72KZKcaGecQziaOc3tyTW2PFRTDD+nvFGNiDjgtqNF/AtKGqL2j4uJSCteED46t1lhqpXKMGv1JsAy7cCDT453lsdqSb+7P2Gc7+hner9xMVqpTYA8joyryrNb25h2IgbRjJzU5h/9AKz9GGcuBGpBnP8oyBfEBoaD032fCIJVzGcrVrA1oRuBx+EnzLVIqqRz7AjRDpUuXh4/kb2FIB77ZMwCt4S3cpU+BYVlArR+X9Bhb4wWumFLAMaNzBEbinMffclyGCBh23ji/bHQyC79pGiurA7QqquqtHGjl+r9RH1ZtpJdRa6fBUYdm0hsnDBxZ71OAquqApT2dUL5x3uKp0AaQJVdkmpNCF2fBuAm//5XQ6Th8WGV3yGAWg/SiyuJvBZSylgpEUaUaFdlf+vJN3DjzZxCxhQiscPQZ84+TmanK3eHd5vx+h7n+pR71R8jcWoraDhGVrGWn8vLhOsX2vm9qu1Q+I5fSJ5fYCm3wuhOkO7O5vMkdjrbNZMdGxLMeyA6u+96xsv1eqm/3wycaIwZTtBaNl9aBo0jCzL+fD6YTc8ozBmCsW4gY7THdJwjLcUReZykNUexEZSRqzNMStvuoAJmnGE2oA9OLiSvcvD/cvp/vRJdU4anKC1mKtV/Cd3LJkqRiuTu8NTKkK87S2Yu3zv2SbSHt2z0N7wSODnu0ExDEyG/T7vS675Q+s49mBUwpOS4QkDc/nQEpacil7uuA0ZdFUmqWjzflQSbj89+L+f32EbWr+SjKY0UzxGO0CXGJdmDZ+/yT4hiomMhpD2RkMBY13n9lfIscPjCsykuEjU2uaQBeu8yiVQg8X8tpoUvZElvojISkHxkURNnp5YQV+V6WbZcexnH7H8u1KkdqDLlujinU8VMU979R+3yOW37MCUq90Ld8v5Lr/FpLsJabLD+SoxaujL1dMnrXP7tDOoDFMqMrWYL/uWwnuvKneu25Rfc1kvFuhLfYKLrhcMblSdLPmIVxQpThTMKXpY9rww77Y6XsWZlKl0JqZ+NVYJpQL6FYBjzaMWZxR8jNf/UxX8J4qLjIIZbJRLE2/ZgseBDKEGQrDkWBwSsvxrH3W79gd56z9i5m/2oR0usUj77ZMxXRXeLdsI8P1mInUTO31x/EE3I4L14UtjV+LTWAmN3ls9ETRHK4Uj9IDd+ZUBxiqRMcMDYVsXUYzYSK2XEmBAIfW25hxAVcyjtgn/ttjoWHa8FOmWLjO6uZGF2YXt3W35rSr0reDXpelaUQCEjgD4ljaYHAre+FkgyJqU58VPU801k5/xrdFvGSitFey4AlOC4swzmrBaAKvtKrEv+5lRmMyZymPtG/HkgpjI5lsZMozjAl4Dm7lGU8zPVsL7fy9UID2HD5pExI1yN61V1UUOTROKXquRehVaBnTGNBKzE14+ac7iGqDVyyUJnb1orrk0Hs0ojg98Vom6wpil3yVK5aW8U3EZOHnXtJE5mkdjUXbMoCug6A6yP4DuH0XbunnXdnmpWRQuGpNp4zWXP7C59aTvf8qWPJyzjHwwjKKK/2vnvbTXpnn+6TUykfzbkLdz0pDCytTlGdp4Tqftc8ajveUh0pSpegOhjdTQFMrhlbgnrfho7ZrixLHPze+0IijcO91nzV/3LdeTGQFfh6UTMB3fviqj331YbjQQ2NbGed6DakdrNC95mGqXfD/AIf6UApFyaiR0dBFU1qlLDBCYPwXqlKmcPX92j5LdKYq8Xrv1it2KVVCs5GMWHjWPvuZKUnGbIPiF+EOOnK9YrC14YLrWTExM/MM6IfasNiJEBbXQ+L0PXhv5li14RXciIytFCr+6T7T8tKpq2qEm1wxcr/bsEWo+CaDpRmx9uHgwYwYpRxLGmlD729ciwcBtMJnWa9YPQ6Gv8fNnyRUu00mq9+j/c/E65FGAivxetOD3+Qg3+X1RocFpJoO/fO28cs4wGn38D1l+VH3ZUXRqYnCe717RcPH4YjGfKnX5pWDtubU68EHumUwhB/MHxegW8IQ7lhG7tgn2D8DTn+8z47NpIxZVCS9oOW2LSco47RtGLRdT0da+JZHOY2PQrffmub8crz2C3kt+fDAQ4wIhfsPwCzp8f6NPkyaguMPoNJPqHJq3cPGfG0kEy6oCNn53xjifTY/VhN3hlIjlKycPjFj7f63fVImxaan2zQAclHO9VBEM8UTqnaj8GJXIMUg46Ip+ddGbl8SU7sIlGJKybast2CM/Lax9vom+bif6uLFsKhi6XXcfGf0/pkx1BHUPo1As2dqLUTDkCFQTgx6Uwy6MkYMplzX+z5MfVO+tYEOOyD2IHCr+E1ZVwZ3nIFtkafnkLPUQZsCFjp9/hx+TrZsomhII4VW4Rc1zAXUwnT1mX8FN1eLuY6wX8Hdx6tRuaNFVdavFI6xPQs8clH1bKDZzAOeUDjfkz2qxlZF//UQXcdyYM1XaxLKLVN0xeDD1QI2xvTaYyld881GDxYdG3huSs2emUIuIqZqMDNbaYWYv0sJ6bBvyOIYIxJOx/I7ltX7i6E0oSreGa+lyv8jmsY6ho7aXLcok7/G0W7ZZSrR76NDeX6Yd5w8bahI0RFv2a5XbXZdsH3/UME9l3R82X2q8RW0OdpSm2hza+p5iJcti5mC33NMxmfN2MbLYEDHDlGb2G5/QIJv2msYfsS/E/0RhbS/BRcnHvvyfvUtD3z9PSXEavnpChcFyuqp69Z/B7fITJ/DT8gpgRmNmYx5tsZtbMrS6u9XcFdW1LE2sHt1rLXdfwpt9WR13YkubSGDNMeDtVT8sxSY//pn09lfBl7te/4A7o6f+jLsvqH9V9+i/b5U+33FxM9otsalrjNNhSwmuaIppwLKSm19/CylkFp9JUyttPFqCBQtu+3aLiweWcwyKdI2uIO2xuoMtWDJWjoE1YI/SkXb8IHHMVNpzLZlVkJHaRl4PbflWwP3/LVt2TaxLTuA1o95rG2fml0FDxzDXfvomI4zSgFSxLvzdhUJCPeZ/K8k7WtxhNOwa5rEfWIFduAQ/0umUa1VERczs002NQlUpXuxaD2BI7ylYpXTFZuITMkN2sM3qTQBXbJNyUiKjIaZTvqSsm2VudLRWv2cluX431e3OgX9BK1hzFeiZA9dxTLLMIEE/U7vUGJXij48tGHOxYqJNvxMH9dUPco2LDIp2CMXqzYs1jzhn/M2XPDwkcXGcL2gasmZ4m2Y3Q0XYDtuy/bPoTWlOx1rbVBc6mSmxnB0Vx+Gtwt4J2ITG9g/9eclOnC7G0HTjtN3vIHn2DqX3RTnySYYiHZ8u/uZCRnJjm35Vs/tD45rBq7f77tuIX4cIokLORFWCdXUHArboGAt02woQobrOW3SYMZ8E0sewTDPZCoTGsOchTLB6IcO+S9yteVbGqOT3HcHEE4Ne3eRb5giV9gzzFjEV8hrmJShjeeYMA9cpRnZKC5CvolZCrWAS0KzNUuoiYVXGTAzim+XUhlyvc15yuKY68He0gcpImhR9V98+9rpW17H7g+83tZuw4+50IrBfNZoTYXm9wTBMwLv+f2+1dU9dfY9HYlcW52ZTo8h08DBDHSxVThu0KV007UtJwj6fafvlaLF2SS0JqiibC87QzTBDTziLBuJrVnOQxVew4UUjIxkHFNUvbOyEaZbWIzE5Abw8WuLfMxw+tGur/jR3Xvc4H/Tea1jL7Z8X5Xd2XfbBp5KtAM7LMf9exGuGQbzMO9G9eJerWliFveVfAzzBBVCobcLYyAsmFL24LXrOw5KVx2v9h/gI48T+rnU/QtUfyED1/eg5VhOr6bAX0prV4lpu9e3ntXax632gIj40nghtuX3gyJj2vP7rtUtJ86kU237mTqvY7klo8V2vG5qvrtDI2F5VmnwVgghoYZIrQQxY6hx9XVe8iAjNno3npQMoFSnq2KWMbjGuYMFeyKLDQv5A6ay3mk53o3eHeiMYnt3nFKrsCPLcEbjNJWiDdc0jiOpzI+3Um8FGXugAktK4bYOhnVeYcZzg9cDyyIDawCtH6ko9vjZdGTbgeMMPLsZSHlpSNSS2X2L9L+4ke9bFRy3+qTV2I4nBFMse2FC8pgBx6DAbD5yCsHMyrraQZE5ixkuTwdaPc8yLDJNhzuHWy4YVQQ70jIcpiFTGeUmJ7vIE4wHNSMQz74GOUdSZTxP6m/Ug0PtGhdr97nkOPxwko/YDG69lNi8nh/4XbOMBh3H7gzcYGBbXxQbBi6D/oA8PRPV7PuB16isJ2bK5VhMm+Y0FOuxLkwt3wi/P9PxgZGsU1oqu1oLgYz37WAkyZ5OVJrVtl8FhhZrxjZaxAN3Hy2Sq7QNQyFyzDoXx2y+RGB9oGGGbQsPP5YrvUnvD+sYFJmdS+1IliuBkSRIDZK+Y/8e03h3rNtri9zsYD/r/fqwXWBB605uTbtnFvCB8nSs4GgTP93kuCZ3fLfcw2tCJKFsEpOeEbChGUSC3tPNWgqZ4MobKrVmgucpjNkmV6VqvV8zldCYDFcM3nIzjW1IWUTRER4zzS0wafyqN7PdYmCgOpgwZphfyExu8xONHw/VM5rbd+wpT6Hf8s9fb1Z05QxsaA3z1am9WEcjM/mQlaKYKRl2YN6BBf57gVuy7WDLtzzNMAZUumzDua4bHHSIoy14CGE5xhdQ2oExxAV+Wbf4qGNi0+lGB6Qn2+nYg94xe/TJ9ZqMU6R9ml3dRiuwcuPw1EJWk7gp2mNA+9yx9rlLc7/cpYdxTEzMsEfukbFUGHKV+1ZogoYb1IZe4MGdjPBkgj61cDGaoKNdsFaOvLaGD9W6priU00zJpI0ZXO2kXdN0w2K03EuHTTwW+PhiPmN0O75savhn/DPT7c3iHe70xNVhdyTNiAhjyd8OiDfwmSkJk2wt8JNyBlKBJnLLJGFK59oOORbl9++zF16Fkuc9N7M/aGaWY9l+x7H6X3PpKm9ubwMcSvywUY1b3GhaEot/bZ+tNHRWTOR8nouM61T+nebT4Gb70w2MWRhTZUqKJm0dP1tkUu2WEqcYDUAeow2PS9Lk7xchEwwuch5HWPGT5eOp04yTC8XoI+LPOIJGeDPFtzREao1in2gc/4Ek/rPDPErvl0LjZVEnRD/jmaz/y2TvBxoNlVee89ILz3kRaDN/pyH6tbWCLY15REveuCnbmFmqlSzN/Kb1niq51ArZ00aqrNkw1HwME7WzeyZup1Z49qB2hGLMMqYSLjT/rGSV7nnKBGeMHFj286vC+w9DLsIMsEuyMCfBGNQ6f86UqDn8xRtbduC75xAevLhhBeuXZukjz4BFK0YyuowZpIaCJ9UfUATt0sD4kT08MLU7iB1ONRM61S6kp4mbe/OiaFL5Ri1tXrThguZJhFGraldrNHEKJfaWxTFb7xvNbt8t9PLKsw4SUdHPcSzb+5rHETjavbRc1+kTs3v5x6brUauG6eoXaVXXxiTJfgsrZ67Ld3TpOMEpOn245JrW6/ec2j5nWT2L9H0raPnueWBZtrsPWKoV0eciGud5DvForCA0MHk4ZilT+hDDLGYYhdYKZ2gqYRgl/EmLYpbHKYN7nqBAW70+7ma9AB6pMQ5nueIPOy5WZMHi4kjCDQbGVsi7NYTW8kWNCPP/+78JKra5zFeai/SexzGNl5RMZR7KNlzn9AgWnuu/Htg2GdgDaF2y5WG0+RydIcXDNgxZGq6XiEhVcNqk3Bg41IFje82nsWUtFI3+8GNhAZaYvqEpPzSGy2DIe6aEzE7U2ojzBRWPVFFF0ctrfhg26Z2XJ5GU4sbYv+MsTpk4GPL5X+FZO5b2r07i/KjVsXn+u2vZ1qkaGgU92zv23JygMuGODpLYluW5vbK7vtur1kzHtr2O7Xt+YFXA14AlUYWyqqwEXnE4oUDnYntLl2fts3ueMII0cYremj5YUhzzr3CctrLzfZBuV5DltDLUEU8pVmTOaASL9933d/dzuIi5iMhiIzOtdKgqNqAG8MN1LHmaCrTXZlTwNkyWevO/Rqf9ABcnUip45BXTLTG+XuHrjZOLEZsbtcWlONMRgiOIOb0m2g0X/+vtDlZFVISzqynFrHMVyCzXyZRma85qAaYa1FGj7+ux+3um1lKlWRGiQKIFQzFW2n2CiSNMIB2PFqsv8vAxZtVOM72YGJenZLTSNOVRVa1dr79kLWEiyQksnbJ8fi3VWx2sC8/uO89RuwbWiW2mrPRsv6L22JbdXamOM/B8z+nYzskeHWL1Lbs2iMDtJjJesm03SZ9sq2K8lpkVu2/7vV7ftt3qAEkBAJJuSaxXVa3QLDTDZvWNfZTkccY1O18wkQ0fHrgojglhBalqoKzC1MgDRatnS+Ncr7xW4veI00aqHnnAhAiSSnVi4zi6UrdfofW8mOtGbLswYGFRgLvXis6BZpniS808fiHL1tcnSerisoKe1cewddDwbelv6xW6OW7H8jqWY31Bazq9vntaazodjJS7Vc5cz3dYzjehe1EUlcdSMpIcuFqSyHR975SU5HfXVxPYOjCScZ4Iqkoqsq6H1tQPviabk77FecO5+KbTO39CIEHN1dDE3q1TkXrfOwUnZODq2OlFdcHIdOAW4dQLPEajWWj70EHFfC5ZsJrh5nwn17X9jaQOo/MOeR2Gf3iaQFRXbTSjqGtZZ21G1WFRXl7R03laZ0n8PzaYxE8zJrKb6F+R5K+fYXsE38D2KAkd/b5/ShHRyPadErUD94BPPXCnB78bZOmBe9v4VfI+mhSNgVuyLxI/MHrKD1BQLt2L2Q8MO9EdgVFWDQHXoF9K2um1bTyzVPBmujBw20GvV6c8Qxd6jlNdbfBSiHgFU46XIeSqBEdxxr3n2IfHZCo04EGKik4WmoAEBn8yuf/GsPzGgny43EFjGXdeYiG6f44j1DA+l0nPqc4fJ35wgB4/mB78PmTj+8HosKABMD+4bfw6DTA/KAG2dW0NsDVT27f6roIVE/po4GT+nryF1vX0ljjnEARkpuSWqzyFqlkbbu/nMIpl+NiGhYwlwd+Tp5Cjn2VE7BI87cbg+sMEWneOTa4md8TqH6nftzvF6aPMESx0xaV6xBhF4W6bM7dM875s77Vjv0EiUJSG6zzLKnuxsJ/QlnoDP8q1QFvuFYyQVy+K9H5R+5YnuaI6CmGdw48wlTFMtjJ+A9+8RZ+/ELjso9PttmUZk8xy+8E+l1xZPZ7luK6HVs9BTYCuSMe2nH7vsMpyrYFvWbZVmWvWoHtxadkD1+77dnnUi6kteSSbGg5MYQ0aetvhGMDQMMRMlvFfbuUnMiqpxHWO8tXtzXS2mDjd//nTze29AzfVw1DlIqvMIhlmSE/Ttahl9phxjjBzy2uiR5jc6QNGqHbewPvDSi3jUMYFZ/oNzHOMNIVho6FretEO7hsY0y2qn1q93ahfyDylEFGYyoye6KYczD+JqgZDoU+8gWP7ldVu23bXHvTR/g/8zsCyesGpsJFLLLvn+sQ9VWkTy/IHA2KdYOU6LnEDx3KqEyB75Oi0aGWlHyPK2De4tQ2LFOMlFyyhm9I8X+QLPsFbe1IuVnlMFXyQMlrmalfsiOVzgA+SKd1s0A/UnvIYetmaTKVOfU9llMesBjXvCGpzmWLcoyZhrwGED7XYENaiVpkvFuTiDfws83qNc16L+ryBjzltdNtrdPsfgJt93LAkO5S4UWm6RGKT7z/vAWi60ynQ9Ihl+wOLfG44AFUy+aESdVF1iAHDZtlf4IX+udpKri7oTpuP+l/Mn9+IbERjx+pO8Qg+c6zu4loXwJQ/sYiMkS5VPQ61S8Gqk2RFfGWRYUKiOtS9plykiBrHoMY/tJnmjCf70G8Bi3I4+4DGG7hmNJPioGE53EZDuTqEWfkxtVYLxuPme/vn9e96A3jF4CPMaZKyHTawgoMG3wc8LrKQxjoQEeZqy9LuEajsQXc+HhWpUcv2vNoFEkWF1enZp0o9/1RpP6iVLizLRf6YY+k/vIp1U7vpTZWiJssCKo36IyA1nzbfVb95al850nW1a34yc0RNyVDlaaZ7qx0hqk4VKaTv6lDfvilopq1WTwg92yKXMi4hqJ260Xu4QsuqhWZerw36Jht0cP/lHqkvffsSS6jQdpCHVlK6C9dSXwrzSN8geRuzSQ0QWtjsVlaqaqZ4yA7qa7oq0lkSQZU8QF4RQcNsB14pE8c8fDxQeYuQa2bhP6zxjE3kOH7Q69t/+Fah9tevKPri2d6Kll/HS1FcB1FhuDvacA81GThhil1LNd4JiufPUQ+V5Zg7iTdrShY0Q24s2uLv5jDUx+9fwcffbQemeXW5VGFzOc/aXHKVRk1d1WtDZX7lir2BmVT5Mn3cHVtnuvpvF7HzJZJ9zyLP3VUzcAYnTJ7iST9wHFIGAvZSIGupSLSXQ72uLiGtH542VI1litTt8hoBZH6V9/bOhnMbWmw2nJ/DqyqY81+jGzAP6fgkE6mxpU3qICzz8DUpHuuDmVQ8/UQFT9cHQhr+eH31Bi7zk8X/qOTqsUfNlu1YjncqMImVvdp5P5xlEpkZY7V5NjWH82/MTp5JkWOKQY15yn7PORoCPE/Q9tzXwZWUEY79rcrTRxpDRnOYMZWU/s0rk7fEo7Q8xWtUTgtocCSgKyk+05h9Ju+U/BwealRUl3O2+c9YSoGxD23bC7xqQdQmkESHM9ioPphfY9fJ9UREckWTnfEtF1ysYkbKXMy7a0BCcqbyBIkiUpTSwwPaDikJyHAT6XuekgOtZh/vj48yVxkVXGaHbuOIxfGxfV9TZwseb+nBflal+ctdjwtx8PiPSOystlbDjP4WhflXrazysGwfSbKW7T57f5ftV17ACYqA7fS9hj61LcstPAjbdW3yfMd1lrRcE1YgoHIRD1Bh6NEhnfIUHUDB0iIQMVNyqbczTXFZ4G2Fs9EQinZ40y9FQ6u8r3Akt6XmLGDi1mBSt+d/pksWH8joYjoyBg5mwx3vNR6XqUW+v3eJNkir2qJwfK9XLLSBYxz4hhSfaVVwkUNKkv08VVN6PH16Vn/f0Ci5jNQijfeXXf6+GUYJzPWltsiuCBVjAi7H8zZcyCdw4Ippe3Knr0kYwzV7osaqXSxuoeinNr1HSYfLmK2kyGRzNRkD0rANHNdq2eev+Y4+WL0Xn+dDLgy+42itnGpj5lhPGnmIFEnTuHFz6InpLGw4k7vaX9q4J2Ld8BAfPn2ZpFsE+0f301EbJk94lO/mZjRvZec4+e9ab89hMR0RvJiCwe38HlpJ4JLUcXEySCiXilLCeagOZTCSecrxVOYCrw3Xohznaonx07pO2oukP3jt9z3ie70XF8dh/MG2BwXs3S9EKUyrIh986jZM/d0mHP7cvFfk7BHdYH1x9qJ2gk4zr4taTYSOeUgWj+xT29CribnC6v3NZRt+Gt/AtdTBJ5zPj5zFkVE1DaGYzkj6yD7h+vwSNb+WhGS/58XRKS7SjT4MudzpuGV0vKHUPDG89dPxXuN/F9LSLNlQbtC6zDdpphhNANmEXU2521/qABcfyd2I3I1Bn6TFeO35X7M9uV+489VzHOLVCdXl1FXnLA5F9+uvv/6f/w8=';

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
}

const fr = Object.freeze;
const thawEntry = (t: RawMetaTuple): DatasetLicenseMeta => fr({
  datasetId: t[0], title: t[1], spdx: t[2], commercialSafe: true,
  attribution: t[3], sourceUrl: t[4], version: t[5],
  primaryDois: fr([...t[6]]), subpaths: fr([...t[7]]),
});
const B = JSON.parse(decodeUtf8Bytes(inflateRawBase64(LICENSE_META_Z64, LICENSE_META_MAX_INFLATED_BYTES))) as RawLicenseMetaBundle;
const th = (k: keyof RawLicenseMetaBundle): readonly DatasetLicenseMeta[] => fr(B[k].map(thawEntry));
const CORE_LICENSE_ENTRIES = th('c');
export const M64_LICENSE_ENTRIES = th('m');
export const STUDIO_12_13_LICENSE_ENTRIES = th('s');
export const LANGUAGE_ATLAS_LICENSE_ENTRIES = th('l');
export const GENUI_LICENSE_ENTRIES = th('g');
export const STUDIO_14_LICENSE_ENTRIES = th('s14');
export const MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES = th('m84');
export const M73_LICENSE_ENTRIES = th('m73');
export const M89_LICENSE_ENTRIES = th('m89');
export const V310_LICENSE_ENTRIES = th('v31');
export const V320_LICENSE_ENTRIES = th('v32');
export const V330_LICENSE_ENTRIES = th('v33');
const R: readonly DatasetLicenseMeta[] = fr([
  ...CORE_LICENSE_ENTRIES, ...M64_LICENSE_ENTRIES, ...STUDIO_12_13_LICENSE_ENTRIES, ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES, ...STUDIO_14_LICENSE_ENTRIES, ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES, ...M89_LICENSE_ENTRIES, ...V310_LICENSE_ENTRIES, ...V320_LICENSE_ENTRIES, ...V330_LICENSE_ENTRIES,
]);
const ids = <T extends DatasetId>(l: readonly DatasetLicenseMeta[]): readonly T[] => fr(l.map(e => e.datasetId as T));
export const V330_DATASET_IDS = ids<V330DatasetId>(V330_LICENSE_ENTRIES);
export const V320_DATASET_IDS = ids<V320DatasetId>(V320_LICENSE_ENTRIES);
export const V310_DATASET_IDS = ids<V310DatasetId>(V310_LICENSE_ENTRIES);
export const M89_DATASET_IDS = ids<M89DatasetId>(M89_LICENSE_ENTRIES);
export const M73_DATASET_IDS = ids<M73DatasetId>(M73_LICENSE_ENTRIES);
export const STUDIO_14_DATASET_IDS = ids<Studio14CanonicalDatasetId>(STUDIO_14_LICENSE_ENTRIES);
export const GENUI_DATASET_IDS = ids<GenUiDatasetId>(GENUI_LICENSE_ENTRIES);
export const M64_DATASET_IDS = ids<M64DatasetId>(M64_LICENSE_ENTRIES);
export const STUDIO_12_13_DATASET_IDS = ids<Studio1213CanonicalDatasetId>(STUDIO_12_13_LICENSE_ENTRIES);
export const LANGUAGE_ATLAS_DATASET_IDS = ids<LanguageAtlasDatasetId>(LANGUAGE_ATLAS_LICENSE_ENTRIES);
export const DATASET_LICENSE_REGISTRY: Readonly<Record<DatasetId, DatasetLicenseMeta>> = (() => {
  const rec = Object.create(null) as Record<DatasetId, DatasetLicenseMeta>;
  for (let i = 0; i < R.length; i++) rec[R[i].datasetId] = R[i];
  return fr(rec);
})();
export const DATASET_LICENSE_LIST = R;
export const CANONICAL_DATASET_IDS: readonly CanonicalDatasetId[] = fr(['datasets', 'extendedCorpus', 'mtdnaBaselines', 'prehistoricAtlas', 'rsidExplorer', 'phylotreeAuditor', 'openBasisPane', 'frameMigration', 'sexBiasedMobility']);
export function getDatasetLicenseMeta(datasetId: DatasetId): DatasetLicenseMeta {
  if (typeof datasetId !== 'string' || !Object.hasOwn(DATASET_LICENSE_REGISTRY, datasetId)) throw new RangeError(`Unknown datasetId "${String(datasetId)}"`);
  return DATASET_LICENSE_REGISTRY[datasetId];
}
export function getDatasetLicenseMetaBySubpath(subpath: string): DatasetLicenseMeta | undefined {
  if (typeof subpath !== 'string' || !subpath) return undefined;
  for (let i = 0; i < R.length; i++) if (R[i].subpaths.includes(subpath)) return R[i];
  if (subpath.includes('..') || subpath.includes('\\')) return undefined;
  let best: DatasetLicenseMeta | undefined; let bestLen = -1;
  for (let i = 0; i < R.length; i++) for (const sp of R[i].subpaths) if (sp.endsWith('/*')) {
    const p = sp.slice(0, -1);
    if (subpath.startsWith(p) && subpath.length > p.length && p.length > bestLen) { bestLen = p.length; best = R[i]; }
  }
  return best;
}
