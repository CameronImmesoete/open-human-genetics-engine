---
title: "v4.17.0 GSC MIxS v6 (MIxS-aDNA) & minISA / ISA-JSON v1.0 FAIR Conformance Auditor"
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.17.0 GSC MIxS v6 (MIxS-aDNA) & minISA / ISA-JSON v1.0 FAIR Conformance Auditor

## Objective

Ship a strictly lazy, zero-dependency, G25-free pure ES2022 GSC MIxS v6 (`MIxS-aDNA`) + SPAAM AncientMetagenomeDir metadata conformance auditor and lossless `minISA / ISA-JSON v1.0` exporter/validator under dual subpaths `./mixs-isa-auditor` and `./mixsIsaAuditor` (`0 B` eager root FLJS, `<= 410` LOC, zero COEP/WASM, `+0` `bin/` LOC).

## Design Summary

- **Module:** `src/mixsIsaAuditor.ts` (`398 <= 410` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports).
- **Mandatory Core vs. Supplementary Partition (Zero Fabricated Defaults):**
  - **Core OHGE-Native `.ohge` Fields (`12` fields):** `lat`, `lon`, `country`, `site`, `dateMeanCe`, `cal14cMinCe`, `cal14cMaxCe`, `snpCount1240k`, `doi`, `spdx`, `sourceArchive`, `enaAccession`.
  - **Optional Supplementary Sample-Sheet & `v4.8.5` `adnaPmdAuthentication.ts` Fields (`8` fields):** `samp_mat_process`, `env_broad_scale`, `env_local_scale`, `env_medium`, `skeletal_element`, `endogenous_dna_pct`, `pmd_5p_ct`, `contamination_mle`.
  - Absent supplementary fields are reported honestly as `"not_present_in_ohge_shard"` with zero fabricated `ENVO` or UDG placeholder values, producing distinct `coreCompletenessScore` and `fullFairScore` (`0..100`) bit-identical under row permutation.
- **Fail-Closed Validation (`auditMixsAdnaCohort`):** Enforces `ENVO:NNNNNNNN` CURIEs, WGS-84 coordinate bounds (`|lat| <= 90, |lon| <= 180`), monotonic radiocarbon intervals (`cal14cMinCe <= cal14cMaxCe <= 2027` and `dateMeanCe` containment), commercial-safe SPDX allowlist, INSDC/ENA accession syntax, `PREPRINT_DOI_RE`, and read-only `EMBARGOED_DOI_SET` (`src/ohgeDecode.ts`).
- **Lossless minISA / ISA-JSON v1.0 (`exportIsaJsonV1`, `validateIsaJsonV1`):** Emits canonically sorted, FIPS 180-4 SHA-256-sealed (`src/ohgeCrypto.ts`) ISA-JSON v1.0 bundles and independently re-audits characteristics, completeness scores, allowlisted categories, and `bundleSha256` on validation.
- **Provenance & Budgets:** `5` Crossref-verified DOIs (`10.1038/s41597-021-00816-y`, `10.3897/bdj.11.e112420`, `10.1038/s43705-022-00092-w`, `10.1038/s41597-020-00641-9`, `10.1038/nbt.1823`) enrolled in `src/licenseMeta.ts` (`56` datasets, `v2.2` lazy JS `84,920 <= 85,000 B`) and `scripts/check-archaeogenetics.mjs` (`43` tables); `192` subpath exports; `+0` `bin/` LOC (`9,152 / 12,000`).

## Verification

- `tests/mixsIsaAuditor.test.mjs` (`4` tests) verifies `100/100` complete-record scoring and lossless `exportIsaJsonV1 -> validateIsaJsonV1` round-trip + tamper rejection, zero-fabrication `"not_present_in_ohge_shard"` core-only audits, fail-closed malformed `ENVO`/inverted C14/`|lat|>90`/preprint/embargo/prototype-key rejections, row-permutation bit-identity, `<= 410` LOC, `0 B` FLJS, and `v2.2 <= 85 KB`.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
