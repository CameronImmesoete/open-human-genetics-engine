---
title: Release v4.8.2 (Infrastructure Wave) CRAM v3.0/3.1 (.crai), 5'/3' Deamination Gate, Joint chrM/chrY, and Fast Pre-Review Linter
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.8.2 (Infrastructure Wave): CRAM v3.0/3.1 (`.crai`), 5'/3' Deamination Authenticity Gate, Joint chrM/chrY Calling, and Fast Pre-Review Linter

## Objective

Extend the zero-binary pure-Python INSDC range-fetch `OpenPCA-25` projector (`scripts/bam-pileup-project-openpca25.py`) with bounded 4-to-6-worker parallel streaming, pure-Python CRAM v3.0/3.1 (`.crai`) slice decoding, a fail-closed 5'/3' post-mortem deamination authenticity gate, simultaneous chrY and chrM uniparental haplogroup calling in one streaming pass, a fast deterministic pre-review linter (`scripts/check-pre-crs.mjs`), and updated public Apache-2.0 engineering governance in `docs/QUALITY_CONTRACT.md` Section 9 (`0 B` eager root FLJS, `0 B` compiled runtime delta).

## Delivered Changes

1. **Pure-Python CRAM v3.0/3.1 + `.crai` Reader (`scripts/ohge_cram_reader.py`):**
   - Grounded in Bonfield (2022, *Bioinformatics*, `10.1093/bioinformatics/btac010`) with zero third-party pip dependencies.
   - Implements bomb-guarded single- and multi-member BGZF `.crai` 6-column TSV parsing and minimal coalesced container byte-span computation (`parse_crai_index`, `compute_crai_target_spans`).
   - Implements CRC-32-verified CRAM v3.0/3.1 file definitions, ITF-8/LTF-8 codecs, container/block parsing for `raw(0)`, `gzip(1)`, `bzip2(2)`, and `lzma(3)` blocks (with cumulative container raw-byte and `liblzma` memory caps), SAM `@SQ` header parsing (requiring `LN == 16569` for rCRS `chrM`), full Compression Header (`RN`, `TD`, Tag Encoding Map) and slice decoding (`CF & 0x01 == 0` -> missing QUAL `255`; embedded reference, built-in rCRS chrM, or slice-fetched `.fai`-indexed local reference FASTA), and fail-closed `UnsupportedCramCodecError` (for `rANS_4x8`, `rANS_Nx16`, `arith`, `fqzcomp`, `tok3`, and unknown codecs) plus `MissingCramReferenceError`.
2. **5'/3' Post-Mortem Deamination Authenticity Gate and Joint chrY/chrM Calling (`scripts/ohge_pmd_uniparental.py`):**
   - Grounded in Ginolhac et al. (2011, `10.1093/bioinformatics/btr347`), Renaud et al. (2015, `10.1186/s13059-015-0776-0`), van Oven (2015, `10.1016/j.fsigss.2015.09.155`), and Ralf et al. (2018, `10.1093/molbev/msy080`), 100% pure Python stdlib.
   - Extracts BAM `MD:Z` tags, chrM rCRS reference alignments, and CRAM reference alignments into biological 5'->3' read coordinates (`flag & 0x10` strand-aware) and rejects unauthenticated modern contamination fail-closed (`>= 2` damaged terminal reads + rate + interior-control excess) unless explicitly flagged `modern` or `udg_full` with a validated non-preprint non-embargoed primary DOI, emitting plain-text high-contrast `[PASS]`/`[EXEMPT]`/`[FAIL]` diagnostics.
   - Calls canonical Y-DNA haplogroups across OHGE's verified 28-SNP GRCh37 `YDNA_SNP_PANEL` (damage-trimmed, transitive parent-conflict guarded, suppressed for female burials) and decodes OHGE's SHA-256-verified MIT PhyloTree 17.3 rCRS backbone (`src/phylotreeAuditorShard.ts`) for simultaneous chrM Kulczynski calling and `depth >= 4` heteroplasmy contamination auditing from the same streamed alignment.
3. **Bounded Parallel Multi-Sample Harvester & Atomic Checkpointing (`scripts/bam-pileup-project-openpca25.py`):**
   - Caps parallel workers to `1..6` (`--workers`, default `4`) with polite per-host semaphore bounding (`--max-per-host`, default `4`), multi-interval `.bai`/`.crai` coalescing covering `chr1..chr22`, `chrY`, and `16,569 bp` `chrM` while skipping `chrX` and unmapped tails, `32,768`-SNP chunked `< 15 MiB`/worker single-sample Gram projection, `fsync`-flushed external JSONL appends (jailed outside the repository), and atomic temp-rename `.checkpoint.json` resume state.
4. **Fast Pre-Review Linter & Public Engineering Governance (`scripts/check-pre-crs.mjs`, `package.json`, `docs/QUALITY_CONTRACT.md`):**
   - Adds diff-scoped pre-review command `npm run check:pre-crs` running code hygiene, repo/Apache-2.0/NOTICE/CITATION/frontmatter/M60/brand policy, raw-genome/binary-magic checks, `bin/` LOC ratchet, public-leak checks, and in-memory Python `compile()` syntax verification (`--full` for whole-repo sweeps).
   - Codifies Section 9 in `docs/QUALITY_CONTRACT.md` and preserves all existing `86` M89 `.ohge v2` shards (`v4.8.1` corpus snapshot untouched; Wave 1 multi-hundred/thousand global harvest follows in `v4.9.0`).

## Verification

- `python scripts/bam-pileup-project-openpca25.py --self-test`
- `npm run check:pre-crs`
- `npm run check:all`
- `npm run check:spatial-coverage`
- `gitleaks protect --staged --no-banner`
