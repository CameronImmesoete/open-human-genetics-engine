---
title: "v4.19.0 MLCommons Croissant v1.0 & RAI v1.0 Exporter & Offline Validator"
audience: both
last_reviewed: 2027-01-02
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.19.0 MLCommons Croissant v1.0 & RAI v1.0 Exporter & Offline Validator

## Objective

Ship a strictly lazy, zero-dependency, G25-free, zero-COEP/WASM pure synchronous ES2022 MLCommons Croissant v1.0 and Responsible AI (`RAI v1.0`) W3C JSON-LD 1.1 exporter and offline structural validator under dual subpaths `./croissant-rai` and `./croissantRai` (`0 B` eager root FLJS, `+0 B` in `v2.2`, `<= 410` LOC, `+0` `bin/` LOC via `src/toolRegistryV5.ts`).

## Design Summary

- **Module:** `src/croissantRai.ts` (`<= 410` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports, `0` demographic raster imports).
- **W3C JSON-LD 1.1 Croissant v1.0 + RAI Compiler (`compileCroissantRaiDescriptor`):** Compiles OHGE OpenPCA-25 `M89_SHARD_MANIFEST` shard catalogs (with optional deterministic filtering by `epochs`, `worldScopes`, `tracks`, and `maxShards` plus optional `extraFiles`) into deeply frozen, `-0`-normalized JSON-LD 1.1 `sc:Dataset` descriptors declaring `conformsTo` both `http://mlcommons.org/croissant/1.0` and `http://mlcommons.org/croissant/RAI/1.0`.
- **Synchronous `FileObject` SHA-256, `FileSet`, & Foreign-Key Graph:** Computes synchronous pure-TypeScript FIPS 180-4 SHA-256 digests via `src/ohgeCrypto.ts` (`computeFileObjectSha256`, `computeCroissantDescriptorSha256`), emits `cr:FileObject` distribution entries for `shared-dict.ohge` and all selected `.ohge` v2 shards plus a `cr:FileSet` (`fileset/m89-ohge-v2`) binding all selected shards, and links three `cr:RecordSet` tables (`rs/basis` with segregated `openpca25_1kgp_hgdp_sgdp_v1` vs `official_g25_25d` rows, `rs/shards`, and `rs/cohorts` bound to `fileset/m89-ohge-v2`) with typed `cr:Field` definitions, primary keys, and three cross-table `references` foreign keys.
- **Manifest-Derived & Caller-Supplied `rai:dataBiases` (`deriveManifestDataBiases`):** Computes quantitative regional sampling skew, temporal epoch skew, and reference-basis/quarantine counts directly from `M89_SHARD_MANIFEST`, merging sanitized caller-supplied bias and limitation notes through `src/provenance.ts` redaction rules.
- **Zero-Throw Offline Structural Validator (`validateCroissantRaiDescriptor`):** Validates JSON-LD `@context`, `conformsTo`, required Dataset/RAI fields (including HTTPS `url` and `rai:dataCollectionType`), `cr:FileObject` SHA-256 and `https://` URLs, `cr:FileSet` `containedIn` references, `cr:RecordSet` and `cr:Field` uniqueness/types/`source.fileObject`/`source.fileSet`/`source.extract.column`, non-empty `RecordSet.key`, inline `data` rows, foreign-key referential integrity (rejecting dangling and self-referencing FKs), optional descriptor SHA-256 integrity, prototype-pollution/cycle/depth/non-JSON guards, and chunked provenance leak hygiene.
- **CLI/MCP & Provenance:** Registered strictly inside `src/toolRegistryV5.ts` (`+0` `bin/` LOC; `65` CLI commands, `59` MCP tools); `2` Crossref-verified DOIs (`10.1145/3650203.3663326`, `10.52202/079017-2610`) enrolled in `scripts/check-archaeogenetics.mjs` (`45` zero-preprint DOI tables); `src/licenseMeta.ts` untouched (`+0 B` `v2.2` at `84,920 <= 85,000 B`, `56` datasets); `196` subpath exports.

## Verification

- `tests/croissantRai.test.mjs` (`6` tests) verifies deterministic full and filtered M89 catalog compilation, synchronous `src/ohgeCrypto.ts` SHA-256 parity against Node crypto, foreign-key and RAI compilation, adversarial offline validator rejection (tampered SHA-256, dangling/self-referencing FKs, broken `FileObject` refs, invalid `dataType`, missing RAI, prototype pollution, cycles, sensitive leaks), 4-mode CLI & STDIO MCP dispatch, `<= 410` LOC, `0 B` FLJS, `+0 B` `v2.2`, and `+0` `bin/` LOC.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
