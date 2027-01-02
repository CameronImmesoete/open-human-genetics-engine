---
title: "v4.15.0 GA4GH DUO v2.0 Machine-Readable Consent & Transitive Cohort-Pooling Policy Auditor"
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.15.0 GA4GH DUO v2.0 Machine-Readable Consent & Transitive Cohort-Pooling Policy Auditor

## Objective

Ship a pure zero-dependency ES2022 GA4GH Data Use Ontology (`DUO v2.0`) machine-readable consent and transitive cohort-pooling policy pre-screen module under strictly lazy dual subpaths `./ga4gh-duo-auditor` and `./ga4ghDuoAuditor` (`0 B` eager root FLJS, G25-free transitive closure, `<= 360` LOC, `+0` `bin/` LOC).

## Design Summary

- **Module:** `src/ga4ghDuoAuditor.ts` (`<= 360` LOC, `0` Node/DOM imports, `0` G25/cohort imports).
- **Exact Semilattice Algebra:** `normalizeDuoPolicy` and `meetDuoPolicies` implement the commutative, associative, idempotent DUO v2.0 meet (`C_pool = meet_i C_i`) over base permissions (`NRES > GRU > HMB > DS(MONDO) > BOTTOM`), orthogonal `GSO` (`DUO:0000016`), and modifiers (`NPUNP`, `PUB`, `MOR` latest ISO date, `GS` region-set intersection with conflict flag, `RTN`).
- **Transitive Cohort-Pooling Audit (`auditCohortPooling`):**
  - Blocks `GRU ^ NPUNP` commercial redistribution and cites exact offending `studyId`s.
  - Enforces inclusive moratorium boundaries (`evaluationDateIso <= moratoriumUntil` blocked; post-expiration allowed).
  - Fails closed on unrecognized `DUO:*` CURIEs, missing/invalid `MONDO:NNNNNNN` scopes on `DUO:0000007`, unmatched `DS` disease scopes, geographic restriction conflicts, and read-only `EMBARGOED_DOI_SET` matches from `src/ohgeDecode.ts`.
  - Emits deterministic W3C JSON-LD 1.1 / ODRL compatibility receipts with FIPS 180-4 SHA-256 digests (`ohgeCrypto.ts`) and mandatory `pre_screen_only: true` + `legal_disclaimer` fields.
- **Provenance & Budgets:**
  - `4` peer-reviewed zero-preprint DOIs registered in `GA4GH_DUO_CITATIONS`, `src/licenseMeta.ts` (`54` total datasets), and `scripts/check-archaeogenetics.mjs` (`41` zero-preprint DOI tables).
  - `v2.2` lazy JS bundle stays `<= 85,000 B`; `package.json` exposes `188` subpath exports; `bin/` remains unchanged at `9,152` LOC (`62` CLI commands, `56` MCP tools).

## Verification

- `tests/ga4ghDuoAuditor.test.mjs` verifies semilattice laws, commercial/moratorium/geographic/disease-scope/unknown-CURIE/embargo fail-closed paths, W3C ODRL receipt determinism, `<= 360` LOC, `0 B` FLJS, G25-free closure, and `v2.2 <= 85 KB`.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
