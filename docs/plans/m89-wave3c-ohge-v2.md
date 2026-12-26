---
title: M89 Wave 3C Archive-Reconciled .ohge v2 Corpus (v3.5.0)
audience: developer
last_reviewed: 2026-12-25
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Archive-Reconciled `.ohge v2` Corpus (`v3.5.0`)

## Outcome

The atlas under `shards/m89/` holds `25,512` rows covering `70,452` individuals: `21,038` named ancient burials, one per row, and `4,474` modern rows for `49,414` people. Calibrated 25D coordinates exist for `18,786` rows (Track A), and the other `6,726` (Track B) have `coords: null`. It compiles to `94` shards plus a shared dictionary at `1,100,245 B` (`43.13 B/row`).

The individual count is lower than in `v3.4.2` because earlier releases counted many burials more than once. Dover Buckland shows the pattern: the study published `74` people, but `v3.4.2` counted `251`. This release counts `72`, each with a name.

## Why averages of unnamed people are gone

Earlier releases took averages from published G25 tables. Such a table states how many people an average holds, but not who they are. Many averages repeated people who also had rows of their own, and rules that tried to guess the members kept failing on new cases. A corpus of named burials needs no guess: a person is present or not. Averages for maps can then be computed from burials whose names are known. They will follow in a later release.

## How reconciliation works

1. `scripts/build-m89-archive-ledger.mjs` merges the Poseidon AADR `v66.p1`, Community, and Minotaur archives into one line per ancient person. It joins records by sample name, by a shared DNA library, by other names that any AADR release gives, by samples that the archives state are one skeleton, by a list of pairs read by hand, and by grave code when the code is unambiguous within the same study, site, and sex. Except for the hand-read pairs, sex, maternal line, place, and date must allow it, and twins stay apart. The build fails when a library of one person still bears the name of another. It also corrects sites and dates that an archive gives wrongly, prefers radiocarbon dates, and takes dates corrected for old carbon from fish.
2. `scripts/m89-archive-reconcile.mjs` drops ancient averages and burials without a name. A sample code, a library number, a grave number, or a name such as `beethoven` counts as a name.
3. Each remaining row claims the archive person it names, and a second row for that person goes. A plain library number is only a hint, because it can also be a grave number, so its place or date has to fit. A grave or collection number counts only within the row's own study and site. Where a study gives one person two codes, `scripts/m89-second-codes.tsv` connects them.
4. A row that names nobody in the ledger can still be one of the listed people. When its study published people at that site, it uses up one of them. A number that the archives skip in a series they list, such as `DA234` beside `DA237`, is a different person. When its name is only a word, or a number without a study, it is compared with other burials by coordinates.
5. A study that the archives do not hold never counts more people than it published (`scripts/m89-study-sizes.tsv`). Records without coordinates leave first, because they often name the same people under another code. When only one series of names in such a study has coordinates, a name of another series at the same site gives way for each row that has them.
6. Burials known only from a preprint are held back. So are genomes that the cited paper only reused, unless the archives show who the person is.
7. `scripts/m89-archive-harvest.mjs` adds people that no row represents, and counts each refusal under a named reason. A label must lead back to its person, so the next build recognizes it. The steps repeat with the archives until nothing changes.

The release gate runs the same reconciliation on the shipped shards and fails if any row would change. A separate check looks for archive people whom two rows name, without using the claims above.

## Known limits

- These checks can still miss a duplicate, when two laboratories used different names and neither the archives nor the coordinates show it. `18,267` ancient rows match a person in the ledger by name, library number, or grave code, and `2,771` match nobody, including `1,590` from studies the archives do not hold. Those studies cannot count more people than they published (`scripts/m89-study-sizes.tsv`), but a repeat can hide below that number. `1,022` ancient rows cite only the general AADR paper, so their exact study is unknown and their site can be wrong. Modern rows can be averages and have no ledger, and `618` rows, nearly all modern, cite the AADR dataset itself.
- The ledger lists `19,488` ancient individuals, which caps how far this corpus can grow from the archives. Up to `58` of them may be second records of somebody already listed.
- A single burial is not an average of a population, so every ancient row has `excludeFromKde: true`. Averages computed from these named burials will follow in a later release. Until then, ancient density maps draw on the older M64 and M73 atlases and the core tables, which still hold averages of unnamed people.
- `5,826` ancient burials have no calibrated 25D coordinates. The archives publish genotypes, and this repository does not derive 25D vectors from them.

## Rows by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 3,295 -> 2,711 | 502 -> 472 | 1 -> 0 | 539 -> 449 | 8 -> 2 | 60 -> 21 | 155 -> 111 | 4,560 -> 3,766 |
| `copper_bronze` | 3,862 -> 3,112 | 708 -> 565 | 49 -> 99 | 1,184 -> 1,056 | 33 -> 24 | 46 -> 19 | 161 -> 110 | 6,043 -> 4,985 |
| `iron_age` | 2,238 -> 2,163 | 384 -> 344 | 96 -> 51 | 743 -> 746 | 72 -> 63 | 51 -> 35 | 191 -> 122 | 3,775 -> 3,524 |
| `migration` | 2,132 -> 3,452 | 169 -> 152 | 27 -> 33 | 234 -> 314 | 79 -> 91 | 38 -> 35 | 234 -> 165 | 2,913 -> 4,242 |
| `medieval` | 1,925 -> 2,261 | 114 -> 102 | 37 -> 14 | 271 -> 216 | 113 -> 140 | 96 -> 89 | 816 -> 842 | 3,372 -> 3,664 |
| `early_modern` | 135 -> 276 | 15 -> 19 | 12 -> 17 | 30 -> 214 | 63 -> 108 | 55 -> 59 | 141 -> 164 | 451 -> 857 |
| `modern` | 1,289 -> 1,243 | 979 -> 881 | 925 -> 887 | 626 -> 605 | 204 -> 202 | 535 -> 501 | 156 -> 155 | 4,714 -> 4,474 |
| Total | 14,876 -> 15,218 | 2,871 -> 2,535 | 1,147 -> 1,101 | 3,627 -> 3,600 | 572 -> 630 | 881 -> 759 | 1,854 -> 1,669 | 25,828 -> 25,512 |

## Individuals by epoch and region (`v3.4.2` -> `v3.5.0`)

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `prehistoric` | 5,938 -> 2,711 | 832 -> 472 | 1 -> 0 | 860 -> 449 | 8 -> 2 | 73 -> 21 | 220 -> 111 | 7,932 -> 3,766 |
| `copper_bronze` | 9,070 -> 3,112 | 1,726 -> 565 | 129 -> 99 | 3,285 -> 1,056 | 52 -> 24 | 74 -> 19 | 248 -> 110 | 14,584 -> 4,985 |
| `iron_age` | 5,095 -> 2,163 | 875 -> 344 | 364 -> 51 | 1,368 -> 746 | 121 -> 63 | 66 -> 35 | 293 -> 122 | 8,182 -> 3,524 |
| `migration` | 7,902 -> 3,452 | 322 -> 152 | 57 -> 33 | 589 -> 314 | 188 -> 91 | 86 -> 35 | 351 -> 165 | 9,495 -> 4,242 |
| `medieval` | 6,646 -> 2,261 | 263 -> 102 | 84 -> 14 | 625 -> 216 | 358 -> 140 | 247 -> 89 | 1,885 -> 842 | 10,108 -> 3,664 |
| `early_modern` | 316 -> 276 | 15 -> 19 | 19 -> 17 | 43 -> 214 | 89 -> 108 | 110 -> 59 | 274 -> 164 | 866 -> 857 |
| `modern` | 13,451 -> 12,655 | 8,632 -> 7,468 | 9,002 -> 8,605 | 7,329 -> 6,811 | 2,315 -> 2,233 | 9,287 -> 9,089 | 2,697 -> 2,553 | 52,713 -> 49,414 |
| Total | 48,418 -> 26,630 | 12,665 -> 9,122 | 9,656 -> 8,819 | 14,099 -> 9,806 | 3,131 -> 2,661 | 9,943 -> 9,347 | 5,968 -> 4,067 | 103,880 -> 70,452 |

## Rebuild

```bash
node scripts/build-m89-archive-ledger.mjs --archives <dir>
node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids --archives <dir>
```

`<dir>` holds clones of `aadr-archive`, `community-archive`, and `minotaur-archive`. The ledger header records their commits.
