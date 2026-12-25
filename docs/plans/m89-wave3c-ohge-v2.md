---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-24
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `23,687` rows (`19,921` Track A with calibrated 25D coordinates, `3,766` Track B with `coords: null`) covering `72,143` individuals, of which `22,727` are ancient. It compiles to `93` shards plus a shared dictionary at `1,098,383 B` (`46.37 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. An unreleased Wave 3C build still counted `182`: one pool of `56`, a county-wide pool of `42`, five pools of `4`, and `64` individual pins of the same burials. This release counts `74`.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. People whose names hold no number, such as Mota, are listed too. It joins records by sample name, by samples that the archives state are one skeleton, and by grave code only when the code is unambiguous within the same study, site, and sex. It also corrects sites that an archive places wrongly.
2. `scripts/m89-archive-reconcile.mjs` lets named pins (rows for one identified burial) claim their person first. Two pins that name one person become one. A grave number that the archives do not list uses up one of the people published for that site.
3. `scripts/m89-pool-overlap.mjs` finds averages that restate named pins. For pools of up to five people it searches for the exact pins whose average matches, first nearby and once per build across the whole country. For larger pools it compares the pool with the average of all pins in the same group. The pins stay unless they cover less than half of the pool, and they inherit the citation of the pool they replace.
4. Remaining pools keep only as many people as are unclaimed at their site and date. A pool named after a site counts against that site only, and a study that published enough people there is the only one that can back it. A pool that finds nobody near, and cites a study in the archives or only the general AADR paper, is settled last and may draw on unclaimed people of its period from the same country within `300 km`. A pool with fewer than half of its people left is removed. Averages from `10.1038/s41586-025-09064-1` and `10.1038/s41586-023-06862-3` count against people of any study, because they also hold genomes published by others.
5. Pools from studies outside the archives have no list to count against. They give way to pins that share their place or group label, and a study never counts more people than it published (`scripts/m89-study-sizes.tsv`). Records without coordinates leave first, because they often name the same people under another code.
6. Burials known only from a preprint are held back. So are averages of genomes that the cited paper only reused, and single burials of that kind unless the archives show who they are.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts each refusal under a named reason. The steps repeat with the archives until nothing changes.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. The table counts what reconciliation changed in the unreleased Wave 3C build. The older label rules removed another `17` rows (`69` individuals).

| Change | Rows | Individuals |
| :--- | ---: | ---: |
| `repeats-study:removed` | 40 | 315 |
| `no-study:removed` | 2 | 7 |
| `same-person:removed` | 1,777 | 1,777 |
| `preprint-only:removed` | 424 | 435 |
| `republished:removed` | 634 | 2,135 |
| `archive-count:removed` | 2,874 | 12,569 |
| `archive-count:reduced` | 226 | 363 |
| `inside-larger-pool:removed` | 53 | 53 |
| `named-overlap:removed` | 258 | 1,596 |
| `study-count:reduced` | 7 | 9 |
| `study-count:removed` | 164 | 244 |
| `restates-pins:removed` | 73 | 119 |
| Harvested, of whom 805 are new to the corpus | 818 | 818 |

### Why small groups with a shared label remain

Hundreds of small groups share a label with named pins, but a shared label does not prove overlap. Averages that restate pins usually match them to within `0.0003`. Among the groups of two to six people that remain, none comes closer than `0.0044`. That includes `376` small strata with enough nearby pins, so they were kept as other people from the same cemeteries. The test cannot see a group that shares only some of its members with the pins.

## Known limits

- These checks can miss a duplicate. `3,292` ancient rows (`3,963` individuals) match nobody in the ledger, including `1,688` rows from studies the archives do not hold. Those studies cannot count more people than they published (`scripts/m89-study-sizes.tsv`), but a repeat can hide below that number. The checks compare how many people stand behind an average, not which ones, and an average can mix people from several papers but cites one. `71` rows without a named person differ by more than `200` years from the archive people counted for them. `1,669` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Another `618` rows, nearly all modern, cite the AADR dataset itself, and modern rows have no ledger.
- The ledger lists `19,592` ancient individuals, which caps how far this corpus can grow from the archives. Up to `128` of them may be second records of somebody already listed.
- Averages that repeated named pins are gone, and single burials stay out of density surfaces. KDE-active rows, the groups of three or more people that feed the density maps, fall from `4,934` in `v3.4.2` to `2,837`. Ancient KDE-active rows with coordinates fall from `2,121` to `606`, so ancient maps show fewer points than in `v3.4.2`.
- Harvested people have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,536 | 502 -> 407 | 1 -> 0 | 539 -> 446 | 8 -> 3 | 60 -> 22 | 155 -> 111 | 4,560 -> 3,525 |
| `copper_bronze` | 3,862 -> 2,855 | 708 -> 484 | 49 -> 73 | 1,184 -> 1,022 | 33 -> 28 | 46 -> 20 | 161 -> 105 | 6,043 -> 4,587 |
| `iron_age` | 2,238 -> 1,878 | 384 -> 302 | 96 -> 43 | 743 -> 710 | 72 -> 59 | 51 -> 34 | 191 -> 120 | 3,775 -> 3,146 |
| `migration` | 2,132 -> 3,217 | 169 -> 134 | 27 -> 27 | 234 -> 274 | 79 -> 83 | 38 -> 22 | 234 -> 157 | 2,913 -> 3,914 |
| `medieval` | 1,925 -> 2,060 | 114 -> 95 | 37 -> 17 | 271 -> 210 | 113 -> 108 | 96 -> 68 | 816 -> 673 | 3,372 -> 3,231 |
| `early_modern` | 135 -> 254 | 15 -> 19 | 12 -> 18 | 30 -> 206 | 63 -> 97 | 55 -> 68 | 141 -> 146 | 451 -> 808 |
| `modern` | 1,289 -> 1,244 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,476 |
| Total | 14,876 -> 14,044 | 2,871 -> 2,322 | 1,147 -> 1,065 | 3,627 -> 3,473 | 572 -> 581 | 881 -> 735 | 1,854 -> 1,467 | 25,828 -> 23,687 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 2,805 | 832 -> 466 | 1 -> 0 | 860 -> 509 | 8 -> 3 | 73 -> 22 | 220 -> 117 | 7,932 -> 3,922 |
| `copper_bronze` | 9,070 -> 3,311 | 1,726 -> 590 | 129 -> 104 | 3,285 -> 1,257 | 52 -> 34 | 74 -> 20 | 248 -> 109 | 14,584 -> 5,425 |
| `iron_age` | 5,095 -> 2,224 | 875 -> 355 | 364 -> 50 | 1,368 -> 840 | 121 -> 61 | 66 -> 36 | 293 -> 129 | 8,182 -> 3,695 |
| `migration` | 7,902 -> 3,871 | 322 -> 170 | 57 -> 31 | 589 -> 340 | 188 -> 91 | 86 -> 31 | 351 -> 178 | 9,495 -> 4,712 |
| `medieval` | 6,646 -> 2,609 | 263 -> 107 | 84 -> 17 | 625 -> 273 | 358 -> 130 | 247 -> 92 | 1,885 -> 798 | 10,108 -> 4,026 |
| `early_modern` | 316 -> 302 | 15 -> 19 | 19 -> 18 | 43 -> 244 | 89 -> 120 | 110 -> 79 | 274 -> 165 | 866 -> 947 |
| `modern` | 13,451 -> 12,656 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,416 |
| Total | 48,418 -> 27,778 | 12,665 -> 9,175 | 9,656 -> 8,825 | 14,099 -> 10,274 | 3,131 -> 2,673 | 9,943 -> 9,369 | 5,968 -> 4,049 | 103,880 -> 72,143 |

## KDE-active rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 353 -> 75 | 48 -> 15 | 0 -> 0 | 42 -> 11 | 0 -> 0 | 4 -> 0 | 13 -> 2 | 460 -> 103 |
| `copper_bronze` | 446 -> 73 | 99 -> 13 | 9 -> 9 | 137 -> 29 | 3 -> 0 | 4 -> 0 | 11 -> 0 | 709 -> 124 |
| `iron_age` | 308 -> 80 | 48 -> 10 | 6 -> 1 | 65 -> 22 | 3 -> 1 | 3 -> 1 | 15 -> 1 | 448 -> 116 |
| `migration` | 375 -> 121 | 23 -> 4 | 1 -> 0 | 37 -> 7 | 7 -> 3 | 6 -> 4 | 17 -> 4 | 466 -> 143 |
| `medieval` | 309 -> 100 | 14 -> 3 | 2 -> 0 | 30 -> 8 | 14 -> 2 | 8 -> 1 | 78 -> 18 | 455 -> 132 |
| `early_modern` | 16 -> 14 | 0 -> 0 | 0 -> 0 | 2 -> 12 | 5 -> 8 | 3 -> 3 | 17 -> 5 | 43 -> 42 |
| `modern` | 535 -> 494 | 447 -> 395 | 539 -> 524 | 380 -> 336 | 99 -> 96 | 281 -> 273 | 72 -> 59 | 2,353 -> 2,177 |
| Total | 2,342 -> 957 | 679 -> 440 | 557 -> 534 | 693 -> 425 | 131 -> 110 | 309 -> 282 | 223 -> 89 | 4,934 -> 2,837 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
