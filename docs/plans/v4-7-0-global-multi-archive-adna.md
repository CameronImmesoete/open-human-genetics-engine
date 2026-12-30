---
title: Engine v4.7.0 Exhaustive Global Multi-Archive Zero-Anomaly Ancient and Modern DNA Expansion
audience: both
last_reviewed: 2026-12-29
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.7.0: Exhaustive Global Multi-Archive Zero-Anomaly Ancient and Modern DNA Expansion

## Goal

Deliver a zero-anomaly, zero-embargo, zero-preprint `OpenPCA-25` expansion on top of `v4.6.0` by:

1. Auditing every individual across all `215` Poseidon `community-archive` packages, all `22` `minotaur-archive` packages, `AADR v66.p1` (`1240K` and `HO`), open 2026 Poseidon PRs (`#348/#349/#350`, `#245`, `#60`), and newly published 2025-2026 open-license genotype deposits on Figshare, Zenodo, Dryad, and EuropePMC.
2. Resolving root-cause matching and matching-collision bugs in `scripts/build-m89-site-averages.mjs` without relaxing any `Q-01..Q-18`, LOO geodesic `k = 5` residual, contamination, kinship, or KDE outlier-isolation gate.
3. Publishing an exact, verifiable per-epoch by per-region coverage matrix (`v4.6.0` vs `v4.7.0`, `% land <= 350 km`) alongside the physical global peer-reviewed sample ceiling for every sparse region.

## Key Engineering and Provenance Upgrades

### 1. New Open-License Peer-Reviewed 2025-2026 Genotype Projections onto Frozen `OpenPCA-25` (`13dda0ec...`, Zero Basis Drift)

- **Roca-Rada et al. (2025) *Genome Biology* (`10.1186/s13059-025-03707-2`, `Figshare 29438474`, `CC-BY-4.0`):** Downloaded `Portugal_Roca-Rada2025.geno/.snp/.ind` (`248,319` aligned basis SNPs) and supplementary Table S1-S10 metadata (`13059_2025_3707_MOESM3_ESM.xlsx`), projecting `65` ancient Portuguese burials across Neolithic, Copper/Bronze Age, Roman/Migration, Islamic/Christian Medieval, and 18th-century sites with ANGSD X-contamination, HaploCheck mtDNA contamination, Y/mtDNA haplogroups, and READv2 kinship edges, preserving the indigenous 18th-century Castelo de Montemor-o-Velho Tier-1 anchor (`n = 6`, preventing false `_o` outlier hits on the Portuguese definite article `o` in `Montemor_o_Velho`) while strictly quarantining the two 19th-century Castelo de Abrantes Napoleonic French occupation army soldiers (`PT_22179`, `PT_22183`) as non-local military migrants (`isOutlier = true`, `excludeFromKde = true`, zero KDE anchor formation).
- **Sauvage et al. (2026) *American Journal of Biological Anthropology* (`10.1002/ajpa.70351`, `Zenodo 12818826`, `CC-BY-4.0`):** Streamed `Panel_4Mv2_chr1-22_LDpruned_20240529.geno/.snp/.ind` (`36,861` aligned basis SNPs) joined to published Table 1 metadata (`PMC13521115`), adding `12` high-coverage Paris Basin Early and Middle Neolithic Cerny Culture burials across five French cemeteries (`Balloy`, `Gron`, `Marolles-sur-Seine`, `Orville`, `Vignely`) with zero `_lc` inclusions.
- **Mukhopadhyay et al. (2025) *Communications Biology* (`10.1038/s42003-025-08073-0`, `Zenodo 13913146`, `CC-BY-4.0`):** Projected `94` modern Southern Indian Coorg (`Kodava`) diploid individuals (`78,072` aligned basis SNPs, `India_Coorg_Kodava`, Kodagu, Karnataka) into native `OpenPCA-25` modern South Asia.
- **Hovhannisyan et al. (2025) *The American Journal of Human Genetics* (`10.1016/j.ajhg.2024.10.022`, `Figshare 27277578`, `CC-BY-4.0`):** Projected `23` modern Armenian diploid individuals (`98,838` aligned basis SNPs, `Armenian_AJHG2025`, Yerevan) into native `OpenPCA-25` modern MENA, alongside Hollfelder et al. (2017) *PLOS Genetics* Eritrean Baria (`10.1371/journal.pgen.1006976`, `5` modern individuals, `Eritrea Baria`, `modern/sub_saharan_africa`) while deduplicating all `14` pre-existing Hollfelder 2017 Sudan/South Sudan cohorts already present in Track B so net modern rows grow cleanly `+3` (`4,474 -> 4,477`; native `OpenPCA-25` `700 -> 703`) with zero double-counting.
- **Radiocarbon (`IntCal20`/`SHCal20`) and Contextual Date Recovery:** Calibrated remaining uncalibrated `Date_C14_Uncal_BP` rows across `minotaur-archive` and `community-archive` via `src/radiocarbonReservoirBayes.ts` (`2025_Schuetz_Sarmatians`, `2023_OlaldeCarrion_Roman`, `2023_Salazar_MachuPicchu`, `2023_Peltola_VolgaOka`, `2018_PosthNatureEcologyEvolution`, `2026_Orfanou_LBACentralEurope`), resolved `Date_BC_AD_Median = None` strings on `2026_Blocher_RomanFrontier` and `2026_Moroni_Amiternum`, and aligned `2025_Nordfors_MedievalFinland` to its primary *iScience* DOI (`10.1016/j.isci.2025.113086`).

### 2. Root-Cause Stranded Burial Recovery (`113 -> 56`, `-57` Recovered) and Matching Hardening (`scripts/build-m89-site-averages.mjs`)

- **Pre-Embargo Poseidon Preservation (`loadAadrDoiMap` & `collectPublishedExternalCids`):** Preserved strict fail-closed `blockedSampleIds` blocking on 100% of embargoed `aadr-archive` `10.1038/s41586-026-10358-1` libraries (failing closed if `--aadr-janno` is not an existing `.janno` file with a sibling `.bib` whenever `aadr-archive` records are present) while passing strictly DOI-verified `publishedExternalCids` from independent pre-embargo published 2014-2025 Poseidon Community and Minotaur packages (`2018_MathiesonNature`, `2020_AgranatTamir_LevantBA`, `2020_Marcus_Sardinia`, `2020_Fernandes_westernMediterranean`, `2022_Gretzinger_AngloSaxons`, `2025_GnecchiRuscone_CarpathianBasinHunPeriod`, excluding `aadr-ho-modern` and unverified/preprint/embargoed DOIs) so those non-embargoed libraries are no longer collaterally blocked.
- **Country-Aware Multi-Candidate `byCidAll` Lookup, Contamination Exclusion, & Same-Burial Deduplication (`loadProjections`):** Replaced single-slot short-ID overwrites (`S40` Belgium vs Nepal, `R18` India vs Italy, `mt23` Hungary vs Azerbaijan, `hol001` Czechia vs Sweden, `k1` Kyrgyzstan vs Peru, `pn13` Ireland vs Italy, `aszk1` Romania vs Hungary) with per-country `byCidAll` slots ranked by a strictly transitive `VALID_AADR_ASSESS` total preorder (`isBetterProjection`) plus highest-`snpCount` multi-CID tie-breaking (`isHigherSnpProjection`), added `COUNTRY_NAME_FIX` normalization (`Kazakhistan -> Kazakhstan`), restricted `.janno` BCE/CE sign-flip and blank-country matches to exact same-DOI authoritative matches, excluded the corrupted upstream AADR `v66.p1` `B2_B1.SG` projection (`10.3390/biology10121324`, explicitly removed at `0.0002x` coverage in White et al. 2021 Table 1), and collapsed same-burial split-track/duplicate-library collisions via `seenUpgradedProjIds` (eliminating `STRAZ_I_19`/`STRAZ_I_99`/`alh_266` split-track clones and the pre-existing `i12365 === i12367` Argentina Selknam duplicate library).
- **Multi-Token Underscore Sample ID Extraction (`candidateCidsForBurial`):** Extracted 2-, 3-, and 4-token underscore-joined trailing sample identifiers after stripping date/library suffixes (`alh_245 -> alh245`, `pt_23206_bc_24 -> pt23206`, `amm_epi_lba_1 -> ammepilba1`, `asm_s66_ad_294 -> asms66`, `kfh_2_ad_232_c -> kfh2`), upgrading `72` Blocher 2026 Migration-period Germany, `17` Psonis 2026 Amvrakia Greece, `4` Moroni 2026 Amiternum Italy, and `3` Portugal 2025 burials directly into native `OpenPCA-25` (`basisCode = 3`).
- **Remaining `56` Stranded Accounting:** Of the `56` remaining `strandedArchiveMatchedBurials`, `39` are exclusively sequenced under embargoed `10.1038/s41586-026-10358-1` (must remain blocked), `2` carry `CRITICAL` AADR assessment flags (must remain excluded), `1` is the upstream-contaminated `B2_B1.SG` row withheld per White et al. (2021) Table 1, and `14` carry cross-study date or blank-country conflicts retained on segregated legacy coordinates until primary archives reconcile them.

### 3. Rebuilt M89 `.ohge v2` Atlas Summary (`v4.6.0` vs `v4.7.0`)

| Metric | `v4.6.0` | `v4.7.0` | Delta |
|---|---:|---:|---:|
| **Active 3-Tier Ancient Anchors** | **4,756** | **4,784** | **+28** |
| Native `OpenPCA-25` Active Anchors (`basisCode = 3`) | 4,219 | 4,263 | +44 |
| Segregated Legacy G25 Active Anchors (`basisCode = 1`) | 537 | 521 | -16 (upgraded to OpenPCA-25) |
| Tier 1 / Tier 2 / Tier 3 Active Anchors | 1,351 / 813 / 2,592 | 1,361 / 814 / 2,609 | +10 / +1 / +17 |
| **Native `OpenPCA-25` Ancient Burials** | **18,317** | **18,493** | **+176** |
| Legacy Track A Ancient Burials (Total / Pool-Eligible) | 2,360 / 2,353 | 2,260 / 2,253 | -100 (-96 upgraded + 4 dup removed) |
| `strandedArchiveMatchedBurials` | 113 | 56 | -57 (-50.4%) |
| **Modern Rows (Native `OpenPCA-25` Modern Rows)** | **4,474 (700)** | **4,477 (703)** | **+3 (+3, zero cross-track dup)** |
| Total Rows / Unique Individuals (zero double-counting) | 30,656 / 70,840 | 30,706 / 70,981 | +50 / +141 |
| Canonical Zero-Orphan Peer-Reviewed DOIs | 443 | 446 | +3 |
| `.ohge v2` Shard Payload (`<= 2,600,000 B`) | 1,501,718 B (86 shards) | 1,506,183 B (86 shards) | +4,465 B (`49.05 B/row`) |
| 25D Quantization RMSE (`<= 0.00015`) | 0.0000260 | 0.0000261 | +0.0000001 |
| LOO Geodesic `k = 5` Audited Anchors / KDE Delta | 4,747 / `0.000000` | 4,775 / `0.000000` | +28 / exact `0.000000` (`maxT3 = 0.1753`) |

## Complete Per-Epoch by Per-Region Coverage Table (`v4.6.0` vs `v4.7.0`) and Published Global Ceilings

| Epoch | Region | `v4.6.0` Active Anchors | `v4.7.0` Active Anchors (T1/T2/T3) | `v4.7.0` Named Burials | `% Land <= 350 km` | Published Open Global Ceiling Notes |
|---|---|---:|---|---:|---:|---|
| `prehistoric` | `europe` | 590 | 602 (164/104/334) | 2,743 | 68.4% | +12 anchors (Cerny France 2026 + Mathieson/Lipson pre-embargo recovery) |
| `prehistoric` | `mena` | 111 | 113 (36/21/56) | 511 | 20.0% | +2 anchors; arid interior Sahara/Arabia lacks published wet-lab aDNA |
| `prehistoric` | `south_asia` | 0 | 0 (0/0/0) | 0 | 0.0% | Global published ceiling: 0 passing pre-3000 BCE autosomal 1240K burials in AADR/Poseidon |
| `prehistoric` | `east_asia` | 154 | 162 (28/27/107) | 472 | 34.7% | +8 anchors (Zeng 2025 / Siberia pre-embargo and date-offset recovery) |
| `prehistoric` | `southeast_asia` | 1 | 1 (0/0/1) | 3 | 2.4% | Tropical DNA degradation; 3 passing pre-3000 BCE Hoabinhian burials worldwide |
| `prehistoric` | `sub_saharan_africa` | 11 | 11 (0/1/10) | 24 | 3.8% | Includes Jakobsson 2025 Southern Africa; ~24 passing pre-3000 BCE burials published |
| `prehistoric` | `americas` | 52 | 52 (9/7/36) | 111 | 8.9% | Complete open AADR/Poseidon coverage including Maravall-Lopez 2026 Argentina |
| `copper_bronze` | `europe` | 801 | 807 (207/154/446) | 3,142 | 71.5% | +6 anchors (Roca-Rada 2025 Portugal + Marcus/Olalde/Mathieson pre-embargo recovery) |
| `copper_bronze` | `mena` | 134 | 134 (45/27/62) | 572 | 16.0% | Upgraded 5 Jordan Baq'ah LBA burials to native OpenPCA-25 |
| `copper_bronze` | `south_asia` | 11 | 11 (4/2/5) | 100 | 9.7% | Global open ceiling: Swat Valley + Rakhigarhi Harappan (`I6113`) + Upper Mustang |
| `copper_bronze` | `east_asia` | 282 | 282 (73/50/159) | 1,104 | 48.7% | Complete open coverage across Yellow River, Xinjiang, Mongolia, Siberia |
| `copper_bronze` | `southeast_asia` | 6 | 6 (2/1/3) | 24 | 3.5% | Global open ceiling: 24 passing 3000-800 BCE burials across Vietnam/Thailand/Laos/Malaysia |
| `copper_bronze` | `sub_saharan_africa` | 7 | 7 (0/1/6) | 20 | 5.3% | Global open ceiling: 20 passing Bronze-era burials (Kenya Kakapel/Nyarindi, Tanzania, Ethiopia, South Africa) |
| `copper_bronze` | `americas` | 53 | 53 (8/6/39) | 110 | 7.7% | Complete open coverage (Andes, Belize, Colombia, Argentina, North America) |
| `iron_age` | `europe` | 571 | 570 (160/101/309) | 2,175 | 65.1% | 17 Amvrakia Greece + 1 Sarmatian upgraded from Legacy Track A to native OpenPCA-25 |
| `iron_age` | `mena` | 74 | 74 (26/19/29) | 344 | 15.9% | 100% native OpenPCA-25; includes Bahrain Tylos, Amjadi 2025 N. Iran, Bakr Awa Iraq |
| `iron_age` | `south_asia` | 15 | 15 (7/3/5) | 51 | 9.7% | Global open ceiling: Swat Valley, Nepal Chokhopani/Mebrak, and Himachal/Himalaya |
| `iron_age` | `east_asia` | 172 | 173 (48/28/97) | 774 | 44.5% | +1 anchor; complete open coverage across Xinjiang, Mongolia, Korea, China, Japan |
| `iron_age` | `southeast_asia` | 21 | 21 (4/1/16) | 65 | 5.9% | Complete open coverage including Carlhoff 2023 Thailand and Lipson/McColl sites |
| `iron_age` | `sub_saharan_africa` | 18 | 18 (1/2/15) | 35 | 7.3% | 100% native OpenPCA-25 across East/Southern/Central Africa |
| `iron_age` | `americas` | 49 | 49 (10/5/34) | 128 | 10.6% | Complete open coverage across Peru, Mexico, Colombia, Argentina, Caribbean, US |
| `migration` | `europe` | 489 | 489 (181/62/246) | 3,572 | 60.6% | 72 Blocher 2026 Germany burials unified onto native OpenPCA-25 (eliminating split-basis duplicates) |
| `migration` | `mena` | 42 | 42 (12/10/20) | 153 | 9.1% | Includes Bahrain Sasanian, Amjadi 2025 Iran, Levant, Anatolia, Egypt |
| `migration` | `south_asia` | 5 | 5 (4/1/0) | 33 | 7.6% | Global open ceiling: Lake Roopkund A (14 c.800 CE) + Nepal Samdzong + Himachal Pradesh |
| `migration` | `east_asia` | 59 | 59 (26/8/25) | 318 | 26.1% | Upgraded 4 Berel Hunnic Kazakhstan burials (`Kazakhistan` typo fix) to native OpenPCA-25 |
| `migration` | `southeast_asia` | 20 | 20 (6/4/10) | 91 | 5.7% | Complete open coverage across Mainland and Island Southeast Asia + Micronesia |
| `migration` | `sub_saharan_africa` | 4 | 4 (1/0/3) | 35 | 3.4% | Global open ceiling: 35 passing 250-849 CE burials in open archives |
| `migration` | `americas` | 76 | 76 (10/11/55) | 168 | 10.9% | Includes Chichen Itza, Peru, Colombia Sirak 2026, Argentina Maravall-Lopez 2026 |
| `medieval` | `europe` | 356 | 357 (131/62/164) | 2,293 | 65.7% | Portugal 2025 (Santarem/Odrinhas/Islamic) + Nordfors 2025 Finland + Moroni 2026 Italy upgraded |
| `medieval` | `mena` | 29 | 29 (8/8/13) | 103 | 8.9% | Same-DOI blank-country guard preserves clean regional provenance across Levant/North Africa/Arabia |
| `medieval` | `south_asia` | 5 | 5 (3/0/2) | 14 | 9.0% | Global open ceiling: 14 passing 850-1499 CE South Asian burials worldwide (9 Roopkund A c.851-943 CE + Himalayan frontier) |
| `medieval` | `east_asia` | 66 | 66 (14/13/39) | 222 | 26.6% | Complete open coverage across Song/Yuan/Ming China, Mongolia, Korea, Siberia |
| `medieval` | `southeast_asia` | 21 | 21 (5/3/13) | 141 | 2.4% | Complete open coverage across Philippines, Indonesia, Vietnam, Micronesia, Polynesia |
| `medieval` | `sub_saharan_africa` | 12 | 12 (3/1/8) | 91 | 6.3% | 100% native OpenPCA-25 including Brielle 2023 Swahili Coast (73 named burials: 34 medieval, 39 early modern) |
| `medieval` | `americas` | 229 | 229 (69/39/121) | 841 | 17.9% | Removed duplicate AADR library `i12365 === i12367` (Selknam); includes Salazar 2023 Machu Picchu |
| `early_modern` | `europe` | 50 | 49 (16/9/24) | 276 | 39.7% | Retains indigenous 18th-c Castelo de Montemor-o-Velho T1 anchor (`n = 6`); 2 Napoleonic soldiers (`PT_22179`, `PT_22183`) strictly quarantined |
| `early_modern` | `mena` | 5 | 5 (0/0/5) | 19 | 5.3% | Global open ceiling: 19 passing 1500-1850 CE MENA burials in open archives |
| `early_modern` | `south_asia` | 1 | 1 (0/0/1) | 17 | 4.6% | 15 Roopkund B/C c.1800 CE Eastern Mediterranean travelers strictly quarantined (`isOutlier = true`) |
| `early_modern` | `east_asia` | 60 | 60 (18/8/34) | 214 | 5.1% | Complete open coverage (Qing China, Siberia, Japan, Korea); upstream AADR `B2_B1.SG` contamination excluded |
| `early_modern` | `southeast_asia` | 32 | 32 (8/6/18) | 109 | 4.8% | Complete open coverage across Oceania and Island Southeast Asia |
| `early_modern` | `sub_saharan_africa` | 15 | 15 (3/2/10) | 63 | 8.7% | Includes Brielle 2023 Swahili Coast early modern sites (39 named burials) + South Africa |
| `early_modern` | `americas` | 47 | 47 (11/7/29) | 164 | 6.4% | Complete open coverage across North, Central, Caribbean, and South America |

## Remaining Physical Ceiling

Across all `243` open Poseidon archives (`AADR v66.p1`, `AADR v66.p1`/`v62` HO Modern, `22` Minotaur packages, `215` Community Archive packages, and open 2026 PRs), `METU Nov 2026`, and `14` open primary-source 2017-2026 `CC0`/`CC-BY`/`MIT` Zenodo/Dryad/Figshare/GitHub studies, `open-human-genetics-engine v4.7.0` now projects **`18,493`** ancient named burials onto the frozen `OpenPCA-25` basis (`+12.1%` above the `16,496` passing ancient individuals in `AADR v66.p1`) and compiles **`4,784`** zero-anomaly 3-Tier site-stratum anchors (`+30.6%` above the `3,664` total archaeological sites in `AADR v66.p1`). Achieving 10x density in genuinely unsequenced sparse cells (such as Medieval South Asia with `14` published passing burials worldwide, or Migration-period Africa with `35`) is bounded strictly by wet-lab ancient genome publication and open-license (`CC0`/`CC-BY`/`MIT`) genotype deposition rather than missing aggregator ingestion.
