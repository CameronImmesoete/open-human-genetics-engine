---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-24
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `25,545` rows (`21,209` Track A with calibrated 25D coordinates, `4,336` Track B with `coords: null`) covering `76,666` individuals, of which `27,250` are ancient. It compiles to `93` shards plus a shared dictionary at `1,197,273 B` (`46.87 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. An unreleased Wave 3C build still counted `180`: one pool of `56`, a county-wide pool of `42`, five pools of `4`, and `62` individual pins of the same burials. This release counts `74`.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, by samples that the archives state are one skeleton, and by grave code only when the code is unambiguous within the same study, site, and sex. It also corrects sites that an archive places wrongly.
2. `scripts/m89-archive-reconcile.mjs` lets named pins (rows for one identified burial) claim their person first. Two pins that name one person become one. A grave number that the archives do not list uses up one of the people published for that site.
3. `scripts/m89-pool-overlap.mjs` finds averages that restate named pins. For pools of up to five people it searches for the exact pins whose average matches. For larger pools it compares the pool with the average of all pins in the same group. The pins stay unless they cover less than half of the pool, and they inherit the citation of the pool they replace.
4. Remaining pools keep only as many people as are unclaimed at their site and date. A pool with none left is removed. Averages from `10.1038/s41586-025-09064-1` count against people of any study, because the archives file its genomes under later papers.
5. Pools from studies outside the archives also give way to pins that share their place or group label.
6. Burials known only from a preprint are held back.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts every refusal under a named reason.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. The table counts changes to the unreleased Wave 3C build.

| Change | Rows | Individuals |
| :--- | ---: | ---: |
| `same-person:removed` | 644 | 644 |
| `preprint-only:removed` | 423 | 434 |
| `archive-count:removed` | 2,749 | 10,189 |
| `archive-count:reduced` | 317 | 1,732 |
| `inside-larger-pool:removed` | 81 | 81 |
| `named-overlap:removed` | 323 | 1,844 |
| Harvested | 607 | 607 |

### Why small groups with a shared label remain

Hundreds of small groups share a label with named pins, but a shared label does not prove overlap. Averages that restate pins match them to within `0.0003`. Among the groups of two to six people that remain, none comes closer than `0.0036`. That includes `400` small strata with enough nearby pins, so they were kept as other people from the same cemeteries. The test cannot see a group that shares only some of its members with the pins.

## Known limits

- These checks can miss a duplicate. `5,446` ancient rows (`8,526` individuals) match nobody in the ledger, including `1,453` rows from studies the archives do not hold. `3,011` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Another `618` rows, nearly all modern, cite the AADR dataset itself, and modern rows have no ledger.
- The archives hold `19,638` unique ancient individuals, which caps how far this corpus can grow from them.
- Averages that repeated named pins are gone, and single burials stay out of density surfaces. KDE-active rows fall from `4,934` in `v3.4.2` to `3,030`. Ancient KDE-active rows with coordinates fall from `2,121` to `728`, so ancient maps show fewer points than in `v3.4.2`.
- Harvested people have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,972 | 502 -> 460 | 1 -> 0 | 539 -> 562 | 8 -> 4 | 60 -> 26 | 155 -> 114 | 4,560 -> 4,138 |
| `copper_bronze` | 3,862 -> 3,163 | 708 -> 546 | 49 -> 69 | 1,184 -> 1,269 | 33 -> 28 | 46 -> 25 | 161 -> 119 | 6,043 -> 5,219 |
| `iron_age` | 2,238 -> 1,951 | 384 -> 341 | 96 -> 64 | 743 -> 795 | 72 -> 62 | 51 -> 35 | 191 -> 131 | 3,775 -> 3,379 |
| `migration` | 2,132 -> 3,264 | 169 -> 142 | 27 -> 27 | 234 -> 293 | 79 -> 84 | 38 -> 22 | 234 -> 162 | 2,913 -> 3,994 |
| `medieval` | 1,925 -> 2,318 | 114 -> 103 | 37 -> 26 | 271 -> 234 | 113 -> 103 | 96 -> 74 | 816 -> 675 | 3,372 -> 3,533 |
| `early_modern` | 135 -> 262 | 15 -> 16 | 12 -> 17 | 30 -> 213 | 63 -> 97 | 55 -> 66 | 141 -> 135 | 451 -> 806 |
| `modern` | 1,289 -> 1,244 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,476 |
| Total | 14,876 -> 15,174 | 2,871 -> 2,489 | 1,147 -> 1,090 | 3,627 -> 3,971 | 572 -> 581 | 881 -> 749 | 1,854 -> 1,491 | 25,828 -> 25,545 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 3,385 | 832 -> 526 | 1 -> 0 | 860 -> 641 | 8 -> 4 | 73 -> 26 | 220 -> 120 | 7,932 -> 4,702 |
| `copper_bronze` | 9,070 -> 4,294 | 1,726 -> 704 | 129 -> 93 | 3,285 -> 1,771 | 52 -> 41 | 74 -> 25 | 248 -> 133 | 14,584 -> 7,061 |
| `iron_age` | 5,095 -> 2,425 | 875 -> 431 | 364 -> 150 | 1,368 -> 1,042 | 121 -> 64 | 66 -> 37 | 293 -> 168 | 8,182 -> 4,317 |
| `migration` | 7,902 -> 4,070 | 322 -> 177 | 57 -> 31 | 589 -> 412 | 188 -> 93 | 86 -> 31 | 351 -> 210 | 9,495 -> 5,024 |
| `medieval` | 6,646 -> 3,291 | 263 -> 125 | 84 -> 45 | 625 -> 419 | 358 -> 131 | 247 -> 119 | 1,885 -> 1,060 | 10,108 -> 5,190 |
| `early_modern` | 316 -> 316 | 15 -> 16 | 19 -> 17 | 43 -> 255 | 89 -> 120 | 110 -> 77 | 274 -> 155 | 866 -> 956 |
| `modern` | 13,451 -> 12,656 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,416 |
| Total | 48,418 -> 30,437 | 12,665 -> 9,447 | 9,656 -> 8,941 | 14,099 -> 11,351 | 3,131 -> 2,687 | 9,943 -> 9,404 | 5,968 -> 4,399 | 103,880 -> 76,666 |

## KDE-active rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 353 -> 117 | 48 -> 21 | 0 -> 0 | 42 -> 13 | 0 -> 0 | 4 -> 0 | 13 -> 2 | 460 -> 153 |
| `copper_bronze` | 446 -> 95 | 99 -> 23 | 9 -> 7 | 137 -> 49 | 3 -> 1 | 4 -> 0 | 11 -> 1 | 709 -> 176 |
| `iron_age` | 308 -> 94 | 48 -> 11 | 6 -> 1 | 65 -> 31 | 3 -> 1 | 3 -> 1 | 15 -> 5 | 448 -> 144 |
| `migration` | 375 -> 136 | 23 -> 5 | 1 -> 0 | 37 -> 14 | 7 -> 3 | 6 -> 4 | 17 -> 5 | 466 -> 167 |
| `medieval` | 309 -> 124 | 14 -> 3 | 2 -> 1 | 30 -> 14 | 14 -> 2 | 8 -> 4 | 78 -> 18 | 455 -> 166 |
| `early_modern` | 16 -> 17 | 0 -> 0 | 0 -> 0 | 2 -> 13 | 5 -> 8 | 3 -> 3 | 17 -> 6 | 43 -> 47 |
| `modern` | 535 -> 494 | 447 -> 395 | 539 -> 524 | 380 -> 336 | 99 -> 96 | 281 -> 273 | 72 -> 59 | 2,353 -> 2,177 |
| Total | 2,342 -> 1,077 | 679 -> 458 | 557 -> 533 | 693 -> 470 | 131 -> 111 | 309 -> 285 | 223 -> 96 | 4,934 -> 3,030 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
