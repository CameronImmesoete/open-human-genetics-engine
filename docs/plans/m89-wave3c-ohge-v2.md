---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-23
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `24,088` rows (`20,179` Track A with calibrated 25D coordinates, `3,909` Track B with `coords: null`) covering `73,921` individuals, of which `24,505` are ancient. It compiles to `93` shards plus a shared dictionary at `1,115,405 B` (`46.31 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. An unreleased Wave 3C build still counted `182`: one pool of `56`, a county-wide pool of `42`, five pools of `4`, and `64` individual pins of the same burials. This release counts `74`.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. People whose names hold no number, such as Mota, are listed too. It joins records by sample name, by samples that the archives state are one skeleton, and by grave code only when the code is unambiguous within the same study, site, and sex. It also corrects sites that an archive places wrongly.
2. `scripts/m89-archive-reconcile.mjs` lets named pins (rows for one identified burial) claim their person first. Two pins that name one person become one. A grave number that the archives do not list uses up one of the people published for that site.
3. `scripts/m89-pool-overlap.mjs` finds averages that restate named pins. For pools of up to five people it searches for the exact pins whose average matches, first nearby and once per build across the whole country. For larger pools it compares the pool with the average of all pins in the same group. The pins stay unless they cover less than half of the pool, and they inherit the citation of the pool they replace.
4. Remaining pools keep only as many people as are unclaimed at their site and date. A pool with none left is removed. Averages from `10.1038/s41586-025-09064-1` count against people of any study, because that study also averages genomes published earlier.
5. Pools from studies outside the archives also give way to pins that share their place or group label.
6. Burials known only from a preprint are held back. So are genomes whose cited paper only reused them, unless the archives show who they are.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts each refusal under a named reason. The steps repeat with the archives until nothing changes.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. The table counts what reconciliation changed in the unreleased Wave 3C build. The older label rules removed another `50` rows (`100` individuals).

| Change | Rows | Individuals |
| :--- | ---: | ---: |
| `same-person:removed` | 1,773 | 1,773 |
| `preprint-only:removed` | 424 | 435 |
| `republished:removed` | 505 | 965 |
| `archive-count:removed` | 2,584 | 10,496 |
| `archive-count:reduced` | 365 | 1,927 |
| `inside-larger-pool:removed` | 94 | 94 |
| `named-overlap:removed` | 336 | 1,871 |
| `restates-pins:removed` | 116 | 219 |
| Harvested | 784 | 784 |

### Why small groups with a shared label remain

Hundreds of small groups share a label with named pins, but a shared label does not prove overlap. Averages that restate pins match them to within `0.0003`. Among the groups of two to six people that remain, none comes closer than `0.0000`. That includes `394` small strata with enough nearby pins, so they were kept as other people from the same cemeteries. The test cannot see a group that shares only some of its members with the pins.

## Known limits

- These checks can miss a duplicate. `3,715` ancient rows (`5,686` individuals) match nobody in the ledger, including `1,313` rows from studies the archives do not hold. `2,356` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Another `618` rows, nearly all modern, cite the AADR dataset itself, and modern rows have no ledger.
- The ledger lists `19,595` ancient individuals, which caps how far this corpus can grow from the archives. Up to `131` of them may be second records of somebody already listed.
- Averages that repeated named pins are gone, and single burials stay out of density surfaces. KDE-active rows, the groups of three or more people that feed the density maps, fall from `4,934` in `v3.4.2` to `2,923`. Ancient KDE-active rows with coordinates fall from `2,121` to `684`, so ancient maps show fewer points than in `v3.4.2`.
- Harvested people have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,533 | 502 -> 411 | 1 -> 0 | 539 -> 451 | 8 -> 3 | 60 -> 25 | 155 -> 109 | 4,560 -> 3,532 |
| `copper_bronze` | 3,862 -> 2,938 | 708 -> 499 | 49 -> 70 | 1,184 -> 1,209 | 33 -> 30 | 46 -> 21 | 161 -> 109 | 6,043 -> 4,876 |
| `iron_age` | 2,238 -> 1,875 | 384 -> 319 | 96 -> 54 | 743 -> 735 | 72 -> 60 | 51 -> 34 | 191 -> 119 | 3,775 -> 3,196 |
| `migration` | 2,132 -> 3,217 | 169 -> 135 | 27 -> 27 | 234 -> 293 | 79 -> 84 | 38 -> 22 | 234 -> 162 | 2,913 -> 3,940 |
| `medieval` | 1,925 -> 2,072 | 114 -> 97 | 37 -> 18 | 271 -> 217 | 113 -> 102 | 96 -> 71 | 816 -> 681 | 3,372 -> 3,258 |
| `early_modern` | 135 -> 256 | 15 -> 16 | 12 -> 17 | 30 -> 211 | 63 -> 97 | 55 -> 66 | 141 -> 147 | 451 -> 810 |
| `modern` | 1,289 -> 1,244 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,476 |
| Total | 14,876 -> 14,135 | 2,871 -> 2,358 | 1,147 -> 1,073 | 3,627 -> 3,721 | 572 -> 579 | 881 -> 740 | 1,854 -> 1,482 | 25,828 -> 24,088 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 2,812 | 832 -> 472 | 1 -> 0 | 860 -> 504 | 8 -> 3 | 73 -> 25 | 220 -> 115 | 7,932 -> 3,931 |
| `copper_bronze` | 9,070 -> 3,833 | 1,726 -> 631 | 129 -> 92 | 3,285 -> 1,618 | 52 -> 39 | 74 -> 21 | 248 -> 118 | 14,584 -> 6,352 |
| `iron_age` | 5,095 -> 2,289 | 875 -> 387 | 364 -> 88 | 1,368 -> 908 | 121 -> 67 | 66 -> 36 | 293 -> 129 | 8,182 -> 3,904 |
| `migration` | 7,902 -> 3,917 | 322 -> 162 | 57 -> 31 | 589 -> 411 | 188 -> 93 | 86 -> 31 | 351 -> 207 | 9,495 -> 4,852 |
| `medieval` | 6,646 -> 2,702 | 263 -> 114 | 84 -> 20 | 625 -> 413 | 358 -> 130 | 247 -> 115 | 1,885 -> 1,017 | 10,108 -> 4,511 |
| `early_modern` | 316 -> 308 | 15 -> 16 | 19 -> 17 | 43 -> 253 | 89 -> 120 | 110 -> 77 | 274 -> 164 | 866 -> 955 |
| `modern` | 13,451 -> 12,656 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,416 |
| Total | 48,418 -> 28,517 | 12,665 -> 9,250 | 9,656 -> 8,853 | 14,099 -> 10,918 | 3,131 -> 2,686 | 9,943 -> 9,394 | 5,968 -> 4,303 | 103,880 -> 73,921 |

## KDE-active rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 353 -> 88 | 48 -> 19 | 0 -> 0 | 42 -> 9 | 0 -> 0 | 4 -> 0 | 13 -> 2 | 460 -> 118 |
| `copper_bronze` | 446 -> 77 | 99 -> 18 | 9 -> 7 | 137 -> 43 | 3 -> 1 | 4 -> 0 | 11 -> 1 | 709 -> 147 |
| `iron_age` | 308 -> 84 | 48 -> 11 | 6 -> 2 | 65 -> 31 | 3 -> 2 | 3 -> 1 | 15 -> 2 | 448 -> 133 |
| `migration` | 375 -> 128 | 23 -> 4 | 1 -> 0 | 37 -> 14 | 7 -> 3 | 6 -> 4 | 17 -> 6 | 466 -> 159 |
| `medieval` | 309 -> 103 | 14 -> 4 | 2 -> 1 | 30 -> 13 | 14 -> 2 | 8 -> 4 | 78 -> 17 | 455 -> 144 |
| `early_modern` | 16 -> 16 | 0 -> 0 | 0 -> 0 | 2 -> 13 | 5 -> 8 | 3 -> 3 | 17 -> 5 | 43 -> 45 |
| `modern` | 535 -> 494 | 447 -> 395 | 539 -> 524 | 380 -> 336 | 99 -> 96 | 281 -> 273 | 72 -> 59 | 2,353 -> 2,177 |
| Total | 2,342 -> 990 | 679 -> 451 | 557 -> 534 | 693 -> 459 | 131 -> 112 | 309 -> 285 | 223 -> 92 | 4,934 -> 2,923 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
