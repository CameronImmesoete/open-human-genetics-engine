---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-23
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `25,745` rows (`21,302` Track A with calibrated 25D coordinates, `4,443` Track B with `coords: null`) covering `77,334` individuals, of which `27,918` are ancient. It compiles to `93` shards plus a shared dictionary at `1,203,270 B` (`46.74 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. An unreleased Wave 3C build still counted `180`: one pool of `56`, a county-wide pool of `42`, five pools of `4`, and `62` individual pins of the same burials. This release counts `74`.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, and by grave code only when the code is unambiguous within the same study, site, and sex.
2. `scripts/m89-archive-reconcile.mjs` lets named pins (rows for one identified burial) claim their person first. Two pins that name one person become one. A grave number that the archives do not list uses up one of the people published for that site.
3. `scripts/m89-pool-overlap.mjs` finds averages that restate named pins. For pools of up to five people it searches for the exact pins whose average matches. For larger pools it compares the pool with the average of all pins in the same group. The pins stay unless they cover less than half of the pool, and they inherit the citation of the pool they replace.
4. Remaining pools keep only as many people as are unclaimed at their site and date. A pool with none left is removed.
5. Pools from studies outside the archives also give way to pins that share their place or group label.
6. Burials known only from a preprint are held back.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts every refusal under a named reason.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. The table counts changes to the unreleased Wave 3C build.

| Change | Rows | Individuals |
| :--- | ---: | ---: |
| `same-person:removed` | 587 | 587 |
| `preprint-only:removed` | 423 | 434 |
| `archive-count:removed` | 2,683 | 9,875 |
| `archive-count:reduced` | 305 | 1,539 |
| `inside-larger-pool:removed` | 100 | 100 |
| `named-overlap:removed` | 332 | 1,826 |
| Harvested | 699 | 699 |

### Why small groups with a shared label remain

Hundreds of small groups share a label with named pins, but a shared label does not prove overlap. Averages that restate pins match them to within `0.0003`, and no other group came closer than `0.0013`. A test of `395` four-person strata with enough nearby pins found no match, so they were kept as other people from the same cemeteries. The test cannot see a group that shares only some of its members with the pins.

## Known limits

- These checks can miss a duplicate. `5,489` ancient rows (`9,011` individuals) match nobody in the ledger, including `1,355` rows from studies the archives do not hold. `3,173` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Another `618` rows, nearly all modern, cite the AADR dataset itself, and modern rows have no ledger.
- The archives hold `20,067` unique ancient individuals, which caps how far this corpus can grow from them.
- Averages that repeated named pins are gone, and single burials stay out of density surfaces. KDE-active rows fall from `4,934` in `v3.4.2` to `3,051`. Ancient KDE-active rows with coordinates fall from `2,121` to `746`, so ancient maps show fewer points than in `v3.4.2`.
- Harvested people have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 3,017 | 502 -> 460 | 1 -> 0 | 539 -> 568 | 8 -> 4 | 60 -> 27 | 155 -> 114 | 4,560 -> 4,190 |
| `copper_bronze` | 3,862 -> 3,194 | 708 -> 548 | 49 -> 70 | 1,184 -> 1,269 | 33 -> 28 | 46 -> 25 | 161 -> 119 | 6,043 -> 5,253 |
| `iron_age` | 2,238 -> 1,989 | 384 -> 340 | 96 -> 66 | 743 -> 803 | 72 -> 62 | 51 -> 35 | 191 -> 131 | 3,775 -> 3,426 |
| `migration` | 2,132 -> 3,276 | 169 -> 144 | 27 -> 30 | 234 -> 293 | 79 -> 85 | 38 -> 23 | 234 -> 188 | 2,913 -> 4,039 |
| `medieval` | 1,925 -> 2,334 | 114 -> 103 | 37 -> 28 | 271 -> 236 | 113 -> 98 | 96 -> 74 | 816 -> 675 | 3,372 -> 3,548 |
| `early_modern` | 135 -> 264 | 15 -> 16 | 12 -> 17 | 30 -> 213 | 63 -> 102 | 55 -> 66 | 141 -> 135 | 451 -> 813 |
| `modern` | 1,289 -> 1,244 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,476 |
| Total | 14,876 -> 15,318 | 2,871 -> 2,492 | 1,147 -> 1,098 | 3,627 -> 3,987 | 572 -> 582 | 881 -> 751 | 1,854 -> 1,517 | 25,828 -> 25,745 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 3,440 | 832 -> 526 | 1 -> 0 | 860 -> 647 | 8 -> 4 | 73 -> 27 | 220 -> 120 | 7,932 -> 4,764 |
| `copper_bronze` | 9,070 -> 4,435 | 1,726 -> 707 | 129 -> 94 | 3,285 -> 1,775 | 52 -> 41 | 74 -> 25 | 248 -> 133 | 14,584 -> 7,210 |
| `iron_age` | 5,095 -> 2,674 | 875 -> 430 | 364 -> 152 | 1,368 -> 1,045 | 121 -> 64 | 66 -> 37 | 293 -> 168 | 8,182 -> 4,570 |
| `migration` | 7,902 -> 4,200 | 322 -> 179 | 57 -> 34 | 589 -> 412 | 188 -> 94 | 86 -> 32 | 351 -> 239 | 9,495 -> 5,190 |
| `medieval` | 6,646 -> 3,320 | 263 -> 125 | 84 -> 47 | 625 -> 421 | 358 -> 126 | 247 -> 119 | 1,885 -> 1,060 | 10,108 -> 5,218 |
| `early_modern` | 316 -> 321 | 15 -> 16 | 19 -> 17 | 43 -> 255 | 89 -> 125 | 110 -> 77 | 274 -> 155 | 866 -> 966 |
| `modern` | 13,451 -> 12,656 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,416 |
| Total | 48,418 -> 31,046 | 12,665 -> 9,451 | 9,656 -> 8,949 | 14,099 -> 11,366 | 3,131 -> 2,688 | 9,943 -> 9,406 | 5,968 -> 4,428 | 103,880 -> 77,334 |

## KDE-active rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 353 -> 121 | 48 -> 21 | 0 -> 0 | 42 -> 13 | 0 -> 0 | 4 -> 0 | 13 -> 2 | 460 -> 157 |
| `copper_bronze` | 446 -> 98 | 99 -> 23 | 9 -> 7 | 137 -> 49 | 3 -> 1 | 4 -> 0 | 11 -> 1 | 709 -> 179 |
| `iron_age` | 308 -> 95 | 48 -> 11 | 6 -> 1 | 65 -> 30 | 3 -> 1 | 3 -> 1 | 15 -> 5 | 448 -> 144 |
| `migration` | 375 -> 149 | 23 -> 5 | 1 -> 0 | 37 -> 14 | 7 -> 3 | 6 -> 4 | 17 -> 5 | 466 -> 180 |
| `medieval` | 309 -> 124 | 14 -> 3 | 2 -> 1 | 30 -> 14 | 14 -> 2 | 8 -> 4 | 78 -> 18 | 455 -> 166 |
| `early_modern` | 16 -> 18 | 0 -> 0 | 0 -> 0 | 2 -> 13 | 5 -> 8 | 3 -> 3 | 17 -> 6 | 43 -> 48 |
| `modern` | 535 -> 494 | 447 -> 395 | 539 -> 524 | 380 -> 336 | 99 -> 96 | 281 -> 273 | 72 -> 59 | 2,353 -> 2,177 |
| Total | 2,342 -> 1,099 | 679 -> 458 | 557 -> 533 | 693 -> 469 | 131 -> 111 | 309 -> 285 | 223 -> 96 | 4,934 -> 3,051 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
