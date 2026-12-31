---
title: Release v4.8.1 Wave 2 Resumable EBI ENA BAM OpenPCA-25 Harvest
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.8.1: Wave 2 Resumable EBI ENA `.bam.bai` OpenPCA-25 Harvest

## Objective

Harden the pure-Python zero-binary EBI ENA `.bam.bai` HTTPS range-fetch `OpenPCA-25` projector (`scripts/bam-pileup-project-openpca25.py`) against concurrent worker memory spikes and mid-stream edge TLS drops, and ship Wave 2 peer-reviewed ENA BAM projections onto the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`13dda0ec...`, zero basis drift) while preserving every Zero-Anomaly QC, LOO geodesic residual, and KDE invariance floor.

## Delivered Changes

1. **Low-RAM Single-Sample `float64` Normal-System Projection (`scripts/bam-pileup-project-openpca25.py`):**
   - Replaced the single-sample call to `project_batch_lsq_shrink` (which allocated a `311 MiB` float32 `(325, 250856)` batch upper-triangle tensor per concurrent worker) inside `project_genotypes_on_basis` with direct `float64` normal equations `A = V_O^T V_O`, `b = V_O^T z_O` (`< 15 MiB` working memory), zero-SD guards, and post-rounding `-0.0` normalization, verified in `--self-test` to `< 5e-6` exact numerical parity against `project_batch_lsq_shrink`.
2. **Hardened 2 MiB Chunked Resumable HTTP Range Stream (`_ResumableRangeStream`):**
   - Added `_ResumableRangeStream` (`RANGE_CHUNK_BYTES = 2 * 1024 * 1024`, up to `6` retries per chunk) with strict HTTP 206 `Content-Range` start/end/total validation (`cr_start == pos`, `cr_start <= cr_end <= req_end`, `cr_end < total`), bounded HTTP 200 fallback, clean `HTTPError` socket closing, zero on-disk `.bai` temp-file symlink races, port 443 and userinfo URL guards, subpath embargoed DOI blocking, and unset CLI env-var fixes (all verified in `--self-test`).
3. **Wave 2 Peer-Reviewed ENA BAM Harvest, Curated-over-BAM Precedence, & Full-Archive Kinship-Pruned Rebuild (`shards/m89/`, `src/m89Manifest.ts`, `src/m89Citations.ts`, `src/licenseMeta.ts`, `scripts/build-m89-site-averages.mjs`, `NOTICE`):**
   - Added `projectionCuratedRank` so raw ENA BAM pileups never overwrite curated `>= 30,000`-SNP AADR/Poseidon projections, monotonic `isOutlier` preservation across BAM upgrades, and `normalizeAndCheckDoi` (URL-decoding, `doi:` stripping, subpath embargo blocking, and PsyArXiv `10.31234/` rejection while preserving `PREPRINT_TO_PUBLISHED_DOI` mappings).
   - Added `5` net-new verified 2026 ENA BAM burials (`0` raw genome files in repo, `0` leftover temp files): Migration Period Gothic Bulgaria (`PRJEB121210`, Stamov et al. 2026 *Frontiers in Genetics* `10.3389/fgene.2026.1864752`: `I40573` Aquae Calidae `320-375 CE`, `I40357` and `I40932` Aul of Khan Omurtag `350-489 CE`, up to `239,860` 1240K SNPs; unconfirmed AKO C5 candidate `I40929` excluded) and Bronze Age Southwestern Britain (`PRJEB111359`, Vuković et al. 2026 *Scientific Reports* `10.1038/s41598-026-66094-z`: `cfa006` and `khf001`), while keeping existing curated AADR v66.p1 Swahili Coast (`I19550` outlier quarantine intact), Medieval Iran (`IRN85`), and Bakr Awa Iraq rows unmodified and restoring full Stage-3 READv2 kinship pruning on multi-family cemeteries (`Mödling`, `Gurgy`, `Bodzia`, `Oakington`, `Kněževes`) back to `v4.7.0` levels.
   - Rebuilt all `86` `.ohge v2` M89 shards + `shared-dict.ohge` (`1,507,562 B <= 2,600,000 B`, `49.08 B/row`, `25D RMSE = 0.0000261`): `30,714` total rows / `70,986` unique individuals (zero double-counting), `18,541` native `OpenPCA-25` ancient burials (`+5`), `4,787` active zero-embargo 3-Tier anchors (`1,364` T1 / `812` T2 / `2,611` T3; `4,267` `OpenPCA-25` + `520` Legacy G25), `448` zero-orphan peer-reviewed DOIs, `4,778` LOO-audited anchors (`maxT1 = 0.4988`, `maxT2 = 0.2179`, `maxT3 = 0.1753`), and exact `0.000000` KDE delta.

## Verification

- `py scripts/bam-pileup-project-openpca25.py --self-test`
- `npm run check:all`
- `npm run check:spatial-coverage`
- `gitleaks protect --staged --no-banner`
