---
title: Engine v2.6.1 Cycle 8 Probe Beta Hardening Plan
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.6.1 Cycle 8 Probe Beta Hardening Plan

## Goal

Ship surgical release `open-human-genetics-engine v2.6.1` (`m28-20`) closing all `6` verified findings (`H8-B-01` through `H8-B-06`: `1` `P0`, `3` `P1`, `2` `P2`) from the Cycle 8 Probe Beta adversarial audit while keeping `0 B` eager root First-Load JavaScript (`FLJS`), `dependencies: {}`, `prior59 <= 2,875,391 B`, Studio 12/13 lazy JS `<= 110 KB`, Language Atlas lazy JS `<= 85 KB`, M64 lazy JS `<= 110 KB`, `v2.2` lazy JS `<= 85 KB`, Studio 11 lazy JS `<= 120 KB`, and all `G1..G9` territory plausibility gates green.

## Fixes Implemented

1. **`H8-B-01` (`P0`, Root & Shard Embargoed DOI Cleanup):** Removed embargoed DOI `10.1038/s41586-026-10358-1` (`G25_CITATIONS.akbari2026`) from `src/citations.ts`, removed `AkbariReichNature2026` overrides and `Akbari2026Published_G25.txt` ingestion from `scripts/build-aadr-v17-corpus.mjs`, `scripts/build-prehistoric-atlas.mjs`, and `scripts/fetch-poseidon-ydna.mjs`, and added fail-closed `EMBARGOED_DOIS` guards inside both ETL scripts (including override-DOI normalization). Re-attributed `251` of the `312` referencing cohorts (`74` prehistoric, `133` Europe, `25` MENA, `8` South Asia, `11` East Asia) to their Harvard Dataverse AADR `v66.p1` `First publication` peer-reviewed DOIs (adding Crossref-verified `aadr_vandenbrink2017` `10.1080/00758914.2017.1368204` for `Israel_MLBA_I2062`, retaining `380` zero-orphan `G25_CITATIONS`). Excluded all `61` embargo-only cohorts lacking an unembargoed primary DOI (`3` core replaced 1-for-1 with zero overlap by promoting verified non-embargoed Europe Migration cohorts + `58` Europe shard cohorts) plus `5` newly exposed `n=1` shard outliers (`m35-2` modeled bullseye and Wave 5 `K=6` MAD gates), yielding `11,912` clean core-epoch cohorts (`70,139` individuals, `2,971` Y-DNA-enriched shard cohorts; `1,326` prehistoric cohorts / `4,199` individuals intact; `prior59` at `2,869,941 B <= 2,875,391 B`) and locking a permanent `EMBARGOED_DOI_SET` assertion across all `6` core exported citation tables (`G25_CITATIONS`, `TRAIT_CITATIONS`, `MTDNA_CITATIONS`, `HAPLOGROUP_CITATIONS`, `TRAIT_MAP_CITATIONS`, and `HISTORICAL_FIGURE_CITATIONS`) in `tests/engine.test.mjs`.
2. **`H8-B-02` (`P1`, Ghost Ancestors 53-Bit Precision & `g = 1..50`):** Replaced `genealogicalSlots * (1 - ghostProbability)` in `src/ghostAncestors.ts` with `g === 1 ? 2 : genealogicalSlots * (-Math.expm1(-expectedAutosomalBlocks / genealogicalSlots))` so `expectedGeneticAncestors <= expectedAutosomalBlocks` holds to full IEEE-754 float64 precision at `g = 38..50`, and raised the `maxGeneration` / `--max-gen` ceiling from `40` to `50` across `src/ghostAncestors.ts`, `bin/g25-cli.mjs`, and `bin/g25-mcp.mjs`.
3. **`H8-B-03` (`P1`, Paleodiet Endmember Bounds & Overflow Guard):** Constrained `c3Endmember` and `c4Endmember` in `src/paleodietCnv.ts` (`computeC4DietFraction`) to `[-40, 5]` (matching `delta13C`) and rejected non-finite `span = c4Endmember - c3Endmember` with `RangeError`.
4. **`H8-B-04` (`P1`, CLI Fail-Closed Flag & Positional Parsing):** Hardened `parseArgv` and `runCli` in `bin/g25-cli.mjs` to reject unknown single-dash tokens (`UNKNOWN_FLAG`), reject stray positional arguments (`UNKNOWN_ARGUMENT`), and throw `MISSING_FLAG_VALUE` before consuming `-h`, `-v`, or a known `--flag` such as `--json` or `--json=1`, preserving structured JSON stderr while still accepting negative numeric values.
5. **`H8-B-05` (`P2`, Uniform MCP `null` Rejection):** Added schema-driven top-level and array-element `null` rejection inside `executeTool` in `bin/g25-mcp.mjs` for all properties whose JSON Schema `type` does not permit `null` (retaining `ohge_frame_migration`'s explicitly nullable `enforceChronology` contract from `H4-A-17`), guaranteeing consistent `isError: true` across all `8` Studio 12 and 13 MCP tools.
6. **`H8-B-06` (`P2`, Signed Zero Normalization):** Normalized `-0` inputs and signed differences (`val === 0 ? 0 : val` and `(a - b) || 0`) before freezing returned objects across Studio 12 and 13 (`src/geneLanguageEntropy.ts`, `src/domesticateComigration.ts`, `src/adnaTaphonomy.ts`, `src/recombinationAtlas.ts`, and `src/ancientPathogens.ts`; combined lazy JS `92,496 B <= 110 KB`).

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage >= 85%`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/studio12And13.test.mjs tests/rsidExplorer.test.mjs tests/ohgeV1AndM64.test.mjs tests/languageAtlasAndM383.test.mjs`
- `npm pack --dry-run` verifying `dist/*.js`, `dist/*.d.ts`, `shards/m64/*.ohge`, `LICENSE`, `NOTICE`, and `CITATION.cff`
- `gitleaks protect --staged --no-banner`
- Independent `code-review-swarm` (`CODE >= 95/100 PASS`, `PROSE >= 95/100 PASS`, `0` Critical/High/Medium)
