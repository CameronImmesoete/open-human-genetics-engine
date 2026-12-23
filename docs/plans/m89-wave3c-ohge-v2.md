---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-23
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `26,298` rows (`21,808` Track A with calibrated 25D coordinates, `4,490` Track B with `coords: null`) covering `78,564` individuals, of which `29,147` are ancient. It compiles to `93` shards plus a shared dictionary at `1,220,282 B` (`46.40 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, and an unreleased Wave 3C build counted `180` from one pool of `56`, a county-wide pool of `42`, and individual pins of the same burials.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, and by grave code only when the code is unambiguous within the same study, site, and sex.
2. `scripts/m89-archive-reconcile.mjs` lets named pins claim their person first. A grave number that the archives do not list uses up one of the people published for that site.
3. Unnamed pools keep only as many people as remain unclaimed at their site and date. A pool with none left is removed.
4. Studies outside the archives are compared with the corpus's own pins. Where a pool and its pins overlap, the larger of the two stays.
5. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts every refusal under a named reason.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change.

| Change | Rows | Individuals |
| :--- | ---: | ---: |
| `same-person:removed` | 489 | 489 |
| `archive-count:removed` | 2,738 | 10,347 |
| `archive-count:reduced` | 305 | 1,537 |
| `named-overlap:removed` | 192 | 605 |
| `inside-larger-pool:removed` | 140 | 140 |
| Harvested | 702 | 702 |

## Known limits

- The ledger can only check what the archives publish. `4,183` Track A rows still cite the AADR data descriptor instead of a study, and modern rows have no equivalent ledger, so neither group is certified free of duplicates.
- The archives hold about `20,000` unique ancient individuals, so a tenfold increase is not available from them.
- Pools that repeated pinned burials are gone, and single burials stay out of density surfaces. KDE-active rows fall from `4,934` in `v3.4.2` to `3,112`.
- Harvested people have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 3,033 | 502 -> 461 | 1 -> 0 | 539 -> 569 | 8 -> 4 | 60 -> 27 | 155 -> 114 | 4,560 -> 4,208 |
| `copper_bronze` | 3,862 -> 3,208 | 708 -> 556 | 49 -> 70 | 1,184 -> 1,274 | 33 -> 28 | 46 -> 25 | 161 -> 119 | 6,043 -> 5,280 |
| `iron_age` | 2,238 -> 2,412 | 384 -> 348 | 96 -> 66 | 743 -> 796 | 72 -> 67 | 51 -> 35 | 191 -> 131 | 3,775 -> 3,855 |
| `migration` | 2,132 -> 3,269 | 169 -> 144 | 27 -> 30 | 234 -> 294 | 79 -> 86 | 38 -> 23 | 234 -> 188 | 2,913 -> 4,034 |
| `medieval` | 1,925 -> 2,362 | 114 -> 103 | 37 -> 28 | 271 -> 236 | 113 -> 99 | 96 -> 74 | 816 -> 726 | 3,372 -> 3,628 |
| `early_modern` | 135 -> 264 | 15 -> 16 | 12 -> 17 | 30 -> 215 | 63 -> 102 | 55 -> 66 | 141 -> 136 | 451 -> 816 |
| `modern` | 1,289 -> 1,244 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 502 | 156 -> 155 | 4,714 -> 4,477 |
| Total | 14,876 -> 15,792 | 2,871 -> 2,509 | 1,147 -> 1,098 | 3,627 -> 3,989 | 572 -> 589 | 881 -> 752 | 1,854 -> 1,569 | 25,828 -> 26,298 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 3,458 | 832 -> 530 | 1 -> 0 | 860 -> 655 | 8 -> 4 | 73 -> 27 | 220 -> 120 | 7,932 -> 4,794 |
| `copper_bronze` | 9,070 -> 4,638 | 1,726 -> 710 | 129 -> 94 | 3,285 -> 1,863 | 52 -> 41 | 74 -> 25 | 248 -> 134 | 14,584 -> 7,505 |
| `iron_age` | 5,095 -> 3,168 | 875 -> 434 | 364 -> 152 | 1,368 -> 1,073 | 121 -> 69 | 66 -> 37 | 293 -> 168 | 8,182 -> 5,101 |
| `migration` | 7,902 -> 4,313 | 322 -> 182 | 57 -> 34 | 589 -> 412 | 188 -> 95 | 86 -> 32 | 351 -> 239 | 9,495 -> 5,307 |
| `medieval` | 6,646 -> 3,493 | 263 -> 125 | 84 -> 47 | 625 -> 431 | 358 -> 126 | 247 -> 119 | 1,885 -> 1,130 | 10,108 -> 5,471 |
| `early_modern` | 316 -> 321 | 15 -> 16 | 19 -> 17 | 43 -> 257 | 89 -> 125 | 110 -> 77 | 274 -> 156 | 866 -> 969 |
| `modern` | 13,451 -> 12,656 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,090 | 2,697 -> 2,553 | 52,713 -> 49,417 |
| Total | 48,418 -> 32,047 | 12,665 -> 9,465 | 9,656 -> 8,949 | 14,099 -> 11,502 | 3,131 -> 2,694 | 9,943 -> 9,407 | 5,968 -> 4,500 | 103,880 -> 78,564 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
