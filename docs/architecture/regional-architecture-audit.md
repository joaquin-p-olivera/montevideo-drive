# Geometric inspection

Reviewed 200 sectors and 31454 indexed spans. The layout accepted 63 of 67 photographic candidates. With those cues withheld, the number of matches at IoU ≥ 0.50 was 1.

The targeted sample covers 135 of 6065 eligible spans. Counts of usable images are per job. Spans and image requests have different denominators.

Across 89 building records, 9 spans had paired details. The search requested 184 additional frames. Inventory caps were reached 12 times. Coverage may be incomplete.

| Batch | Job | Sector | Usable / requested | Comparable / targeted | Paired details | Opening edits |
| ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 1 | [242](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883686311) | `x-19_y-12` | 7 / 13 | 0 / 8 | 0 | 0 |
| 2 | [214](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883702437) | `x-30_y-12` | 19 / 21 | 3 / 8 | 3 | 0 |
| 3 | [752](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883718389) | `x-24_y-8` | 19 / 31 | 5 / 8 | 0 | 0 |
| 4 | [207](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883734396) | `x-27_y-11` | 10 / 19 | 2 / 8 | 1 | 0 |
| 5 | [757](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883750450) | `x-26_y-12` | 13 / 17 | 3 / 8 | 0 | 0 |
| 6 | [519](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883765232) | `x-23_y-9` | 12 / 24 | 2 / 8 | 1 | 0 |
| 7 | [743](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883783345) | `x-23_y-12` | 15 / 25 | 2 / 8 | 1 | 0 |
| 8 | [503](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883800126) | `x-22_y-12` | 8 / 26 | 2 / 8 | 0 | 0 |
| 9 | [726](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883817571) | `x-20_y-11` | 16 / 25 | 4 / 8 | 0 | 0 |
| 10 | [24](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883835510) | `x-15_y-10` | 18 / 18 | 4 / 8 | 0 | 0 |
| 11 | [568](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883852731) | `x-15_y-6` | 21 / 28 | 3 / 8 | 1 | 0 |
| 12 | [558](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883869392) | `x-14_y-11` | 18 / 28 | 4 / 8 | 2 | 0 |
| 13 | [762](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883889107) | `x-28_y-10` | 17 / 24 | 2 / 8 | 1 | 0 |
| 14 | [92](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883907068) | `x-2_y-5` | 13 / 20 | 3 / 8 | 0 | 0 |
| 15 | [693](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883924469) | `x-31_y-11` | 21 / 30 | 5 / 8 | 1 | 0 |
| 16 | [960](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883941690) | `x-5_y-11` | 27 / 32 | 7 / 7 | 0 | 0 |
| 17 | [266](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50883956779) | `x-24_y-14` | 9 / 21 | 3 / 8 | 3 | 0 |
| Total | | | 263 / 402 | 54 / 135 | 14 | 0 |

## Annotated development images

| Kind | Matches | Predictions | Labels | Median center error in pixels for matches |
| --- | ---: | ---: | ---: | ---: |
| balcony | 6 | 17 | 15 | 7.38 |
| condenser | 2 | 2 | 7 | 2.28 |
| door | 7 | 15 | 13 | 1.85 |
| shopfront | 0 | 1 | 3 | — |
| window | 64 | 74 | 102 | 1.94 |

## Paired details by span

The prior overlap uses the best existing same-kind opening on the same span. It can reuse evidence from the two photos. A dash means no applicable prior.

| Batch | Span | Detail | Pair IoU | Best prior IoU | Decision |
| ---: | --- | --- | ---: | ---: | --- |
| 2 | `de1fb47cd5ae01a83b551424` | balcony | 0.733 | — | review · review-only-kind |
| 2 | `de1fb47cd5ae01a83b551424` | window | 0.555 | 0.089 | review · undersized |
| 2 | `de1fb47cd5ae01a83b551424` | window | 0.501 | 0.035 | review · undersized |
| 4 | `c536b6a31c52ee3a4d343311` | window | 0.503 | 0.942 | protected |
| 6 | `df35e4cbb0f0308b3911c9c6` | window | 0.579 | 0.614 | review · undersized |
| 7 | `1a666cf67c0199a268aca424` | window | 0.726 | 0.144 | unmatched · outside-bay |
| 11 | `66314581eb5347ed18e48fb4` | window | 0.854 | 0.000 | unmatched · outside-bay |
| 12 | `d19956913cabefaffcd49057` | window | 0.476 | 0.020 | unmatched · weak-pair |
| 12 | `d19956913cabefaffcd49057` | window | 0.496 | 0.016 | unmatched · weak-pair |
| 13 | `87615c6197cc35f592eedac8` | door | 0.578 | — | review · review-only-kind |
| 15 | `6fad152cfc41d5e15847d3c0` | window | 0.496 | 0.964 | protected |
| 17 | `77286a355372eaccc4928b6a` | window | 0.738 | 0.979 | protected |
| 17 | `77286a355372eaccc4928b6a` | window | 0.754 | 0.949 | protected |
| 17 | `77286a355372eaccc4928b6a` | window | 0.681 | 0.011 | unmatched · weak-pair |

Pair agreement and fit to the same photos cannot establish real-world accuracy.
No independent field measurements were supplied. Absolute error in metres is unknown.
