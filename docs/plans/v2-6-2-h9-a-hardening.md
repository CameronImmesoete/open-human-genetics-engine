---
title: Engine v2.6.2 Cycle 9 Probe Alpha Hardening Plan
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.6.2 Cycle 9 Probe Alpha Hardening Plan

## Goal

Ship surgical release `open-human-genetics-engine v2.6.2` (`m28-21`) resolving all `7` verified findings (`H9-A-01` through `H9-A-07`: `4` `P1` and `3` `P2`) from Hillclimb Hunter Cycle 9 Probe Alpha while maintaining `0 B` eager root First-Load JavaScript (`FLJS`), `dependencies: {}`, `114` unchanged `package.json` subpath exports, `prior59` at `2,873,387 B <= 2,875,391 B` (`2,004 B` headroom), Language Atlas lazy JS at `82,946 B <= 85,000 B`, and all `G1..G9` territory plausibility gates green.

## Fixes Implemented

1. **`H9-A-01` (`P1`, Localized Single-Composite `modern_2026` Suppression):** Updated `src/territories.ts` and `src/advancedMaps.ts` so whole-country `extraModern` shard purging applies only when a country has multiple sub-national `modern_2026` composites (`countryCompCount2026 > 1`). Single-composite countries bound `extraModern` suppression to a localized `2.5 deg` radius (`5.0 deg` for base cohorts, keeping `CODE-M3` `mod_uzbek` suppression intact while retaining `mod_persian` in southern Iran even without shard data). Restores Shiraz, Kerman, Bandar Abbas, and Mashhad to `Western Iranic & Kurdish`, Zahedan to `Eastern Iranic & Pamir`, and Karachi, Hyderabad (Sindh), and Quetta to `Northwest Indo-Aryan & Dardic` (`Eastern Iranic & Pamir` on periphery), locked permanently in `tests/territoryPlausibilityAudit.test.mjs`.
2. **`H9-A-02` (`P1`, Native Subgroups for `m2026_myanmar`, `m2026_sudan`, & `m2026_sudan_sahel`):** Extended `ConstituentTuple`, `Compact2026Tuple`, and the `"A26\n"` compact codec in `src/alternativeModernEras.ts` with optional per-constituent `subgroupOverride` and tuple `declaredSubgroup` fields. `m2026_myanmar` now resolves to `Tibeto-Burman (Mainland SEA)` (`56%`, `0%` `Tai-Kadai`) keeping Mandalay and Naypyidaw `Tibeto-Burman (Mainland SEA)`, and `m2026_sudan` (`42%`) plus `m2026_sudan_sahel` (`43%`) resolve to `Sahelian, Nubian & Sudanese Arab` (`0%` `Horn of Africa`) keeping Dongola, El-Obeid, and Khartoum authentic across all scopes.
3. **`H9-A-03` (`P1`, Fail-Closed `ohge_language_atlas` / `language-atlas` Validation):** Hardened `bin/g25-mcp.mjs` (`ohge_language_atlas`, `validateOptionalString`, and `validateIntRange`) and `bin/g25-cli.mjs` (`cmdLanguageAtlas`) to reject `null` explicitly on every typed argument before calling range/string helpers, fail closed when `nodeId` / `--node-id` is empty in `mode="concordance"`, and validate all supplied filter parameters (`tier`, `epoch`, `scope`, `attestation`, `glottocode`, `iso`, `query`, `yearCe`, `limit`) upfront before returning in `summary`, `year`, or `concordance` modes.
4. **`H9-A-04` (`P1`, `fam_eskaleut` Rename & Substring-Aware M60 Gate):** Renamed the Arctic Tier 1 family identifier to `fam_eskaleut`, recompiled `src/languageAtlasShard.ts` deterministically via `scripts/build-language-atlas-shard.mjs`, and aligned `M60_FORBIDDEN_RE` in both `scripts/build-language-atlas-shard.mjs` and `tests/languageAtlasAndM383.test.mjs` with `src/ohgeDecode.ts` to scan `node.id` and `cs.id` with full substring and CamelCase awareness (`0` M60 violations across all `496` nodes and `8` concordance cases).
5. **`H9-A-05` (`P2`, Decoder & Query Helper Hardening):** Hardened `src/languageAtlasShard.ts` (`typeof payloadZ64 === 'string'` and `try/catch` around `JSON.parse` throwing `RangeError`), `src/languageAtlas.ts` (`GLOTTOCODE_RE`, `ISO6393_RE`, `HEX_RE`, `wcag` and rim contrast in `[4.5, 21]`, unique checkpoint IDs, `anc` chronology order, and `RangeError` on `null`/non-object/array `options` in `getLanguageNodesByEpoch` and `searchLanguageAtlas`), and `src/alternativeModernEras.ts` (`typeof payloadZ64 === 'string'`, `try/catch` JSON parse, unknown `era` and `null`/non-object `options` rejection in `buildAlternativeModernPopulations`, bounded `lat`/`lon`, positive `(0, 1]` weights, valid `surveyYear`, forbidden prototype-key rejection across A26 tables, and tightened `ALTERNATIVE_MODERN_ERAS_MAX_INFLATED_BYTES = 81_920`).
6. **`H9-A-06` (`P2`, Eager FLJS & `prior59` Headroom):** Preserved `0 B` eager root FLJS (`dist/index.js` unchanged at `1,176 B`), kept all `114` `package.json` subpath exports intact, and held `prior59` at `2,873,387 B <= 2,875,391 B` (`2,004 B` headroom) with Language Atlas lazy JS at `82,946 B <= 85,000 B`.
7. **`H9-A-07` (`P2`, Neutral Substrate Umbrella, Zero Cross-Family Glottocode Collisions, & Old Prussian `early_modern` Bridge):** Renamed the prehistoric substrate Tier 1 umbrella to `fam_prehistoric_substrates` (`"Unclassified Prehistoric and Ancient Substrates"`, Glottolog 5.4 `uncl1493`), assigned `uncl1493` to `sub_iso_neolithic_substrates` and its four pre-literate substrate entries (`lang_old_europe_neolithic`, `lang_pre_greek_aegean`, `lang_indus_harappan`, `lang_north_euro_substrate`) while keeping `pict1238` exclusively on `sub_iso_pictish` and `lang_pictish` (eliminating both `drav1251` and `mino1236` cross-family collisions and removing the substrate exemption from the collision gate), and extended `early_modern` (`1500 to 1850 CE`) bridge inclusion in `src/languageAtlas.ts` to late-medieval-to-early-modern extinctions (`firstCe` in `[1300, 1850]`), bringing `lang_old_prussian` (1545 to 1561 CE catechisms, surviving to ~1700 CE) cleanly into `early_modern` (`315` active nodes).

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage >= 85%`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/languageAtlasAndM383.test.mjs tests/territoryPlausibilityAudit.test.mjs tests/engine.test.mjs tests/vectorCodec.test.mjs tests/terminologyPolicy.test.mjs`
- `npm pack --dry-run` verifying `dist/*.js`, `dist/*.d.ts`, `shards/m64/*.ohge`, `LICENSE`, `NOTICE`, and `CITATION.cff`
- `gitleaks protect --staged --no-banner`
- Independent `code-review-swarm` (`CODE >= 95/100 PASS`, `PROSE >= 95/100 PASS`, `0` Critical/High/Medium)
