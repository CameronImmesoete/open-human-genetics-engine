---
title: Release v4.9.0 OpenPCA-25 Wave 3 Ancient & Modern Harvest and Relocation/Multi-Ethnic Pipeline Hardening
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.9.0: OpenPCA-25 Wave 3 Harvest & Pipeline Hardening

## Objective

Expand the Sovereign Apache-2.0 `OpenPCA-25` M89 `.ohge v2` shard corpus (`openpca25_1kgp_hgdp_sgdp_v1`, immutable `paneBasisSha256 = 13dda0ec...`, zero basis drift) with newly harvested PMD-authenticated 2025-2026 peer-reviewed ancient burials and open-access modern ethnic populations while hardening `scripts/build-m89-site-averages.mjs` against multi-ethnic DOI deduplication drops and unverified site-coordinate relocations.

## Delivered Changes

1. **Universal Pipeline Hardening (`scripts/build-m89-site-averages.mjs`):**
   - Extracted and exported `selectAdmittedModernGeoGroups`, fixing intra-loop `(country, DOI)` deduplication on newly added modern Track B populations (`existingModernTrackBCountryDois`) so distinct ethnic populations published in a single multi-ethnic peer-reviewed study are preserved without colliding while retaining exact `(country, groupId)` deduplication via `existingModernKeys` and pre-existing Track B `(country, DOI)` blocking.
   - Extracted and exported `resolveGuardedRelocation`, applying a universal `placeProblems` and `placeFromLabel` pre-flight guard before relocating existing verified burials during external coordinate harmonization, preventing coarse study-level coordinates from displacing verified site-level coordinates (preserving Old Lady Spider Cave, Ladakh at `34.542, 75.9899`).
   - Kept strict `VALID_AADR_ASSESS` (`PASS` / unassessed `1` > `Questionable` / `CRITICAL` `0`) inside `loadProjections()`, while introducing strict total-preorder `isHigherCuratedSnpProjection` with 3-level fail-closed `projectionNonCriticalRank` (`2`: `VALID_AADR_ASSESS` with healthy `OpenPCA-25` overlap `basisSnpCount / snpCount >= 0.16`, `1`: `Questionable` or strand-depleted `< 0.16` non-critical, `0`: `CRITICAL`/`CONTAMINATED`/`FAIL`/`IGNORE`/unknown), then `projectionCuratedRank`, then `isHigherSnpProjection`, across cross-alias CID lookups so neither `Questionable`-over-`Pass` inversions nor `CRITICAL`-over-`Pass` bypasses can occur while rescuing strand-depleted community projections (`+28` active zero-anomaly anchors to `4,815`, `sub_saharan_africa = 66`, `maxT3 = 0.1753`).
   - Registered `zenodo-v490` and `ena-bam-v490` archive priorities alongside Crossref-verified peer-reviewed citations (`10.1186/s12915-025-02287-8`, `10.1126/sciadv.aeb3636`, `10.1038/s41467-025-67906-y`, `10.1038/s41467-026-71457-1`, `10.1038/s41467-026-70615-9`, `10.1073/pnas.2531003123`, `10.1016/j.cell.2026.02.011`, `10.1186/s13059-025-03580-z`).
2. **Wave 3 Verified Peer-Reviewed Harvest (`shards/m89/`, `src/m89Manifest.ts`, `src/m89Citations.ts`, `src/licenseMeta.ts`, `src/corpusShards.ts`, `NOTICE`):**
   - **South Asia (Migration Age Deficit Closure):** Upgraded and projected PMD-authenticated Ladakh 2026 burials (`10.1126/sciadv.aeb3636`, Patterson et al. 2026 *Science Advances*, `I36565` `851k` SNPs and `I36566` `625k` SNPs) onto native `OpenPCA-25` (`basisCode = 3`), raising `south_asia` Migration active anchors from `5` to `6` (`<= 350 km` coverage `11.9%`, HYDE 3.3 population-weighted deficit improved from `39.0x` to `32.5x`).
   - **Central Europe (Bronze Age Upgrades):** Upgraded `10` PMD-authenticated Early Bronze Age Lower Austria 1240K burials (`10.1038/s41467-025-67906-y`, Furtwängler et al. 2025 *Nature Communications*, `49k-212k` SNPs: `DSH012`, `DSH018`, `DSH019`, `DSH024`, `DSH030`, `SLB013`, `SLB044`, `SLB046`, `UZH014`, `UZH042`) from Legacy Track A to native `OpenPCA-25` (`copper_bronze` active anchors `1,323`).
   - **East Asia (Migration Ancient + Modern Hmong-Mien Reference Expansion):** Added net-new and upgraded PMD-authenticated Three-Kingdoms Korea Imdang-Joyeong burials (`10.1126/sciadv.ady8614`, Moon et al. 2026 *Science Advances*, up to `855k` SNPs) and all `6` distinct Guizhou Hmong-Mien modern ethnic populations (`10.1186/s12915-025-02287-8`, Yang et al. 2025 *BMC Biology*, Zenodo `15285377`, `n = 164` individuals across Bouyei, Miao, She, and Yao counties; native `OpenPCA-25` modern populations `703 -> 709`).
   - **Medieval Europe:** Projected PMD-authenticated Piast Dynasty Medieval Poland burial `PCA0252` (`10.1038/s41467-026-71457-1`, Zenczak et al. 2026 *Nature Communications*).
   - **Corpus Summary (Before vs After):**
     - Total M89 rows: `30,714 -> 30,760` (`+46`)
     - Unique individuals (zero double-counting): `70,986 -> 71,162` (`+176`)
     - Native `OpenPCA-25` ancient burials: `18,541 -> 18,564` (`+23`)
     - Active 3-Tier Site-Stratum anchors: `4,787 -> 4,815` (`+28`: `1,368` T1 / `823` T2 / `2,624` T3; `4,295` `OpenPCA-25` + `520` segregated `Legacy G25`)
     - Modern rows: `4,477 -> 4,483` (`703 -> 709` native `OpenPCA-25`)
     - Zero-orphan peer-reviewed DOIs: `448 -> 449` (`+1`, zero preprints, zero embargoed DOIs)
     - Total `.ohge v2` payload: `1,510,230 B <= 2,600,000 B` (`49.10 B/row`, 25D RMSE `0.0000261 <= 0.00015`)
     - Spatial LOO audit: `4,806` audited (`maxT1 = 0.4988`, `maxT2 = 0.2179`, `maxT3 = 0.1753`, `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`).
3. **Permanent Regression Coverage (`scripts/check-archaeogenetics.mjs`, `tests/v300M89AndHardening.test.mjs`, `tests/v342YdnaHardening.test.mjs`, `tests/v350Wave3cScaling.test.mjs`, `tests/v360OpenPca25Shards.test.mjs`):**
   - Enrolled all new `v4.9.0` DOIs and exact counts into `scripts/check-archaeogenetics.mjs` and added direct unit tests for `resolveGuardedRelocation`, `selectAdmittedModernGeoGroups`, `isHigherCuratedSnpProjection`, and locked Wave 3 shard assertions in `tests/v360OpenPca25Shards.test.mjs` (`501` tests across `38` files).

## Verification

- `npm run check:spatial-coverage`
- `npm run check:pre-crs`
- `npm run check:all`
- `gitleaks protect --staged --no-banner`
