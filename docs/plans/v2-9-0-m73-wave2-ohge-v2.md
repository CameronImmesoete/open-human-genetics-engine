---
title: Release v2.9.0 Plan (M73 Phase B Wave 2, M89 .ohge v2 Codec, and N21-GEN-03 Security Gates)
audience: both
last_reviewed: 2026-12-21
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v2.9.0 Implementation Plan

## Objective

Ship `open-human-genetics-engine` `v2.9.0` with zero runtime dependencies, `0 B` eager root First-Load JS regression (`dist/index.js <= 1,200 B`, `prior59 <= 2,875,391 B`, `v2.2` lazy JS `<= 85,000 B`), and strict G25-free transitive-AST isolation across all G25-free subpaths.

## Deliverables

1. **M73 Phase B Wave 2 Unified `.ohge` v1 Shards (`m73-2`):**
   - Register the `2` `H17-A-10` peer-reviewed primary DOIs in `src/m64Citations.ts`: `10.1038/nature14558` (Fu et al. 2015, *Nature*) and `10.1093/molbev/msad182` (Gerber et al. 2023, *Molecular Biology and Evolution*), bringing `M64_CITATIONS` from `343` to `345` (`60` net-new DOIs, `0` orphan lookups across all M64 and M73 shards).
   - Add `scripts/build-m73-ohge-shards.mjs`, `src/m73Manifest.ts`, `src/m73Loader.ts`, and `94` compiled `.ohge` v1 shards under `shards/m73/` (`48` unified Track A shards `991,126 B` + `46` deduplicated G25-absent Track B shards `149,031 B` = `1,140,157 B <= 1,200,000 B`) delivering `17,756` zero-preprint, zero-duplicate peer-reviewed cohorts (`15,548` Track A + `2,208` Track B) and `87,236` exact shard individuals across all `7` epochs.
   - Prune Ignore, kinship, contamination, preprint, and country-centroid leaks at build time in `scripts/build-m73-ohge-shards.mjs`, and extend `scripts/check-archaeogenetics.mjs` Gate 5 to verify SHA-256 SRI, `0` Ignore/contamination/centroid/embargo/preprint/cross-track-duplicate leaks, exact shard-sum individual parity, `0` C14-epoch violations, `0` Morocco-in-Spain pins, Africa latitude `<= 22.5 N`, `100%` Roopkund KDE quarantine, and exact `0.000000` `n = 1` KDE surface delta across all `94` M73 shards.
2. **M89 `.ohge v2` Columnar Binary Codec (`src/ohgeV2.ts`, `src/ohgeDecode.ts`):**
   - Add `src/ohgeV2.ts` (`<= 450` LOC, zero runtime deps, G25-free pure TypeScript) and `formatVersion = 2` dispatch in `src/ohgeDecode.ts` while preserving `100%` `formatVersion = 1` backward compatibility.
   - Implement Morton2D-sorted quantized `scale = 10,000` 25D/16D planes with windowed nearest-neighbor prediction and adaptive Golomb-Rice bit-packing (exact theoretical 25D RMSE `<= 0.00015`), delta-zigzag `Int24` lat/lon (`1e-4 deg`), varint C14 dates, 1-byte bitfield flags, lexicographically sorted front-coded UTF-8 local dictionaries, global cross-shard shared dictionary (`shared-dict.ohge`), and 7-layer CRC-32 + synchronous SHA-256 integrity checks achieving `<= 36 B/cohort` on real Track A cohorts.
3. **`N21-GEN-03` Security and Hygiene Gates (`scripts/check-no-genomes.mjs`, `scripts/check-bin-loc-ratchet.mjs`):**
   - Wire `npm run check:no-genomes` (`<= 220` LOC, format-agnostic fail-closed raw-genome and opaque-archive detector with zero consumer genetics vendor brand globs) and `npm run check:bin-loc` (`<= 120` LOC, `bin/` monolith LOC ratchet) into `npm run check:all` and `scripts/check-repo-policy.mjs`.
4. **Four-Way Sync (`2.9.0`):**
   - Sync `package.json` (`139` exports), `package-lock.json`, `src/manifest.ts`, `src/corpusShards.ts`, `src/licenseMeta.ts` (`36` datasets), `CITATION.cff`, `CHANGELOG.md`, `README.md`, `AGENTS.md`, `docs/STATE.md`, and `docs/QUALITY_CONTRACT.md`, plus `tests/ohgeV2AndM73.test.mjs`.

## Validation

- `npm run check:all` (9 chained gates: `lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:archaeogenetics`, `check:no-genomes`, `check:bin-loc`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/ohgeV2AndM73.test.mjs`
- `npm pack --dry-run`
- `gitleaks protect --staged --no-banner`
