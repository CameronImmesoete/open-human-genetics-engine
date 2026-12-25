---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-25
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `25,424` rows covering `70,364` individuals: `20,949` named ancient burials, one per row, and `4,475` modern rows for `49,415` people. Calibrated 25D coordinates exist for `18,805` rows (Track A), and the other `6,619` (Track B) have `coords: null`. It compiles to `94` shards plus a shared dictionary at `1,097,698 B` (`43.18 B/row`). A separate layer holds `761` averages of `5,248` burials for density maps.

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. This release counts `72`, each with a name.

## Why averages of unnamed people are gone

Earlier releases took averages from published G25 tables. Such a table states how many people an average holds, but not who they are. Many averages repeated people who also had rows of their own, and rules that tried to guess the members kept failing on new cases. A corpus of named burials needs no guess: a person is present or not. Averages for maps are now computed from those burials, so their members are known.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, by a shared DNA library, by other names that any AADR release gives, by samples that the archives state are one skeleton, and by grave code when the code is unambiguous within the same study, site, and sex. Sex, maternal line, place, and date must allow it, and twins stay apart. The build fails when a library of one person still bears the name of another. It also corrects sites and dates that an archive gives wrongly, prefers radiocarbon dates, and takes dates corrected for old carbon from fish.
2. `scripts/m89-archive-reconcile.mjs` drops ancient averages and burials without a name. A sample code, a library number, a grave number, or a name such as `mendel` counts as a name.
3. Each remaining row claims the archive person it names, and a second row for that person goes. A plain library number is only a hint, because it can also be a grave number, so its place or date has to fit. A grave or collection number counts only within the row's own study and site.
4. A row that names nobody in the ledger can still be one of the listed people. When its study published people at that site, it uses up one of them. When its name is only a word, or a number without a study, it is compared with other burials by coordinates.
5. A study that the archives do not hold never counts more people than it published (`scripts/m89-study-sizes.tsv`). Records without coordinates leave first, because they often name the same people under another code. When only one series of names in such a study has coordinates, the other series is left out.
6. Burials known only from a preprint are held back. So are genomes that the cited paper only reused, unless the archives show who the person is.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts each refusal under a named reason. A label must lead back to its person, so the next build recognizes it. The steps repeat with the archives until nothing changes.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. A separate check looks for archive people whom two rows name, without using the claims above.

## How map averages work

`scripts/build-m89-map-averages.mjs` groups burials within `10 km` and `200` years. It keeps named cultures apart, splits groups whose ancestry differs, and leaves out recorded close relatives, marked outliers, undocumented sites, and dates wider than `500` years (`1,000` before `3000 BCE`). It also leaves out people who did not live where they lie, such as battle dead, sacrificed people, and ship crews, each with a source in `scripts/m89-average-exclusions.tsv`. Three people are the minimum. An average unlike its region waits for review and does not color a map. The layer lists the `groupId` of every member, nobody is in two averages, and the gate rebuilds them all from the shipped rows. The averages describe burials that the atlas already counts, so they never add to its totals.

## Known limits

- These checks can still miss a duplicate, when two laboratories used different names and neither the archives nor the coordinates show it. `18,194` ancient rows match a person in the ledger by name or library number, and `2,755` match nobody, including `1,468` from studies the archives do not hold. Those studies cannot count more people than they published (`scripts/m89-study-sizes.tsv`), but a repeat can hide below that number. `1,057` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Modern rows can be averages and have no ledger, and `618` rows, nearly all modern, cite the AADR dataset itself.
- The ledger lists `19,555` ancient individuals, which caps how far this corpus can grow from the archives. Up to `58` of them may be second records of somebody already listed.
- Ancient maps show `761` averages, against `2,121` in `v3.4.2`. Many of the older ones repeated the same people or stood in the wrong place, but maps are now sparse in many regions. Medieval Europe, for example, falls from `249` points to `50`. The last table shows every region.
- A map average can still hold relatives. `1,240` of its `5,248` burials come from studies for which neither the archives nor our reading of the papers names a pair. For `57` averages, too few people lie nearby to tell whether the cemetery is unusual for its region.
- `5,719` ancient burials have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,716 | 502 -> 469 | 1 -> 0 | 539 -> 452 | 8 -> 2 | 60 -> 21 | 155 -> 111 | 4,560 -> 3,771 |
| `copper_bronze` | 3,862 -> 3,115 | 708 -> 565 | 49 -> 98 | 1,184 -> 1,027 | 33 -> 24 | 46 -> 19 | 161 -> 110 | 6,043 -> 4,958 |
| `iron_age` | 2,238 -> 2,126 | 384 -> 336 | 96 -> 51 | 743 -> 740 | 72 -> 60 | 51 -> 35 | 191 -> 122 | 3,775 -> 3,470 |
| `migration` | 2,132 -> 3,489 | 169 -> 154 | 27 -> 33 | 234 -> 314 | 79 -> 89 | 38 -> 35 | 234 -> 164 | 2,913 -> 4,278 |
| `medieval` | 1,925 -> 2,241 | 114 -> 102 | 37 -> 14 | 271 -> 215 | 113 -> 139 | 96 -> 89 | 816 -> 842 | 3,372 -> 3,642 |
| `early_modern` | 135 -> 250 | 15 -> 19 | 12 -> 17 | 30 -> 214 | 63 -> 108 | 55 -> 59 | 141 -> 163 | 451 -> 830 |
| `modern` | 1,289 -> 1,243 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 203 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,475 |
| Total | 14,876 -> 15,180 | 2,871 -> 2,526 | 1,147 -> 1,100 | 3,627 -> 3,567 | 572 -> 625 | 881 -> 759 | 1,854 -> 1,667 | 25,828 -> 25,424 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 2,716 | 832 -> 469 | 1 -> 0 | 860 -> 452 | 8 -> 2 | 73 -> 21 | 220 -> 111 | 7,932 -> 3,771 |
| `copper_bronze` | 9,070 -> 3,115 | 1,726 -> 565 | 129 -> 98 | 3,285 -> 1,027 | 52 -> 24 | 74 -> 19 | 248 -> 110 | 14,584 -> 4,958 |
| `iron_age` | 5,095 -> 2,126 | 875 -> 336 | 364 -> 51 | 1,368 -> 740 | 121 -> 60 | 66 -> 35 | 293 -> 122 | 8,182 -> 3,470 |
| `migration` | 7,902 -> 3,489 | 322 -> 154 | 57 -> 33 | 589 -> 314 | 188 -> 89 | 86 -> 35 | 351 -> 164 | 9,495 -> 4,278 |
| `medieval` | 6,646 -> 2,241 | 263 -> 102 | 84 -> 14 | 625 -> 215 | 358 -> 139 | 247 -> 89 | 1,885 -> 842 | 10,108 -> 3,642 |
| `early_modern` | 316 -> 250 | 15 -> 19 | 19 -> 17 | 43 -> 214 | 89 -> 108 | 110 -> 59 | 274 -> 163 | 866 -> 830 |
| `modern` | 13,451 -> 12,655 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,234 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,415 |
| Total | 48,418 -> 26,592 | 12,665 -> 9,113 | 9,656 -> 8,818 | 14,099 -> 9,773 | 3,131 -> 2,656 | 9,943 -> 9,347 | 5,968 -> 4,065 | 103,880 -> 70,364 |

## Ancient map averages by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 280 -> 99 | 40 -> 16 | 0 -> 0 | 39 -> 12 | 0 -> 0 | 1 -> 0 | 12 -> 6 | 372 -> 133 |
| `copper_bronze` | 367 -> 141 | 94 -> 37 | 7 -> 2 | 133 -> 26 | 2 -> 1 | 3 -> 0 | 9 -> 4 | 615 -> 211 |
| `iron_age` | 226 -> 88 | 34 -> 12 | 6 -> 4 | 63 -> 26 | 3 -> 1 | 2 -> 0 | 9 -> 7 | 343 -> 138 |
| `migration` | 309 -> 105 | 23 -> 8 | 1 -> 0 | 36 -> 11 | 5 -> 7 | 6 -> 1 | 14 -> 8 | 394 -> 140 |
| `medieval` | 249 -> 50 | 14 -> 5 | 2 -> 0 | 30 -> 6 | 13 -> 5 | 7 -> 1 | 56 -> 41 | 371 -> 108 |
| `early_modern` | 10 -> 9 | 0 -> 0 | 0 -> 0 | 2 -> 5 | 5 -> 5 | 1 -> 2 | 8 -> 10 | 26 -> 31 |
| Total | 1,441 -> 492 | 205 -> 78 | 16 -> 6 | 303 -> 86 | 28 -> 19 | 20 -> 4 | 108 -> 76 | 2,121 -> 761 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
npm run build
node scripts/build-m89-map-averages.mjs
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
