---
title: Release v3.4.1 Cycle 21 Probe Alpha Hardening Plan
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v3.4.1 Cycle 21 Probe Alpha Hardening Plan

## Objective

Fix all `10/10` verified Hillclimb Hunter Cycle 21 Probe Alpha findings (`H21-A-01..10`) across the `v3.4.0` M89 Wave 3B `.ohge v2` shards and the `v3.3.0` pure-TypeScript modules (`src/structuredCoalescentIicr.ts`, `src/adnaCaptureBias.ts`, `src/ohgeV2.ts`, `src/m89Citations.ts`), add permanent fail-closed archaeogenetic invariants to `scripts/check-archaeogenetics.mjs`, and ship `open-human-genetics-engine` `v3.4.1` with `0 B` eager root FLJS and `26/26` G25-free firewalled subpaths.

## Scope (`10/10` Fixes)

1. **`H21-A-01` (Geographic Routing and Coordinates):** Use Unicode-aware boundaries in `AMERICAS_COUNTRY_SIGN_FLIP_RE` so Croatian `Općina Perušić` never matches `Peru`, repair sign-flipped Croatian and Icelandic longitudes, expand Orkney `(59.28, -2.43)` `Gre` to `United Kingdom`, and route `Iraq / Syria`, South Caucasus, `West Africa`, `Kyrgyzstan`, and mainland Southeast Asia cohorts into their true regional shards.
2. **`H21-A-02` (Prehistoric Cross-Wired Vectors):** Remove the cross-wired prehistoric Track A cohorts carrying medieval or Iron Age 25D G25 vectors from short sample-ID collisions and lock a permanent prehistoric cross-wire gate.
3. **`H21-A-03` (Truncated Display Prefixes):** Rewrite `display` inside `scripts/build-m89-ohge-v2-shards.mjs` whenever a 3-letter country prefix or normalized country name expands, eliminating all `750` truncated prefixes and recovering zero-byte `dKind = 0` template compression.
4. **`H21-A-04` (Cross/Within-Track Dedup and `(n=K)` Parity):** Broaden `SAMPLE_ID_TOKEN_RE`, deduplicate within-track sample IDs and exact quantized 25D G25 vectors, deduplicate cross-track `(country, site, groupId)` triples across all epochs, and strip stale embedded `(n=K)` suffixes so `display (n=K)` always matches `row.n`.
5. **`H21-A-05` (Date Sanity and C14 Span Guardrails):** Re-date Belgian Holy Roman Empire (`1450 CE`), `260 CE` Battle of Mursa (`260 CE`), negative-date `Roman_Empire-Late_Antiquity` (`325 CE`), and single explicit `<= 6000 BP` fallback cohorts to their true epochs, clean misleading embedded site-series tokens overridden by `_pYYYY(B)CE`, fix the `-24562` Zongri C14 typo to `-2456`, and cap non-prehistoric C14 spans at `<= 5,000` years.
6. **`H21-A-06` (Encoding, Citation Entities, Countries, and Haplogroups):** Strip and reject ASCII control characters (`< 0x20` and `0x7F`), HTML-unescape `M89_CITATIONS` (`&amp;` -> `&`), normalize `5` country typos and `6` separator-duplicate country groups, and reject trailing `?` and `Other` haplogroup keys in `HAPLO_PH_RE`.
7. **`H21-A-07` (Reversible `O(K)` SMC-Prime Transition):** Replace the non-reversible `rProb[i] / tau[i]` kernel in `src/structuredCoalescentIicr.ts` with the exact reversible continuous-time SMC-prime generator `Q` (`pi[i] * Q[i][j] === pi[j] * Q[j][i]`) propagated via precomputed-weight `O(K)` prefix/suffix uniformization (`K = 16, L = 2000` under `20 ms`, exact `1 Mb` independence, unbiased panmictic `Ne = 15,000` MLE).
8. **`H21-A-08` (Epoch-2 Conditional Hazard Without Underflow):** Evaluate Epoch-2 conditional hazard in log-space (`m = 0`) and via normalized `condMat` squaring (`m > 0`) inside `src/structuredCoalescentIicr.ts` so survival underflow never produces phantom `1e12` IICR spikes, and scale the Epoch-2 cap above valid `Ne > 1e12`.
9. **`H21-A-09` (`adnaCaptureBias` Underflow and Panel Validation):** Remove the `1e-300` floor causing `1e-5` `udiProtectionFoldReduction` inversion on subnormal hop rates, add analytical UDI/combinatorial fold formulas when `residual` underflows to `0`, enforce `sharedOverlapFraction <= minActivePanelCoverage`, and require non-empty string `panelId`.
10. **`H21-A-10` (`.ohge v2` Encoder and `m89Citations` Decoder Validation):** Reject duplicate row IDs, invalid haplogroup share maps, and mismatched `epoch`/`worldScope` during `encodeOhgeV2Shard`, and validate `r[1..4]` types and integer year bounds in `decodeM89CitationsPayload`.

## Rebuilt Wave 3B Shard Totals

- `96` `.ohge v2` shards (`49` Track A `1,000,302 B` / `20,280` cohorts / `85,167` individuals + `47` Track B `152,608 B` / `5,548` cohorts / `18,713` individuals) + `shared-dict.ohge` (`61,708 B`) = **`1,214,618 B <= 1,250,000 B`** (`47.03 B/cohort`).
- **`25,828`** unique cohorts, **`103,880`** exact unique individuals, **`432`** canonical zero-preprint zero-orphan DOIs, 25D RMSE `0.0000298 <= 0.00015`, and exact `0.000000` `n < 3`/outlier KDE delta.

## Verification

- `tests/v341H21Hardening.test.mjs` (`14/14` RED-to-GREEN regression tests covering `H21-A-01..10`)
- Full `npm run check:all` (`9/9` gates), `node --disallow-code-generation-from-strings`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`
