---
title: "v4.18.0 IEEE 2791-2020 BioCompute Object (BCO v1.4.2) Compiler & Offline Validator"
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.18.0 IEEE 2791-2020 BioCompute Object (BCO v1.4.2) Compiler & Offline Validator

## Objective

Ship a strictly lazy, zero-dependency, G25-free, zero-COEP/WASM pure ES2022 IEEE 2791-2020 BioCompute Object (`BCO v1.4.2`) compiler and offline schema/semantic validator under dual subpaths `./biocompute-bco` and `./biocomputeBco` (`0 B` eager root FLJS, `+0 B` in `v2.2`, `<= 410` LOC, `+0` `bin/` LOC via `src/toolRegistryV5.ts`), composed directly over `src/provenance.ts` with zero duplicate redaction or JCS plumbing.

## Design Summary

- **Module:** `src/biocomputeBco.ts` (`402 <= 410` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports).
- **Direct Composition over `src/provenance.ts`:** Reuses `buildProvenanceEnvelope`, `sanitizeProvenanceParameters`, `canonicalizeJson`, `normalizeProvenanceTimestamp`, and `sha256Utf8Hex` (backed by `src/ohgeCrypto.ts`) with zero duplicated OS-path, email, secret, or raw-genome redaction logic.
- **IEEE 2791-2020 / BCO v1.4.2 Compiler (`compileBioComputeBco`):** Emits deeply frozen, `-0`-normalized `provenance_domain`, `usability_domain` (with mandatory `NON_CLINICAL_BCO_USABILITY_NOTICE`), `description_domain`, `execution_domain` (zero host OS env vars), `parametric_domain` (derived from redacted `envelope.parameters` and `envelope.solverParameters`), `io_domain`, `error_domain` (`empirical_error` and `algorithmic_error`), and exact RFC 8785 JCS SHA-256 `etag` over the IEEE 2791-2020 domain payload.
- **Fail-Closed Bioethics Guard & Offline Validator (`assertNoClinicalOverclaim`, `validateBioComputeBco`):** Negation-aware O(N) guard rejecting affirmative FDA-clearance, 510(k), CE-IVD/IVDR, CLIA diagnostic, clinical/medical diagnosis, and treatment-prescription overclaims; zero-throw offline validator checking all 7 domains, RFC 3339 UTC timestamp ordering, contributor roles, prototype-pollution/cycle guards, unredacted path/email/secret leaks, and exact JCS SHA-256 `etag` integrity.
- **CLI/MCP & Provenance:** Registered strictly inside `src/toolRegistryV5.ts` (`+0` `bin/` LOC; `64` CLI commands, `58` MCP tools); `4` Crossref-verified DOIs (`10.5334/dsj-2026-024`, `10.1093/database/baab008`, `10.1093/bib/bbad375`, `10.1371/journal.pbio.3000099`) enrolled in `scripts/check-archaeogenetics.mjs` (`44` zero-preprint DOI tables); `src/licenseMeta.ts` untouched (`+0 B` `v2.2` at `84,920 <= 85,000 B`, `56` datasets); `194` subpath exports.

## Verification

- `tests/biocomputeBco.test.mjs` (`4` tests) verifies direct `src/provenance.ts` composition and redaction carry-through, deterministic RFC 8785 JCS SHA-256 `etag` & tamper failure, `assertNoClinicalOverclaim` affirmative rejection & negation allowance, offline BCO v1.4.2 schema/semantic/cycle validation, 4-mode CLI & STDIO MCP dispatch, `<= 410` LOC, `0 B` FLJS, `+0 B` `v2.2`, and `+0` `bin/` LOC.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
