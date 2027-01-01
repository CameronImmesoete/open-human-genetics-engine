---
title: Release v4.13.0 Zero-COEP Pure-TS Bit-Packed PBWT and RaPID2 IBD Haplotype Index
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.13.0: Zero-COEP Pure-TS Bit-Packed PBWT and RaPID2 IBD Haplotype Index

## Objective

Ship a strictly lazy, G25-free, zero-COEP, zero-WASM pure-ES2022 bit-packed Positional Burrows-Wheeler Transform (`PBWT`) haplotype-panel matcher and seeded `RaPID2` error-tolerant IBD consensus detector (`src/pbwtHaplotypeIndex.ts`, `429 <= 440` LOC, `./pbwt-haplotype-index` and `./pbwtHaplotypeIndex`), wired into `src/toolRegistryV5.ts` at **`+0` `bin/` LOC** (`9,152 / 12,000` unchanged).

## Algorithmic Scope and Explicit Excisions

1. **Bit-Packed `Uint32Array` `O(M*N)` PBWT Indexing and Queries (`buildPbwtIndex`, `findPbwtLongMatches`, `queryPbwtSetMaximal`):**
   - Grounded in Shakya et al. (2025, `10.1177/15578666251385570`), capped at `M <= 4,096` haplotypes, `N <= 16,384` biallelic sites, and `<= 32 MiB` working RAM with preallocated flat `Int32Array` sweep buffers (zero per-site heap allocations).
   - Implements exact `L`-long maximal match reporting and Durbin Algorithm 5 out-of-panel set-maximal haplotype queries verified `100%` set-for-set against `O(M^2*N)` brute-force oracles.
   - **Explicit Excision:** Durbin's dynamic run-length doubly-linked skiplist GBWT (`10.1177/15578666261495122`) is strictly omitted (`dynamicSkiplistGbwtExcised: true`).
2. **Seeded `RaPID2` Random-Projection Error-Tolerant IBD Consensus (`detectRapid2Ibd`):**
   - Grounded in Tang et al. (2026, `10.1093/bioadv/vbag078`), projecting `R` independent seeded (`mulberry32`) window-sampled sub-panels, running exact PBWT matching per projection, retaining `>= c` consensus segments above `minLengthCm`, and reporting exact log-space analytical binomial false-positive upper bounds and expected true-segment retention probabilities under `genotypingErrorRate`.
   - Includes `NON_CLINICAL_FDA_POLICY_NOTICE` and `personal_upload` educational close-kinship guard.
3. **Zero-Copy Transferable `ArrayBuffer` Snapshots (`serializePbwtSnapshot`, `deserializePbwtSnapshot`):**
   - Little-endian `"PBWT"` v1 binary envelope with IEEE CRC-32 checksum over header and body bytes, strict dimension/length/context/monotonicity/UTF-8 JSON validation, failing closed with `RangeError` on truncation or corruption.

## Verification

- `tests/pbwtHaplotypeIndex.test.mjs` (`5` tests; `41` test files / `519` total tests): `100%` brute-force oracle equivalence on `M = 32, N = 256` phased panels (`L`-long and `10` diverse Algorithm 5 queries), planted `4.0 cM` `1%`-noise IBD recovery with empirical FP below analytical bound, transferable `ArrayBuffer` bit-exact round-trip and corruption rejection, `0 B` eager root FLJS, G25-free closure, `v2.2` lazy JS `<= 85,000 B`, `52` `licenseMeta` datasets, `39` zero-preprint DOI tables, and CLI/MCP dispatch via `src/toolRegistryV5.ts` at `+0` `bin/` LOC.
- Full local gates: `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
