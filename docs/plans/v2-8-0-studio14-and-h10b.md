---
title: Engine v2.8.0 Plan - Studio 14 Frontier Genetics Modules (m70-2) and Cycle 10 Probe Beta Hardening (H10-B-01..04)
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.8.0 Plan: Studio 14 Frontier Genetics (`m70-2`) and Cycle 10 Probe Beta Hardening (`H10-B-01..04`)

## Scope and Invariants

Ship `open-human-genetics-engine v2.8.0` delivering three strictly lazy pure-TypeScript Studio 14 frontier genetics modules (`src/argTreeExplorer.ts`, `src/archaicDeserts.ts`, `src/selectionSvLab.ts`, `6` dual subpath exports `122 -> 128`) and resolving all four engine findings from Hunter Cycle 10 Probe Beta (`H10-B-01` through `H10-B-04`) at `0 B` eager root First-Load JS (`dist/index.js` unchanged at `1,176 B`, Studio 14 combined lazy JS `40,323 B <= 45,000 B`, `prior59` at `2,873,889 B <= 2,875,391 B`, `v2.2` lazy JS at `82,361 B <= 85,000 B`, Language Atlas lazy JS at `83,129 B <= 85,000 B`, zero runtime dependencies).

## Deliverables

1. **Studio 14 Frontier Genetics Modules (`m70-2`, `3` modules, `6` dual subpaths, `19` unique verified DOIs, `21/21` golden vectors):**
   - `src/argTreeExplorer.ts` (`./arg-tree-explorer`, `./argTreeExplorer`, `14,576 B <= 15 KB`, `Apache-2.0`): deterministic seeded Mulberry32 Hudson (1983) coalescent-with-recombination simulator (`n <= 12` haplotypes), minimal succinct edge table, canonical `minLeaf`-ordered Newick formatting + `explicitNewickBytes`, SPR transition counter, compression ratio, TMRCA profile, and `expectedAncestralBreakpoints`.
   - `src/archaicDeserts.ts` (`./archaic-deserts`, `./archaicDeserts`, `12,003 B <= 14 KB`, `CC-BY-4.0` + `Apache-2.0`): exponential recombination tract-length decay (`r in [1e-6, 0.1]`, `generations >= 1 + 1e-9`), radiocarbon-anchored `45..49 ka` pulse date inversion (`26..32 yr/gen` sensitivity), logistic purifying-selection ODE (`-Math.expm1`, continuous `1 - p0` analytical limit when `s * generations < 1e-15`), and the `5` canonical modern human Neanderthal introgression deserts including the Zlatý kůň `chr1` retention caveat.
   - `src/selectionSvLab.ts` (`./selection-sv-lab`, `./selectionSvLab`, `13,744 B <= 16 KB`, `CC-BY-4.0` + `Apache-2.0`): discrete diploid Wright-Fisher time-variant directional selection `s(t)` and dominance `h` integrator (`4` canonical unembargoed presets; zero embargoed DOIs) paired with Schloissnig et al. (2025, `10.1038/s41586-025-09290-7`) matched short-read SV medians (`9,963` African / `8,540` Non-African) and `summarizeSvClassBlindSpots` across `5` SV classes.
   - Register `Studio14CanonicalDatasetId` inside compressed `LICENSE_META_Z64` (`src/licenseMeta.ts`, `33` total datasets, `CanonicalDatasetId` untouched at `9`), export `EMBARGOED_DOI_SHA256_SET` from `src/ohgeDecode.ts`, and wire fail-closed CLI commands (`45` total) and MCP tools + `g25_*` aliases (`39` total) via lazy `bin/shard-loader.mjs` loaders.
2. **Cycle 10 Probe Beta Engine Hardening (`m28-24`, `H10-B-01` through `H10-B-04`):**
   - `H10-B-01` (`src/alternativeModernEras.ts`): enforce `https://` URLs (`/^https:\/\/\S+$/`) on source and manifest URLs across both `"A26\n"` and JSON decoders, enforce non-empty strings on A26 source `name`, `m1900Specs`, `m2026Tuples`, and `m1900Manifest` text fields, and reject non-array `baseModern` with `RangeError` in `buildAlternativeModernPopulations`.
   - `H10-B-02` (`src/languageAtlas.ts`): enforce strictly increasing `midpointCe` across consecutive epoch checkpoints and non-negative integer counts on all `3` `tier3Attestation` elements inside `buildInternalIndex`.
   - `H10-B-03` (`src/languageAtlasShard.ts`): clear `iso` (`""`) on `fam_prehistoric_substrates` so `lookupLanguageByIso6393('xpi')` maps exclusively to `lang_pictish`, and relocate the umbrella centroid from Scotland `[57.1, -3.2]` to Central Europe `[47.0, 8.0]` (`496/496` land PASS, preserving Machado CVD floors).
   - `H10-B-04` (`bin/g25-mcp.mjs`, `bin/g25-cli.mjs`): reject `rawArgs === null` in MCP `executeTool` and forward validated `{ tier, scope, attestation }` options into `getLanguageNodesByEpoch(resolution.effectiveEpoch, ...)` in `mode="year"` across both MCP and CLI.

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/studio14.test.mjs`
- `npm pack --dry-run --json` and `gitleaks protect --staged --no-banner`
