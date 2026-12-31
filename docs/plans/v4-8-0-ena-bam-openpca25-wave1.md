---
title: v4.8.0 Wave 1 EBI ENA BAM Range-Fetch OpenPCA-25 Harvest and HYDE 3.3 Deficit Matrix
audience: both
last_reviewed: 2026-12-30
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.8.0 Wave 1 EBI ENA BAM Range-Fetch OpenPCA-25 Harvest and HYDE 3.3 Deficit Matrix

## Problem Statement

Through `v4.7.2`, native Sovereign Apache-2.0 `OpenPCA-25` projections covered nearly all ready-to-project open genotype matrices in Harvard Reich Lab AADR `v66.p1` and `243` Poseidon archives (`18,493` native ancient burials / `4,784` active `SitePool_T1/T2/T3` anchors). Many 2021 to 2026 peer-reviewed ancient DNA studies, however, only deposited aligned `.bam`/`.bai` read files on EBI ENA (`ftp.sra.ebi.ac.uk`) without releasing PLINK or EIGENSTRAT genotype matrices, leaving high-priority burials metadata-only or absent and leaving populated regions (especially South Asia, African regions, Southeast Asia, East Asia, MENA, and Migration/Medieval/Bronze Age strata) severely under-represented relative to historical population shares.

## Architecture and Implementation

1. **Zero-Binary Pure-Python EBI ENA `.bam.bai` Range-Fetch Projector (`scripts/bam-pileup-project-openpca25.py`):**
   - Streams CRC32-verified RFC 1952 BGZF blocks over HTTPS directly from allowlisted public INSDC hosts (`ftp.sra.ebi.ac.uk`, `ftp-trace.ncbi.nlm.nih.gov`, `www.ebi.ac.uk`) with allowlist-checked redirects, HTTP 416 fallback, and bounded retries.
   - Parses SAMv1 `.bai` virtual-offset spans `(min_coffset, min_uoffset, max_coffset)` covering only GRCh37 autosomes `chr1..chr22`, stages temporary `.bai` files strictly inside an operator-supplied external `--stage-dir` outside the git repository, and deletes all temporary files immediately in `finally`.
   - Calls damage-trimmed (`2 bp` 5'/3' end-trim, `BQ >= 30`, `MQ >= 30`, mapped primary non-duplicate `flag & 0xF04 == 0`) deterministic reservoir pseudo-haploid alleles at the frozen `250,856` `OpenPCA-25` SNP coordinates and projects via vectorized `lsqproject` + `shrinkmode` (`scripts/project-openpca25-archives.py`).
   - Enforces non-preprint (`PREPRINT_DOI_RE`) and non-embargoed (`EMBARGOED_DOIS`) DOI rejection and live-calibrated to `25D RMSE = 0.002804` on AADR control `I17449` (`PRJEB42975`, Kulubnarti Christian Nubia, `121,396` 1240K SNPs, `0` leftover temp files).
2. **Wave 1 Peer-Reviewed ENA BAM Harvest (`shards/m89/`, `src/m89Manifest.ts`, `src/m89Citations.ts`, `scripts/build-m89-site-averages.mjs`):**
   - Projects `41` verified peer-reviewed ENA BAM genomes (`0` errors, `0` raw genome files in repo) including Salem et al. 2025 *Nature* (`10.1038/s41586-025-08793-7`, `PRJEB84057` Green Sahara Takarkori Libya `TKH001` at `1,016,364` 1240K SNPs, `alpha = 0.99993`), Brielle et al. 2023 *Nature* (`10.1038/s41586-023-05754-w`, `PRJEB58698` Medieval Swahili Coast Tanzania `I19551`), and `39` Medieval Denmark and Sweden burials from `PRJEB66169` (*Genome Biology* 2025, `10.1186/s13059-025-03925-8`) and `PRJEB87513` (*Science Advances* 2026, `10.1126/sciadv.aeb8588`, up to `165,439` 1240K SNPs).
   - Rebuilds all `86` `.ohge v2` M89 shards + `shared-dict.ohge` (`1,507,565 B <= 2,600,000 B`, `49.09 B/row`, `25D RMSE = 0.0000261 <= 0.00015`): `30,710` total rows / `70,982` unique individuals (zero double-counting), `18,536` native `OpenPCA-25` ancient burials, `4,787` active zero-embargo 3-Tier `SitePool_T1/T2/T3` anchors (`1,365` T1 / `812` T2 / `2,610` T3; `4,267` `OpenPCA-25` + `520` segregated `Legacy G25`), `447` zero-orphan zero-preprint DOIs, and exact `0.000000` KDE delta.
3. **HYDE 3.3 Population-Weighted Coverage Deficit Matrix and Public Engineering Standards (`scripts/check-spatial-coverage.mjs`, `docs/QUALITY_CONTRACT.md`, `tests/v360OpenPca25Shards.test.mjs`):**
   - Adds published HYDE 3.3 regional population shares (`Klein Goldewijk et al., ESSD 2017 / HYDE 3.3`) and `deficitRatio = HYDE_3.3_Population_Share / Active_Anchor_Share` across all `42` ancient `(epoch x worldScope)` cells in `npm run check:spatial-coverage`.
   - Adds Section 8 to `docs/QUALITY_CONTRACT.md` codifying atomic vertical PR sizing, deterministic fast pre-review checks, contention-proof latency verification, and HYDE 3.3 population-weighted deficit tracking.
   - Adds automated `v4.8.0` unit assertions in `tests/v360OpenPca25Shards.test.mjs` verifying HYDE 3.3 normalization, `deficitRatio` finite/null semantics, and BAM projector allowlist, DOI, and zero-OS-path invariants.
