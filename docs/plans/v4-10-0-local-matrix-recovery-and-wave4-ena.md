---
title: Release v4.10.0 Universal Local Matrix Metadata Recovery and Wave 4 PMD-Authenticated OpenPCA-25 Harvest
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.10.0: Universal Local Recovery & Wave 4 ENA BAM Harvest

## Objective

Recover uningested verified peer-reviewed ancient burials blocked by two universal metadata bugs in `scripts/build-m89-site-averages.mjs` (mid-label sample-code suffix omission and missing archive-ledger `person.date` fallback), ingest Wave 4 PMD-authenticated EBI ENA `.bam.bai` projections across South Asia, Medieval Islamic Ibiza, and Early Bronze Age Lower Austria onto the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, immutable `paneBasisSha256 = 13dda0ec...`, zero basis drift), and codify genotype-matrix-first harvest governance in `docs/QUALITY_CONTRACT.md` Section 11.

## Delivered Changes

1. **Universal Metadata Recovery Helpers (`scripts/build-m89-site-averages.mjs`):**
   - Extracted and exported `formatBurialGroupId(baseGroup, sampleCode)`: guarantees every named burial carries its trailing lowercase `_<sampleCode>` identifier even when a site/sample name appears in TitleCase mid-label (e.g., `India_Kibber_Modern` + `Kibber` -> `India_Kibber_Modern_kibber`), fixing silent `namesBurial()` drops across all three admission loops (`ledger`, `geo`, `ext`) without per-population hacks.
   - Extracted and exported `resolveBurialDateWindow(person, bestProj, maxSpanYears = 1000)`: prefers finite archive-ledger `person.date` (`[lo, hi]`), and when `person.date` is absent (`NaN`), universally falls back to finite `bestProj.dateMedian` or midpoint `Math.round(0.5 * (dateStart + dateStop))` whenever `0 <= dateStop - dateStart <= 1000`, recovering `16` Carpathian Basin Sarmatian/Hun burials (`10.1016/j.cell.2025.05.009`) and `8` Cusco/Machu Picchu Inca burials (`10.1126/sciadv.adg3377`).
   - Added verified Himachal Pradesh sites (`Kanam`, `Lippa`, `requireCountry: true`) to `RECOVERED_VERIFIED_SITES` and registered `ena-bam-v410`, `LowerAustriaEBA2025_NatComm`, and `StMarysCity2026_CurrBiol` (`10.1016/j.cub.2026.04.046`).
2. **South Asia #1 Deficit Closure & Wave 4 PMD-Authenticated Harvest (`shards/m89/`, `src/m89Manifest.ts`, `src/manifest.ts`, `src/licenseMeta.ts`, `NOTICE`):**
   - **South Asia Migration Deficit Cut `32.5x -> 24.7x` (`-24.0%`, `6 -> 8` Active Anchors):** Recovered verified Himachal Pradesh burials `India_Tashigang_EarlyMiddleAges_tashigang` (`798 CE`, `392k` SNPs) and `India_Kibber_Modern_kibber` (`806 CE`, `557k` SNPs, Bandyopadhyay et al. 2025 *Science Advances* `10.1126/sciadv.adu9625`) plus upgraded Ladakh Old Lady Spider Cave burial `I36567` (`1.13M` SNPs, Patterson et al. 2026 *Science Advances* `10.1126/sciadv.aeb3636`), lifting `south_asia` Migration `<= 350 km` coverage from `11.9%` to `12.5%` and total `south_asia` active anchors from `38` to `40`.
   - **Medieval Western Mediterranean (Islamic Ibiza):** Added `ldo130` (net-new, `315k` SNPs) and upgraded `ldo136`, `ldo140`, and `ldo141` (`224k-341k` SNPs, Rodríguez-Varela et al. 2026 *Nature Communications* `10.1038/s41467-026-70615-9`, `PRJEB92203`) to native `OpenPCA-25`.
   - **Central Europe Bronze Age:** Upgraded `13` PMD-authenticated Early Bronze Age Lower Austria 1240K burials (`155k-409k` SNPs, `SLB009`, `SLB033`, `SLB034`, `ULK003`, `ULK010`, `ULK011`, `ULK017`, `UZH011`, `UZH013`, `UZH015`, `UZH020`, `UZH023`, `UZH029`, Furtwängler et al. 2025 *Nature Communications* `10.1038/s41467-025-67906-y`, `PRJEB89777`, with fail-closed 5'/3' PMD rejection of unauthenticated `I36700`/`I36701`).
   - **Migration Carpathian Basin & Medieval/Early Modern Andes:** Recovered `16` Sarmatian/Hun burials (`15` Hungary + `1` Romania, `10.1016/j.cell.2025.05.009`) and `8` Cusco/Machu Picchu burials (`10.1126/sciadv.adg3377`).
   - **Corpus Summary (Before vs After `v4.9.0 -> v4.10.0`):**
     - Total M89 rows: `30,760 -> 30,798` (`+38`)
     - Unique individuals (zero double-counting): `71,162 -> 71,189` (`+27`)
     - Native `OpenPCA-25` ancient burials: `18,564 -> 18,611` (`+47`, `0` lost coords across all `19,228` existing Track B burials)
     - Active 3-Tier Site-Stratum anchors: `4,815 -> 4,826` (`+11`: `1,372` T1 / `820` T2 / `2,634` T3; `4,306` `OpenPCA-25` + `520` segregated `Legacy G25`; `migration: 696 -> 705`, `copper_bronze: 1,323 -> 1,326`, `south_asia: 38 -> 40`, `europe: 2,897 -> 2,906`, `americas: 509`)
     - Zero-orphan peer-reviewed DOIs: `449` (`0` preprints, `0` embargoed DOIs)
     - Total `.ohge v2` payload: `1,512,735 B <= 2,600,000 B` (`49.12 B/row`, 25D RMSE `0.0000261 <= 0.00015`)
     - Spatial LOO audit: `4,817` audited (`maxT1 = 0.4988`, `maxT2 = 0.2179`, `maxT3 = 0.1753`, `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`).
3. **Governance & Permanent Regression Coverage (`docs/QUALITY_CONTRACT.md`, `scripts/check-archaeogenetics.mjs`, `tests/v360OpenPca25Shards.test.mjs`):**
   - Added Section 11 (Genotype-Matrix-First Harvest Governance and Universal Metadata Recovery) to `docs/QUALITY_CONTRACT.md` and added direct unit and live-shard assertions for `formatBurialGroupId`, `resolveBurialDateWindow`, and all Wave 4 cohorts in `tests/v360OpenPca25Shards.test.mjs` (`502` tests across `38` files).

## Verification

- `npm run check:spatial-coverage`
- `npm run check:pre-crs`
- `npm run check:all`
- `gitleaks protect --staged --no-banner`
