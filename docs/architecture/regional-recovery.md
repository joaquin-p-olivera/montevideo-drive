# Territorial quality and automatic recovery · stage 11.17

The results below describe the original baseline. See [stage 11.18](regional-acceptance.md)
for cross-sector recovery, photo diagnostics and the approved catalog.
[Stage 11.19](regional-assembly.md) expands the review scope of `recover` to all owners while keeping the targeted camera budget.

Use **Territorial expansion campaign** with a retained, trusted checkpoint
run and the exact certificate printed by that run. The two operations below
write separate review products. Neither modifies the parent archive, local
scene, navigation, collision data or certified model counts.

| Operation | Coverage | Camera use | Output |
| --- | --- | --- | --- |
| `verify-recovery` | Every sector in the checkpoint | None, uses the frozen index | `verified-campaign-report/recovery/` |
| `recover` | All sectors added in the checkpoint's batch history | Bounded by `quality_owners` and `photo_limit` | `regional-recovery` plus the regular all-sector integration and resumable evidence |

For example, run the offline check on the [Rivera checkpoint](regional-rivera.md).

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=verify-recovery -f checkpoint_run=51875118574 \
  -f certificate=3d7993d1c6a92e1e82ecc952d356097a042ebf397e0228027dddb0eddfb4788e
```

For a targeted follow-up, change the operation to `recover` and add
`-f quality_owners=2 -f photo_limit=32`. The default of zero additional
owners keeps the imagery queue offline. A live repeat continues the latest
successful [survey history](regional-campaign-quality.md). Archive the
checkpoint and evidence before GitHub retention expires.

## Reading the results

`recovery.json` records the world, certificate, local source hashes, tile
origins, file digests, proposals and deferrals. Check these against the
intended scene. Each preview is in tile-local east, up, negative north.
The integration manifest hashes the recovery folder on a targeted run.

1. **Buildings.** Load each `supplement` once alongside its owner in an
   inspection scene. Only rejected IDs are eligible. The base uses the lowest
   sampled boundary elevation. The flat roof uses the median boundary ground
   plus the stored median 2024 LiDAR height. The gate requires a valid
   single polygon of at least 4 m², 2–150 m height, support inside one
   tile and ground relief at most 2 m and half the height. Keep courtyards.
   Reject interior overlap with other footprints, roads and sidewalks beyond
   the 2 cm boundary band. Recheck winding, closure and projected area
   after GLB serialization. Estimated volumes do not establish roof shape.
2. **Street objects.** `replaceProps` substitutes the owner's entire proxy
   layer for review. Do not draw both layers. Entries keep the original
   reason, next action and any preview changes. Compare ground radii with
   the owner's road triangles, using the existing prototype rules for
   legacy records. Withhold only inferred canopy trunks encroaching by over
   2 cm. A blocking shelter can use its smaller stop marker. A unique
   same-species local tree within 50 cm and 1 m ground agreement can refine
   the crown and generic height without increasing ground occupancy.
   Measured heights stay fixed. Local canopy evidence may share the same
   LiDAR source. Review flags remain open until independently confirmed.
3. **Wall colors.** `photos.json` counts only previously missing, newly
   measured walls. Preserve building IDs, endpoints and prior measurements.
   Reuse the paired-view selector, budgets, frame exclusions and source
   checks. Unmeasured IDs remain queued. A zero-yield pass cannot establish
   absence of imagery. Inspect `survey.json` for complementary source needs.
4. **Building links.** Compare the local indexed roof projections against
   nearby footprints, including context as a veto. A proposal needs one
   interior candidate at 0.80 IoU or above and no competing local interior
   claim. Only accepted, in-scope regional IDs can be proposed. Inspect
   every proposal before switching owners. The overlap rate measures
   agreement in plan view and provides no height or identity guarantee.

## Restored baseline

The [independent offline audit](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51880789121)
and local replay produced the same report revision
`a4c6f06ffa7eb98761b40b181def31533ee8d633ed0a8d497dcafe0883de4cc9`
and 455 identical GLBs, all with zero validator errors and warnings.

| Check | Result over 352 sectors |
| --- | --- |
| Rejected buildings | 214 estimated of 271. Defer 29 for neighboring terrain, 18 for ground support and 10 for conflicts |
| Props | 40,148 flagged out of 79,226. Preview changes for 1,322 inferred trunks, seven shelters and one tree size |
| Frozen wall index | 39,354 missing colors. The offline audit spends no camera budget |
| Local roofs overlapping accepted footprints | 753 proposed links out of 870. Coverage depends on the local Buceo mesh |

## Eastern Rivera sectors

The [review pack](../../pipeline/reference/recovery/) covers the two full
256 m sectors x1_y-7 and x1_y-8 from #388. These totals extend beyond
the intersection's 300 m square. The 322 accepted buildings are unchanged.
All three rejected models had zero reconstructed height. Their provisional
heights are 6.86, 7.23 and 8.91 m. Among 493 props, 289 require review.
Preview changes withhold four inferred trunks, substitute a stop marker and
resize a tree. Of 332 overlapping roofs, 271 have unique proposals.
Local 879 retains the same candidate and 0.988051 IoU as in the original
handoff. The full audit agrees on all 271 proposals and all three GLBs.

The [targeted photo pass](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51879699494)
analyzed 46 frames with a cap of 32 per owner. The two new measurements
in x1_y-8 both have limited confidence. All five prior tints survived.
Each owner still has 25 estimated street fronts. Check other licensed
viewpoints before raising the budget. The live pass ran the photo stage
first. Two local replays combined its verified photo delta with the
checkpoint geometry and produced identical review packs. The photo file
matches the integration manifest from that run at revision
`e3ae518974e94c4f75517171a22e7b83f45469c53756276c3160dd1bcea58373`.

Sources and attribution follow the [original handoff](regional-rivera.md#sources).
No photographs or raw point clouds are redistributed.
