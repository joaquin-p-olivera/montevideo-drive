# Territorial recovery and capacity · stage 11.21

![The recovered group of six and five separate owners on the regional grid, with the number of buildings and urban objects by group](regional-deferred.png)

[Run 51977833389](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51977833389) certified the eleven original owners in a single batch. [Independent restoration](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51980879711) and the [offline audit](../../pipeline/reference/deferred-411.zip) cover 411 connected sectors in 85 packages, 26.935296 km² of grid area, 57,729 building meshes and 93,548 prop instances. All 183,051 terrain samples in the new cells are known. The original 400 sectors retain byte-identical building, street and terrain assets. Three older sectors have revised prop previews. The eleven additions supply 2,734 props. With two inferred trees withheld, the net increase is 2,732.

The geometry audit passed 876 edge checks and 459 corner checks. Chromium traversed all 411 cores and the corridor route peaked at 16,682,984 resident and reserved bytes under the 32 MiB limit. The successful campaign job took 24 min 18 s including baseline correction, the new batch, the first survey and browser verification. The separate quality pass and backup are outside this time.

The first attempt encountered a schema mismatch when adapting legacy shelter markers. A second attempt exposed one unsafe placement among 1,297 props in the six-sector package. The final run validated candidate paths against the full obstacles, preserving unplaced evidence for review. The six-sector package passed with 1,296 instances.

- Certificate `8209e9b1cd59e4fe696767b2ae6fc5dd469a49a3f3eefc826fbbcd14a282748b`
- World revision `69f271b7a826726efefacca3b24512c8f5bf49f7ff60af1f36a9ec88ec7894e5`
- Derived parent revision `0313eb3efb5c0e8f205ff67f987a6049ed3cae08ccf32027e28525728c40c146`

## Recover a failed frontier

Choose **Territorial expansion campaign**, **campaign**, **next**, a completed run, its full certificate and **deferred** as the area. Here is the 400-sector input from [stage 11.20](regional-scale.md).

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=campaign -f campaign_source=next \
  -f checkpoint_run=51916432638 \
  -f certificate=1fe7ea260bcc9c83fc21ba730056ebc3ee79ff1d55dc72b68f65c887bde31e3f \
  -f area=deferred -f batch_size=12 -f photo_limit=24 -f quality_owners=11
```

The checkpoint supplies the original survey windows and rejected owners. The planner subtracts already certified owners, checks the municipal envelopes and requires the exact remainder to fit one batch. No replacement sectors are allowed. On the 400-sector checkpoint this gives one six-sector block and five singletons. A singleton has no internal edge. It must share an audited terrain edge with another package before composition and again on archive verification. The normal automatic growth strategy still uses multi-sector rectangles.

The source checkpoint stays immutable. For a disputed building, the pipeline can reuse the exact neighboring footprint only if the frozen reference identifies it, the parcel and owner agree and exactly one fresh polygon has at least 80% intersection over union. The footprint hash, roof reconstruction and seam checks still apply. Missing or ambiguous evidence stops the build.

Some earlier props were previewed before the neighboring building was available. A full bus shelter may become a stop marker at the same surveyed point if the marker clears the building. An inferred canopy without a surveyed trunk may be withheld. Other conflicts block the batch. The derived baseline has its own revision. The plan records the original certificate, parent world, corrections, distances and external polygons. The affected prop metadata retains the original instances. The campaign then checks all frozen packages against this derived baseline.

## Time and photography

The footprint pass indexes the original polygons with an STRtree. For each parcel, only earlier accepted pieces from intersecting bounding boxes can have occupied ground. The largest-first order and exact polygon differences remain in effect. A local comparison on 600 owned polygons from the 304-sector checkpoint returned identical WKB for all polygons in three runs. Median time for overlap resolution fell from 29.35 s to 0.089 s. This microbenchmark excludes acquisition, roof fitting, terrain, cameras, delivery and integration.

The camera pass compares the existing selection with an allocation that prioritizes complete pairs. It changes the allocation only when more fronts have a predicted pair at the same or lower frame count. Each pair must have at least 2 m of separation. The survey records both predicted counts. Visibility alone cannot grant a color measurement.

On the first pass the original allocation predicted pairs on 245 fronts. The revised allocation predicted 356 at the same 176-frame ceiling. All 176 images were analyzed and 117 of 1,651 new fronts received measurements. All 12,745 earlier observation records survived. Rebuilding the visibility index changed the number of previously measured street-facing segments from 10,644 to 10,643. Adding 117 yields 10,760 measured fronts at the checkpoint. Visibility and accepted measurements are different counts.

The integration artifact includes `sources/sightlines.json`. For unresolved walls it ranks up to three Wikimedia Commons or Panoramax references with known labels and numerical headings, including references from neighboring queries. The search uses a 3–65 m distance and a 35° half-angle around the reported heading. Coordinates can identify the subject instead of the camera. Grid bearings are approximate, heading references may differ and occlusion is unknown. These suggestions require manual image, attribution and license review. They cannot supply automatic textures or raise measured coverage.

## Retain and restore

Successful campaign integrations and standalone quality passes create **unpublished draft releases** keyed by source run and certificate. Only the dispatch archive job gets write access. Each draft contains the certified checkpoint including its world archive and incremental products, the additive observation history, its integration manifest and SHA-256 checksums for parts of up to 1 GiB. The integration export can be regenerated separately. Raw LiDAR, raw photos, credentials, processing caches and the large assembled integration export are outside this backup.

The job downloads the assets again, checks each part, verifies the certificate and evidence chain, restores the world and verifies connectivity, coverage and handoffs. An interrupted upload can reuse matching assets. Existing bytes are never overwritten. A published tag or mismatched snapshot stops the job. Drafts have no Actions artifact expiration and remain subject to repository access, retention policies and deletion. This is a repository backup with no off-site redundancy.

Use `operation=backup` to backfill a run that still has both the checkpoint and evidence artifacts. For a restore, use the source key printed by the archive job, even after the original artifacts expire.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=restore-backup -f checkpoint_run=51916432638 \
  -f certificate=1fe7ea260bcc9c83fc21ba730056ebc3ee79ff1d55dc72b68f65c887bde31e3f
```

The [400-sector archive job](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51976612217) verified a 727,768,405-byte part. A [separate restore](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51977127604) reproduced the checkpoint and evidence from that draft.

Use the successful restore run ID with `campaign_source=next` and the same certificate. A more recent successful survey takes precedence over restored evidence. Keep the draft unpublished. Merging code and deploying game content remain separate decisions.

## Capacity planning

`verified-backup-report/capacity.json` and `verified-campaign-report/capacity.json` use the checkpoint's sealed territorial inventory. The urban scenario counts each cell touching an urban polygon once. The department includes suburban, rural, disputed and partial cells. The 400-sector baseline has 8,520 distinct cells, 3,221 with some urban area. Of 8,120 remaining cells, 8,103 are reachable survey prospects, nine require a LiDAR coverage check, four need prior repairs and four are disconnected. A survey prospect does not guarantee reconstructible streets, parcels, sidewalks or roofs.

| Scenario from 400 | Urban | Department |
| --- | ---: | ---: |
| Additional cells | 2,821 | 8,120 |
| Distinct pending LiDAR sheets | 397 | 841 |
| Batches of up to 12 | 236 | 677 |
| Campaigns of up to four batches | 59 | 170 |
| Runner hours at fixed rates | 98 | 282 |
| Runner hours with integration proportional to world size | 181 | 964 |
| Analyzed frames at observed rate | 30,480 | 87,732 |
| Final compressed checkpoint | 5.5 GB | 14.7 GB |
| Final compressed integration | 15.7 GB | 41.4 GB |
| Retaining every future campaign checkpoint | 187 GB | 1,317 GB |

Calibration uses [run 51916432638](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51916432638). Four batches added 46 cells with two reconstruction workers and two Roofer jobs per worker. The campaign took 4,578 seconds and integration 1,408 seconds. The survey analyzed 353 first-pass and 144 follow-up images. Checkpoint and integration artifacts occupied 687,926,803 and 1,945,003,702 bytes. The time model holds average campaign cost per batch constant and either holds integration constant or scales it by total cells at the end of each campaign. Storage uses average compressed bytes per cell in decimal GB, excluding extra evidence, backup packaging, retries and temporary workspace.

At 411 sectors the same model leaves 2,810 cells in the urban scenario and 8,109 in the department scenario. The updated estimates are 97.8 and 181.5 runner hours for urban coverage, and 281 and 957 hours for the department. See `capacity.json` inside the offline audit.

These are planning scenarios with no completion guarantee. They exclude queueing, archive jobs, manual work and infrastructure changes. Full-world validation can grow with the map, rural density differs from the calibration sample and observed frame counts leave many fronts unresolved. Plan for sharded integration and incremental retention before the whole-world export approaches runner disk limits. Route streaming bytes measure a specific traversal and cannot predict total RAM, GPU memory or FPS.

## Next expansion

[Stage 11.22](regional-integration-500.md) uses this checkpoint to prepare eight connected batches, reuse verified products and deliver incremental integration files.
