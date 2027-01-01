/**
 * Package manifest and upstream provenance record for `open-human-genetics-engine`
 * (formerly `g25-ancestry-engine`; legacy `G25_ENGINE_MANIFEST` export preserved).
 */

export interface G25EngineManifest {
  readonly packageName: string;
  readonly version: string;
  readonly mode: 'embedded-module' | 'external-package';
  readonly targetRepositorySlug: string;
  readonly targetRepositoryUrl: string;
  readonly liveWorkbenchUrl: string;
  readonly executionModel: '100-percent-client-side-pure-typescript';
  readonly upstreamReference: {
    readonly repositoryName: string;
    readonly repositoryUrl: string;
    readonly commitSha: string;
    readonly commitDate: string;
    readonly companionInspirationUrl: string;
    readonly coordinateSystem: string;
    readonly rebuildStatement: string;
  };
  readonly aadrProvenance: {
    readonly release: string;
    readonly doi: string;
    readonly license: string;
    readonly md5: string;
    readonly coordinateSources: readonly string[];
    readonly shardArchitecture: string;
  };
}

export type OhgeEngineManifest = G25EngineManifest;

export const G25_ENGINE_MANIFEST: G25EngineManifest = {
  packageName: 'open-human-genetics-engine',
  version: '4.12.0',
  mode: 'external-package',
  targetRepositorySlug: 'CameronImmesoete/open-human-genetics-engine',
  targetRepositoryUrl: 'https://github.com/CameronImmesoete/open-human-genetics-engine',
  liveWorkbenchUrl: 'https://immesoete.cam/genetics/',
  executionModel: '100-percent-client-side-pure-typescript',
  upstreamReference: {
    repositoryName: 'MAKEDONAS/MAKEDONAS-G25',
    repositoryUrl: 'https://codeberg.org/MAKEDONAS/MAKEDONAS-G25',
    commitSha: '4ff94ca6953b30257429405c1f1313372b09ad43',
    commitDate: '2026-12-08',
    companionInspirationUrl: 'https://xorpde.github.io/',
    coordinateSystem:
      'Sovereign Apache-2.0 OpenPCA-25 (openpca25_1kgp_hgdp_sgdp_v1, basisCode=3) + segregated Global25 (Eurogenes / Davidski, basisCode=1) scaled 25-component PCA coordinates',
    rebuildStatement:
      'All algorithms (parser, deterministic simplex solver, ghost subtraction, Jacobi PCA, Ordinary Kriging contour renderer, pure-TS RFC 1951 raw-DEFLATE decoder, and ZigZag-delta Int16 vector codec) are written from scratch in pure TypeScript with zero copied code and zero server-side execution.',
  },
  aadrProvenance: {
    release: 'Harvard Reich Lab AADR v66.p1 (Dataverse V14.0) + AADR v66.p1/v62 HO Modern + Poseidon 2023-2026 + METU Nov 2026 + Open 2022-2026 CC0/CC-BY/MIT 1240K Studies',
    doi: '10.7910/DVN/FFIDCW',
    license: 'CC0-1.0',
    md5: '548b011b4adbcd46f0ff66b957c59c3f',
    coordinateSources: [
      'OpenPCA-25 (openpca25_1kgp_hgdp_sgdp_v1, Apache-2.0 clean-room exact double-precision SVD on 2,247 unrelated 1000G+HGDP+SGDP diploid WGS x 250,856 LD-pruned 1240K SNPs, lsqproject+shrinkmode projection across 243 Poseidon archives [AADR v66.p1 + AADR v66.p1/v62 HO Modern + 22 Minotaur + 215 Community + 3 open 2026 PRs] + METU Nov 2026 + 11 open 2022-2026 CC0/CC-BY/MIT ancient 1240K studies [Roca-Rada/Sauvage/Jakobsson/Altinisik/Psonis/O\'Sullivan/Williams/Moon/Lee/Gill/Zhao] + open modern PLINK panels [Sudan/Coorg/Armenia])',
      'v66.p1_HO.aadr.PUB.anno (Harvard Reich Lab AADR v66.p1 metadata, dates, QC, Y-DNA, DOIs)',
      'Global25_PCA_ancient_scaled.txt (Davidski Official G25 scaled ancients joined to AADR v66.p1 or audited Track 2 primary study DOIs)',
      'G25-Ancients-Ajeje.txt (Ajeje/ilabv G25 scaled ancients joined to AADR v66.p1, Poseidon 2023-2026 archives, and audited peer-reviewed 2020-2026 studies)',
      'Global25_PCA_modern_scaled.txt (Davidski Official G25 scaled moderns joined to AADR v66.p1 HO, plus Track 2 academic moderns citing their respective primary population-genomics reference panels including HGDP, SGDP, Human Origins, and Estonian Biocentre alongside AADR v66.p1 HO)',
      'Moriopoulos 2026 No-Sims Collections (strictly peer-reviewed DOI-verified non-simulated ancient and modern regional panels with zero simulated or unpublished rows)',
    ],
    shardArchitecture:
      '7 regional scopes across 14 RFC 1951 raw-DEFLATE Base64 binary leaf sub-shards (5 Europe epoch sub-shards + 6 MENA/SouthAsia/EastAsia Ancient/Modern sub-shards + 3 unsplit regional shards, synchronous pure-TS inflateRaw, compact TSV + ZigZag-delta byte-plane Int16 fixed-point), scale 40,000, max quantization error 1.25e-5, integer-scaled 1e-3 deg coordinates',
  },
} as const;

/** Canonical `v2.0.0+` alias for `G25_ENGINE_MANIFEST` (`open-human-genetics-engine`). */
export const OHGE_ENGINE_MANIFEST: OhgeEngineManifest = G25_ENGINE_MANIFEST;
