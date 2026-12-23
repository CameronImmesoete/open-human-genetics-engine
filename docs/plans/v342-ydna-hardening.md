---
title: Release v3.4.2 Y-DNA Shard Normalization and Hardening Plan
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v3.4.2 Y-DNA Shard Normalization and Hardening Plan

## Objective

Permanently fix four verified Y-DNA and display-label defects (`m95-5`) across all `96` M89 `.ohge v2` shards (`shards/m89/`), the shard compiler (`scripts/build-m89-ohge-v2-shards.mjs`), and the runtime Y-DNA shard/map builders (`src/yCladeNormalizer.ts`, `src/haplogroups.ts`, `src/shardDecode.ts`, `src/advancedMaps.ts`), then lock permanent fail-closed gates inside `scripts/check-archaeogenetics.mjs` and `tests/v342YdnaHardening.test.mjs`.

## Scope (`m95-5`)

1. **Canonical ISOGG-to-SNP Y-DNA Normalizer (`src/yCladeNormalizer.ts`):** Pure, zero-import, G25-free leaf module re-exported by `src/haplogroups.ts` and shared across build-time shard compilation and runtime decoding (`src/shardDecode.ts`, `src/haplogroups.ts`). Strips trailing `~`, `?`, `*`, `+`, `.`, and mutation/exclusion suffixes, maps raw long-form ISOGG paths (`R1b1a1b1a1a2a1a1a1*` -> `R1b-DF27`, `R1b1a1b1a1a1b1a1a` -> `R1b-U106`, `R1b1a1b1a1a2c*` -> `R1b-L21`, `R1b1a1b1a1a2b*` -> `R1b-U152`, `R1a1a1b*` -> `R1a-M458`/`R1a-Z280`/`R1a-Z284`/`R1a-Z93`, `I1a*` -> `I1-M253`, `I2a1a1*` -> `I2a1a-M26`, `I2a1a2b*` -> `I2a-L621`, `I2a1b1*` -> `I2a2a-M223`, `O3*` -> `O2-M122`, `N3*` -> `N1c-Tat`, `C3*`/`Cα` -> `C2-M217`, etc.) into the `38` canonical non-Other `HAPLOGROUP_SUBCLADE_KEY` IDs, drops numeric/sample-ID/basal-root garbage keys, and merges colliding keys to exact unity (`1.0000`).
2. **Modern Single-Male `100%` Y-DNA Spike Clearing and Zero-Other Map Firewall:** Clears incomplete `ySubcladeShares` on modern M89 pooled cohorts (`n >= 5`) carrying only a single Y-DNA clade at `>= 99%` (including Basque `v2_mod_eur_213`, Orcadian `v2_mod_eur_1162`, Japanese `v2_mod_eas_273`, Ami `v2_mod_eas_485`, and Uyghur `v2_mod_eas_8`) while retaining their 25D G25 autosomal coordinates intact. Excludes `Other >= 0.99` points from `computeHaplogroupMapPoints` and `computePredominantYdnaMap` across macro, subclade, and ancestral granularities.
3. **Doubled Leading Country Prefix Deduplication (`dedupeLeadingCountryPrefix`):** Strips repeated single-word and multi-word leading country prefixes (`"France France Basque (n=10)"` -> `"France Basque (n=10)"`, `"Central African Republic Central African Republic Biaka (n=6)"` -> `"Central African Republic Biaka (n=6)"`, `"France France.LN.SG_p3300BCE (n=3)"` -> `"France.LN.SG_p3300BCE (n=3)"`) across all `96` `.ohge v2` shards.
4. **Permanent Fail-Closed Invariant Gates (`scripts/check-archaeogenetics.mjs`, `tests/v342YdnaHardening.test.mjs`):** Asserts `0` raw long-form ISOGG or non-canonical Y-DNA keys across `shared-dict.ohge` and all `96` shards, `0` `Other >= 0.99` Y-DNA rows across shards and runtime Y-DNA map modes, `0` modern `n >= 5` single-clade `100%` Y-DNA spikes, and `0` doubled leading country prefixes.

## Rebuilt Wave 3B Shard Totals

- `96` `.ohge v2` shards (`49` Track A `1,011,314 B` / `20,280` cohorts / `85,167` individuals + `47` Track B `153,860 B` / `5,548` cohorts / `18,713` individuals) + `shared-dict.ohge` (`43,387 B`) = **`1,208,561 B <= 1,250,000 B`** (`46.79 B/cohort`, saving `6,057 B` vs `v3.4.1`).
- **`25,828`** unique cohorts, **`103,880`** exact unique individuals, **`432`** canonical zero-preprint zero-orphan DOIs, 25D RMSE `0.0000298 <= 0.00015`, exact `0.000000` `n < 3`/outlier KDE delta, `0 B` eager root FLJS for M89 shards/loader (`dist/index.js` unchanged at `1,176 B`; eager root leaf `dist/yCladeNormalizer.js` imported by `src/haplogroups.ts`, `prior59 <= 2,875,391 B`), and `26/26` G25-free firewalled subpaths.

## Verification

- `tests/v342YdnaHardening.test.mjs` (`3/3` RED-to-GREEN suites covering `m95-5`)
- Full `npm run check:all` (`9/9` gates), `node --disallow-code-generation-from-strings`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`
