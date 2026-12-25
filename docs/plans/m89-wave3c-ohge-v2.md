---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-25
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `25,180` rows covering `70,120` individuals: `20,705` named ancient burials, one per row, and `4,475` modern rows for `49,415` people. Calibrated 25D coordinates exist for `18,745` rows (Track A), and the other `6,435` (Track B) have `coords: null`. It compiles to `94` shards plus a shared dictionary at `1,092,995 B` (`43.41 B/row`). A separate layer holds `797` averages of `5,638` burials for density maps.

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. This release counts `73`, each with a name.

## Why averages of unnamed people are gone

Earlier releases took averages from published G25 tables. Such a table states how many people an average holds, but not who they are. Many averages repeated people who also had rows of their own, and rules that tried to guess the members kept failing on new cases. A corpus of named burials needs no guess: a person is present or not. Averages for maps are now computed from those burials, so their members are known.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, by a shared DNA library, by samples that the archives state are one skeleton, and by grave code when the code is unambiguous within the same study, site, and sex. Sex, maternal line, place, and date must allow it, and twins stay apart. The build fails when a library of one person still bears the name of another. It also corrects sites and dates that an archive gives wrongly.
2. `scripts/m89-archive-reconcile.mjs` drops ancient averages and burials without a name. A sample code, a library number, a grave number, or a name such as `mendel` counts as a name.
3. Each remaining row claims the archive person it names, and a second row for that person goes. A plain library number is only a hint, because it can also be a grave number, so its place or date has to fit.
4. A row that names nobody in the ledger can still be one of the listed people. When its study published people at that site, it uses up one of them. When its name is only a word, or a number without a study, it is compared with other burials by coordinates.
5. A study that the archives do not hold never counts more people than it published (`scripts/m89-study-sizes.tsv`). Records without coordinates leave first, because they often name the same people under another code.
6. Burials known only from a preprint are held back. So are genomes that the cited paper only reused, unless the archives show who the person is.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts each refusal under a named reason. A label must lead back to its person, so the next build recognizes it. The steps repeat with the archives until nothing changes.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. A separate check looks for archive people whom two rows name, without using the claims above.

## How map averages work

`scripts/build-m89-map-averages.mjs` groups burials within `10 km` and `200` years. It keeps named cultures apart, splits groups whose ancestry differs, and leaves out close relatives, marked outliers, undocumented sites, and dates wider than `500` years (`1,000` before `3000 BCE`). Three people are the minimum. An average unlike its region waits for review and does not color a map. The layer lists the `groupId` of every member, nobody is in two averages, and the gate recomputes each one. The averages describe burials that the atlas already counts, so they never add to its totals.

## Known limits

- These checks can still miss a duplicate, when two laboratories used different names and neither the archives nor the coordinates show it. `17,633` ancient rows match a person in the ledger by name or library number, and `3,072` match nobody, including `1,643` from studies the archives do not hold. Those studies cannot count more people than they published (`scripts/m89-study-sizes.tsv`), but a repeat can hide below that number. `1,111` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Modern rows can be averages and have no ledger, and `618` rows, nearly all modern, cite the AADR dataset itself.
- The ledger lists `19,500` ancient individuals, which caps how far this corpus can grow from the archives. Up to `80` of them may be second records of somebody already listed.
- Ancient maps show `797` averages, against `2,121` in `v3.4.2`. Many of the older ones repeated the same people or stood in the wrong place, but maps are now sparse in many regions. Medieval Europe, for example, falls from `249` points to `55`. The last table shows every region.
- `5,535` ancient burials have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,692 | 502 -> 405 | 1 -> 0 | 539 -> 447 | 8 -> 2 | 60 -> 21 | 155 -> 111 | 4,560 -> 3,678 |
| `copper_bronze` | 3,862 -> 3,106 | 708 -> 560 | 49 -> 73 | 1,184 -> 1,138 | 33 -> 24 | 46 -> 19 | 161 -> 111 | 6,043 -> 5,031 |
| `iron_age` | 2,238 -> 2,060 | 384 -> 333 | 96 -> 52 | 743 -> 730 | 72 -> 60 | 51 -> 35 | 191 -> 122 | 3,775 -> 3,392 |
| `migration` | 2,132 -> 3,456 | 169 -> 154 | 27 -> 33 | 234 -> 314 | 79 -> 89 | 38 -> 35 | 234 -> 163 | 2,913 -> 4,244 |
| `medieval` | 1,925 -> 2,176 | 114 -> 102 | 37 -> 14 | 271 -> 213 | 113 -> 137 | 96 -> 88 | 816 -> 785 | 3,372 -> 3,515 |
| `early_modern` | 135 -> 274 | 15 -> 19 | 12 -> 17 | 30 -> 211 | 63 -> 110 | 55 -> 60 | 141 -> 154 | 451 -> 845 |
| `modern` | 1,289 -> 1,243 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,475 |
| Total | 14,876 -> 15,007 | 2,871 -> 2,454 | 1,147 -> 1,076 | 3,627 -> 3,658 | 572 -> 625 | 881 -> 759 | 1,854 -> 1,601 | 25,828 -> 25,180 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 2,692 | 832 -> 405 | 1 -> 0 | 860 -> 447 | 8 -> 2 | 73 -> 21 | 220 -> 111 | 7,932 -> 3,678 |
| `copper_bronze` | 9,070 -> 3,106 | 1,726 -> 560 | 129 -> 73 | 3,285 -> 1,138 | 52 -> 24 | 74 -> 19 | 248 -> 111 | 14,584 -> 5,031 |
| `iron_age` | 5,095 -> 2,060 | 875 -> 333 | 364 -> 52 | 1,368 -> 730 | 121 -> 60 | 66 -> 35 | 293 -> 122 | 8,182 -> 3,392 |
| `migration` | 7,902 -> 3,456 | 322 -> 154 | 57 -> 33 | 589 -> 314 | 188 -> 89 | 86 -> 35 | 351 -> 163 | 9,495 -> 4,244 |
| `medieval` | 6,646 -> 2,176 | 263 -> 102 | 84 -> 14 | 625 -> 213 | 358 -> 137 | 247 -> 88 | 1,885 -> 785 | 10,108 -> 3,515 |
| `early_modern` | 316 -> 274 | 15 -> 19 | 19 -> 17 | 43 -> 211 | 89 -> 110 | 110 -> 60 | 274 -> 154 | 866 -> 845 |
| `modern` | 13,451 -> 12,655 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,415 |
| Total | 48,418 -> 26,419 | 12,665 -> 9,041 | 9,656 -> 8,794 | 14,099 -> 9,864 | 3,131 -> 2,656 | 9,943 -> 9,347 | 5,968 -> 3,999 | 103,880 -> 70,120 |

## Ancient map averages by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 280 -> 109 | 40 -> 17 | 0 -> 0 | 39 -> 14 | 0 -> 0 | 1 -> 0 | 12 -> 6 | 372 -> 146 |
| `copper_bronze` | 367 -> 150 | 94 -> 38 | 7 -> 3 | 133 -> 26 | 2 -> 1 | 3 -> 0 | 9 -> 5 | 615 -> 223 |
| `iron_age` | 226 -> 85 | 34 -> 13 | 6 -> 5 | 63 -> 27 | 3 -> 1 | 2 -> 0 | 9 -> 8 | 343 -> 139 |
| `migration` | 309 -> 102 | 23 -> 8 | 1 -> 1 | 36 -> 11 | 5 -> 7 | 6 -> 1 | 14 -> 10 | 394 -> 140 |
| `medieval` | 249 -> 55 | 14 -> 6 | 2 -> 0 | 30 -> 7 | 13 -> 5 | 7 -> 2 | 56 -> 42 | 371 -> 117 |
| `early_modern` | 10 -> 10 | 0 -> 0 | 0 -> 0 | 2 -> 5 | 5 -> 5 | 1 -> 2 | 8 -> 10 | 26 -> 32 |
| Total | 1,441 -> 511 | 205 -> 82 | 16 -> 9 | 303 -> 90 | 28 -> 19 | 20 -> 5 | 108 -> 81 | 2,121 -> 797 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
npm run build
node scripts/build-m89-map-averages.mjs
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
