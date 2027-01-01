---
title: Release v4.11.0 External Tier-1 Genotype-Matrix Harvest and Universal Ingestion Guards
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.11.0: External Tier-1 Genotype-Matrix Harvest and Universal Ingestion Guards

## Objective

Expand the native Sovereign Apache-2.0 `OpenPCA-25` ancient burial corpus (`shards/m89/`) by ingesting published peer-reviewed CC0-1.0 / CC-BY-4.0 genotype matrices and authenticated EBI ENA alignment projections while eliminating two universal ingestion bugs in `scripts/build-m89-site-averages.mjs` that previously dropped canonical 3-letter country labels (`USA`, `UAE`) and legitimate 2-character alphanumeric archaeological burial codes (`L1`, `L2`, `U2`, `C3`, `S8`, `F9`).

## Root-Cause Pipeline Hardening (`src/siteStratumPool.ts` & `scripts/build-m89-site-averages.mjs`)

1. **Stage 5C Tier-2/Tier-3 Statistical Monotonicity (`src/siteStratumPool.ts`):** When `allowSparseCrossEpochReference` is enabled and a clean Tier-2 concordant pair (`n = 2`) has its nearest active Tier-1 reference outside the local subregion (`> 600 km`), allows distinct-site local mutual corroboration (`<= 600 km`, `d_25 <= 0.065`) against same-epoch or temporally adjacent same-scope sites, strictly gated by Stage 5E post-admission same-epoch LOO. Prevents upgrading a site from `n = 1` to `n = 2` from losing its active anchor (restoring native `OpenPCA-25` Tier-2 anchors at `Japan/Funadomari` and `Nepal/Suila` and yielding `+9` net-new zero-anomaly anchors globally).
2. **`isValidCountryName(country)` (Universal 3-Letter Country Fix):** Replaces `country.length <= 3` across both the archive-ledger and external-projection ingestion loops. Because `normalizeCountryName('United States')` produces `'USA'` (length 3), the prior guard silently dropped all canonical `'USA'` burials (including Early Modern Colonial Maryland cohorts) and `'UAE'`. Rejects non-strings, ASCII control characters, prototype property names, non-alphabetic strings, and placeholder tokens (`unknown`, `n/a`, `none`, `null`, `nd`).
3. **`isValidBurialSampleCode(sampleCode)` and `candidateCidTiersForBurial` 2-Char Recovery:** Replaces `sampleCode.length < 3` across all three burial-ingestion loops with a fail-closed validator accepting `>= 3`-character alphanumeric/underscore codes (with alphanumeric start/end) or 2-character letter+digit burial codes (`/^[A-Za-z]\d$/`) while excluding non-sample suffixes (`oN/pN/tN/vN/w5`) in parity with `namesBurial()`. In `candidateCidTiersForBurial`, extracts 2-character tails only after `stripLibAndProcSuffixes` (preventing AADR `_y1_e2_t2` / `_e1_l1` extract suffixes from hijacking distinct sites such as `Argentina/El Mollar`) and enforces a `<= 50 km` spatial-proximity or matching-site guard on 2-character fallback matches.
4. **Digit-Gated Case-Insensitive Suffix Deduplication (`formatBurialGroupId`) and Placeholder Relocation Guard (`resolveGuardedRelocation`):** Applies case-insensitive trailing-ID deduplication only when `/\d/.test(sc)` (preserving lowercase `_kibber` on digitless TitleCase codes while eliminating `_I15286_i15286`), fails closed on non-string/control/prototype inputs, and imports `isPlaceholderSite` in `resolveGuardedRelocation` so verified localities (`Aquae Calidae`) are never downgraded to coarse regional placeholders (`Northern Bulgaria`).
5. **Archive and Citation Registrations:** Registers `edmond-v411-cc0` (`CC0-1.0`), `edmond-v411-ccby` (`CC-BY-4.0`), and `ena-bam-v411` (`CC-BY-4.0`) with Crossref HTTP-200 verified peer-reviewed journal DOIs (`10.1016/j.cub.2026.04.046`, `10.1093/gbe/evae063`, `10.47248/hpgg2303040008`, `10.1038/s41597-021-00980-1`).

## External Tier-1 Matrix Audit and Harvest Results

- **Edmond Max Planck Open Data (`CC0-1.0` / `CC-BY-4.0` 1240K EIGENSTRAT):** Projected `doi:10.17617/3.QZBM1X` (Gill et al. 2024 *Genome Biology and Evolution* `10.1093/gbe/evae063`), `doi:10.17617/3.785SBK` (Liu, Jeong et al. 2022 *Nature Communications* `10.1038/s41467-022-28827-2`), `doi:10.17617/3.CXKGCX` (Jeong et al. 2023 *Human Population Genetics and Genomics* `10.47248/hpgg2303040008`), and `doi:10.17617/3.6OUL8B` (Lee et al. 2025 *Nature Communications* `10.1038/s41467-025-63789-1`) onto the frozen `OpenPCA-25` basis (`0.216-0.225` basis-SNP ratios), upgrading `Nepal/Lubrak` (`L1`, `L2`), `Nepal/Suila` (`U1`, `U2`), `Nepal/Chokhopani` (`C3`), `Nepal/Samdzong` (`S40`), and `Japan/Funadomari` (`FUN5`, `FUN23`) from legacy G25 (`basisCode = 1`) to native `OpenPCA-25` (`basisCode = 3`), retiring the empty legacy `track-a-g25-pooled/iron_age/south_asia.ohge` shard (`86 -> 85` shards; `100%` native `OpenPCA-25` Iron Age South Asia), and lifting native `OpenPCA-25` South Asia anchors from `36` to `37` with zero duplicate burials.
- **AADR `v66.p1` 2M Panel Audit:** Projected all `23,104` individuals across `2.14M` SNPs (`638` embargoed rows excluded). Verified empirically that all `15` 2M-only individuals (`IRN81.SG` plus `14` Catalhoyuk burials) carry `PROVISIONAL_CRITICAL` assessment and yield `0` net-new PASS burials or basis-SNP gains over `AADR_v66_p1_1240K`.
- **Authenticated EBI ENA Alignment Snapshot (`ena-bam-v411`):** Ingested `25` Early Modern Colonial Maryland burials (`StMarysCity2026_CurrBiol`, Harney et al. 2026 *Current Biology* `10.1016/j.cub.2026.04.046`, `PRJEB110565`, `1670 CE`, properly quarantined from the Indigenous Americas KDE surface), `3` Migration Period Gothic Bulgaria burials (`BulgariaGothic2026_FrontGen`, Stamov et al. 2026 *Frontiers in Genetics* `10.3389/fgene.2026.1864752`, `PRJEB121210`: `I40572`, `I40575` preserved at `Aquae Calidae`, and `I40929`), and `1` additional Ladakh Old Lady Spider Cave Migration Period burial (`10.1126/sciadv.aeb3636`).

## Before vs After Corpus Metrics (`v4.10.0` -> `v4.11.0`)

| Metric | `v4.10.0` | `v4.11.0` | Delta |
|---|---:|---:|---:|
| Total M89 `.ohge v2` rows (`86 -> 85` shards) | `30,798` | `30,833` | `+35` (`-1` empty legacy shard) |
| Unique individuals (zero double-counting) | `71,189` | `71,215` | `+26` |
| Native `OpenPCA-25` ancient burials (`coords !== null`) | `18,611` | `18,650` | `+39` |
| Active 3-Tier anchors (`T1 / T2 / T3`) | `4,826` (`1,372 / 820 / 2,634`) | `4,835` (`1,372 / 827 / 2,636`) | `+9` |
| Native `OpenPCA-25` / Legacy G25 anchors | `4,306 / 520` | `4,315 / 520` | `+9 / 0` |
| Zero-orphan peer-reviewed DOIs | `449` | `452` | `+3` |
| Total `.ohge v2` payload (`<= 2,600,000 B`) | `1,512,735 B` | `1,513,728 B` | `+993 B` (`49.09 B/row`) |
| 25D quantization RMSE (`<= 0.00015`) | `0.0000261` | `0.0000261` | `0` |
| LOO `k = 5` audited / KDE delta | `4,817 / 0.000000` | `4,827 / 0.000000` | `maxT1=0.4988, maxT2=0.2179, maxT3=0.1753` |
| Eager root bundle (`dist/index.js`) | `1,176 B` | `1,176 B` | `0 B` |
| `bin/` total LOC (`<= 12,000`, `check-bin-loc-ratchet.mjs`) | `11,996` | `11,996` | `0` |

### Native `OpenPCA-25` Ancient Burials (`coords !== null`) and Active Anchors by Epoch and Region

- **By epoch (native `OpenPCA-25` ancient burials / active anchors):** `prehistoric` `3,578 -> 3,578 (+0)` (`942 -> 943`), `copper_bronze` `4,294 -> 4,300 (+6)` (`1,326 -> 1,326`), `iron_age` `3,170 -> 3,173 (+3)` (`921 -> 920`), `migration` `3,798 -> 3,803 (+5)` (`705 -> 710`), `medieval` `3,186 -> 3,186 (+0)` (`723 -> 726`), `early_modern` `585 -> 610 (+25)` (`209 -> 210`). Sum: `18,611 -> 18,650 (+39)` burials, `4,826 -> 4,835 (+9)` anchors.
- **By region (native `OpenPCA-25` ancient burials / active anchors):** `europe` `12,565 -> 12,568 (+3)` (`2,906 -> 2,912`), `mena` `1,583 -> 1,583 (+0)` (`397 -> 397`), `south_asia` `202 -> 211 (+9)` (`40 -> 38`, native `OpenPCA-25` South Asia anchors `36 -> 37` with `3` legacy Track A anchors retired across Suila/Lubrak/Iron Age South Asia; `migration | south_asia` unchanged at `8` anchors), `east_asia` `2,250 -> 2,252 (+2)` (`807 -> 811`), `southeast_asia` `411 -> 411 (+0)` (`101 -> 101`), `sub_saharan_africa` `243 -> 243 (+0)` (`66 -> 66`), `americas` `1,357 -> 1,382 (+25)` (`509 -> 510`). Sum: `18,611 -> 18,650 (+39)` burials, `4,826 -> 4,835 (+9)` anchors.

## Verification

- Byte-exact double-rebuild idempotency verified (`1,513,728 B`, `85` shards, `18,650` native ancient burials, `4,835` active anchors, `452` DOIs, `0` net-new on Rebuild #2).
- `npm run check:pre-crs`, `npm run check:spatial-coverage`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
