# Incremental regional integration · stage 11.22

![Certified sectors in light blue and the eight proposed batches around Montevideo](regional-integration-500.png)

The [restored checkpoint](regional-deferred.md) still covers 411 certified sectors. The [plan](../../pipeline/reference/expansion-500.zip) selects 89 of 267 eligible sectors in 16 reconstruction rectangles across 40 LiDAR sheets. The target covers 32.768 km² of grid cells, including partial coastal cells. Selection does not guarantee that all 89 will survive reconstruction and seam checks.

## Reproduce the plan

The [municipal survey](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/52151962370) used `auto-500`. The [pinned replay](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/52153146410) returned the same plan byte for byte. Both start with the same 411 sectors and the follow-up index with 10,838 measured fronts.

```sh
cert=8209e9b1cd59e4fe696767b2ae6fc5dd469a49a3f3eefc826fbbcd14a282748b
gh workflow run regional-territorial-campaign.yml \
  -f operation=campaign-plan -f campaign_source=next \
  -f checkpoint_run=51984152826 -f certificate="$cert" \
  -f area=planned-500 -f batch_size=12 -f count=89 \
  -f photo_limit=12 -f quality_owners=12
```

The pinned mode reuses 26 survey windows. It checks the source certificate, world, evidence index, municipal boundaries, neighborhoods, current LiDAR catalog, budgets, frontier, ranking and complete group order. It does not refresh the municipal feature counts inside those windows. Use `auto-500` for fresh surveys if sources or selection policy change. A changed plan requires review.

To build after review, switch the operation to `campaign`. The expected totals are 423, 435, 447, 459, 471, 483, 495 and 500. A positive `max_batches` sets a checkpoint boundary. Use `resume` with the last successful run and certificate to continue. The existing conflict recovery policy can replace disputed sectors. Inspect the final plan and repair log for changes. If the checkpoint artifact expires, [restore the backup](regional-deferred.md#retain-and-restore) and use that restore run with the same certificate.

## What is reused

The quality job looks for the latest successful dispatch with products for the input certificate, then the original source recorded in the first batch. An unavailable or invalid product manifest falls back to checkpoint products or fresh computation. A damaged sector file is rebuilt locally. Product artifacts may expire independently of backups.

- Facade finishes, architectural assignments and near and far meshes use the existing incremental keys. These include measurements, building owners, geometry, materials and generation recipes. All exported models still pass the GLB validator.
- A recovered sidewalk mesh depends on its frame, the surrounding 3 × 3 street and object layers and all building footprints intersecting its buffered window, including distant owners. The global pedestrian graph is always rebuilt.
- `regional-integration-metrics` records timings and invalidations separately from the sealed export. `regional-products-<certificate>` stores reusable inputs for future runs. Run `prime` with a checkpoint run and certificate to compare a cold build and a warm replay without changing the survey or certifying a new world. The [411-sector comparison](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/52152373248) checks the facade revision, mesh hashes, sidewalk inventory and global network.

## Browser certification

Each target campaign invocation starts and ends with full Chromium sweeps, including a planned early stop. For intermediate batches, the process keeps the last verified single-core observations in memory. Changed owners, immediate neighbors, remote building dependencies and the first two cores are visited again. Changes to the lab, test script, runtime or coordinate frame invalidate reuse. A restart always begins with an empty cache.

The route, transitions, retries, outside-world unloading, byte limits, streaming checks, geometry, GLBs and archive restore still run at every checkpoint. Each verification records the visited count, reused IDs and source revision in `browserCoverage`. A failed batch can leave an intermediate checkpoint as the latest resumable result. Its coverage is explicit.

The [Chromium benchmark](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/52153006247) ran twice on the same 411-sector export. For the replay it invalidated the last 11 sectors and their spatial and building dependents. It checked visible building IDs, triangle counts and resident plus reserved bytes for all owners.

| Sweep | Fresh core visits | Reused observations | Route samples | Seconds |
| --- | ---: | ---: | ---: | ---: |
| Full | 411 | 0 | 81 | 338.146 |
| Intermediate replay | 37 | 374 | 81 | 71.920 |

The 78.7% reduction measures the browser sweep under this workload. Total campaign time also includes reconstruction, photography, geometry validation, packaging and restoration.

## Apply an integration delta

Every successful quality run retains the full inspection export. With a previous integration manifest, the job also publishes `regional-integration-delta`. Its `delta.json` lists the source and target integration revisions and all added, changed and removed paths. The target manifest and changed files are included. Consumers need the matching full base export and the approved target **integration revision** from the quality report.

```sh
python pipeline/regional_campaign_delta.py apply old-export delta new-export --revision "$approved_revision"
```

The command checks the source export, copies into a fresh directory, omits removed files and verifies the entire new inventory and PE, GE and quality coverage before publishing. The base remains unchanged. If the base is unavailable or differs, download the full target export.

To verify an earlier pair of full integration runs on a clean runner, use their run numbers in chronological order.

```sh
gh workflow run regional-territorial-campaign.yml -f operation=verify-delta \
  -f checkpoint_run=51916432638..51977833389
```

These workflows prepare inspection artifacts for PE and GE. They do not change the production game, publish a playable area or measure player FPS.
