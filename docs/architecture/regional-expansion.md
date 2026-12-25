# Regional expansion

For connected multi-batch builds by neighborhood or grid bounds, see the
[territorial expansion campaign](regional-expansion-campaign.md).

Run **Montevideo territorial plan** in GitHub Actions. Pull requests and
the default `plan` operation exercise the offline [territorial inventory](regional-territory.md).
Choose `expand` to build and verify a separate world. The workflow has
read-only repository permissions. It never deploys the game or Pages.

## Run a campaign

The default artifact inputs pair the 300-sector backup with its street
index and 12,453 wall observations. A run requires all three artifacts.
If they expire, supply retained runs with the same verified revisions.

```sh
gh workflow run regional-territory.yml -f operation=expand -f count=4 -f survey_job=0
```

- `count` requests exactly 2–12 new sectors. This bounds a single runner
  and fits one new owner batch in the photo survey. The builder uses one
  package at a time and two Roofer jobs.
- `survey_job=0` uses the four reviewed cells in `edge-survey.json`.
  Repeating this against a world containing those cells stops before
  reconstruction. It does not advance the baseline.
- `survey_job=1` surveys the highest-ranked window using live IM parcels,
  streets, sidewalks, trees and lamps. Higher positive ranks select other
  windows. Ranks are recomputed from the supplied world **before** survey
  evidence, so check `planning/job.json` for the actual bounds and targets.
  Only windows touching the certified world qualify. A request surveys
  at most 256 cells. Only eligible targets can enter the connected build.

## Checks and outputs

1. Restore and verify the world, street index and previous campaign. Check
   coverage, revisions, ownership queue and municipal source envelopes.
   Choose an exact connected set of compact rectangles. A shortage of
   eligible cells stops the run without relaxing exclusions.
2. Import all frozen packages. Stage the LAZ sheets for new packages,
   reconstruct terrain, streets, buildings and props, then audit seams
   and ownership before composing the world. Composition joins available
   [sidewalk meshes and conditional crossings](regional-props.md#combined-pedestrian-network)
   and reports older sectors that still need navigation data.
3. Verify the original sectors and transfer wall measurements by footprint.
   Rebuild the front index, queue missing photos, compute provisional
   finishes and neighborhood typologies, and export near and far GLBs for
   the added sectors. The preview is for inspection. Estimated finishes
   stay separate from measured colors. No new photos are downloaded.
4. Recompute the territory inventory against the expanded index. Validate
   GLBs, traverse every sector and a connected route in Chromium, check
   the 32 MiB streaming budget and compare all frozen sectors. Pack and
   restore the archive before uploading reusable outputs.

| Artifact | Contents |
| --- | --- |
| `expansion-diagnostics` | Planning evidence, build plan, available progress, audit, stage logs and browser checks, including partial results on failure |
| `expansion-facades` | Inspection preview, architectural assignments and procedural estimates |
| `montevideo-territory` | Updated interactive inventory, JSON, GeoJSON and CSV |
| `regional-street-fronts` | New index, extension report and pending photo campaign |
| `regional-wall-measurements` | Verified observations bound to the new world revision |
| `certified-world-backup` | Restored and checked world archive |

For the next campaign, review a **successful** run and supply its run ID as
both `baseline_run` and `input_run`, the reported SHA-256 as `world_revision`
and a live `survey_job`. A later photo campaign can supply `input_run` if its
index and measurements belong to that same world. The workflow does not
promote the new revision automatically. Preserve the artifacts before they
expire. On failure, inspect the failed step and any diagnostics, correct
the input or investigate the failed package, then rerun from the last
approved baseline.

## Local planning

With the restored inputs in the same layout as the workflow, run from the
repository root using the workflow's Python dependencies.

```sh
python pipeline/regional_expansion.py --world data/world --revision "$REVISION" \
  --index data/seed/index/index.json --observations data/prior/observations.json \
  --plan-only --count 4 --out data/rehearsal
```

Pass `--catalog` with a local municipal LiDAR inventory to avoid fetching
the live catalog. Use `--survey` for a complete saved survey or `--job` for
a live window. For local reconstruction, omit `--plan-only`, set `--roofer`
to a Roofer 1.0.0 launcher and use a fresh output directory. Local Python
outputs remain provisional until the workflow's independent mesh,
browser and archive checks pass.

## Incremental regeneration

The `regenerate` operation runs on an already certified world. It checks
the archive and its wall observations, refreshes the full front index,
photo queue, estimates and neighborhood report, and exports both levels
of detail for 1–12 requested sectors. This path does not run Roofer, fetch
new imagery, or change terrain, streets, building shells or props.

For the 304-sector pilot, use the following command while the input
artifacts are retained.

```sh
gh workflow run regional-territory.yml -f operation=regenerate \
  -f baseline_run=50905139356 -f input_run=50905139356 \
  -f world_revision=b8c45740b7cd4f58c8e039b5c526abdfc4e03c934f25432bae38bcc8bbd8b3ef \
  -f preview_tiles='x-24_y2 x-25_y2 x-26_y2 x-27_y2' -f verify_replay=true
```

Both `expand` and `regenerate` publish `regional-generation-cache`. The
next run looks for this artifact on `input_run`. If absent or expired,
it starts cold. Set `cache_run` to an earlier successful run to reuse
products after a separate photo campaign. An explicit unavailable run
fails. Use trusted runs from this repository. Hashes detect changes and
damage but do not authenticate an artifact's producer.

A regeneration publishes an updated `regional-street-fronts` and matching
`regional-wall-measurements`. Keep the original `baseline_run` and world
revision, and use the regeneration run as `input_run`. A later expansion
can use the same snapshot. Its previews cover the new sectors, so an
unseen preview still needs both meshes.

| Product | What triggers work |
| --- | --- |
| Front geometry | Owner mesh, urban metadata, footprint or a road or blocker within the visibility search envelope. Extended footprints are included. |
| Finishes | A wall needing an estimate, its geometry or the same-building or nearby measured samples that can influence it. The search uses matching building styles at 120 m and then 320 m if needed. |
| Architecture | Frontage geometry, height, style or the municipal neighborhood reference. A changed map revision invalidates all assignments. |
| Meshes | Selected walls, owner records, footprints, estimates or architectural assignments. A damaged near or far mesh rebuilds the pair for that sector. |

Each layer also pins the relevant generator code and library versions.
Preview reuse compares exact source coordinates before computing wall
normals, which can differ slightly between CPUs. The only historical
geometry compatibility exception is the exact pair of detector recipes
from the 300- and 304-sector campaigns. Their detector dependencies
differ only in the text of a seam validation error. Other recipe changes
require fresh front geometry.

The snapshot contains geometric evidence before photo overlays. Every
run reapplies the current observations and reassembles the global
manifests. A world revision change alone does not invalidate every local
product. New and removed sectors are reported separately from changed
world assets. A failed manifest integrity check stops reuse. Missing or
damaged individual products are rebuilt. Inspect `changes.json` in the
snapshot for counts and per-sector reasons.

For a local run, use a new output folder each time. Omit `--reuse` on
the first run. To verify a warm run in Actions, enable `verify_replay`
with `regenerate`. It repeats the same request, compares every file except
the change reports, and requires zero rebuilt products.

```sh
python pipeline/regional_incremental.py --world data/world --revision "$REVISION" \
  --observations data/prior/observations.json --tile x-24_y2 \
  --reuse data/previous/incremental --out data/updated
```

### LiDAR inputs

Terrain preparation uses a separate, disposable cache. The expansion
workflow enables it with `REGIONAL_TERRAIN_CACHE`. For a local staged
plan, pass `--terrain-cache data/terrain-cache` to `regional_area.py`.
Use a dedicated directory, separate from previous build outputs.

Every run hashes the staged LAZ bytes for each sector including its
processing halo, plus the grid, processing options and terrain recipe.
A hit restores the verified height grid, GLB, metadata and optional
context cloud. Only sheets needed by a cache miss are decompressed.
Seams are always evaluated across all adjacent sectors. The cache
does not monitor remote files with unchanged URLs. Refresh the staged
inputs when municipal data changes. New urban reconstruction and prop
placement still run at package granularity. Frozen world packages remain
immutable. The changes report compares their published asset hashes
and does not authorize replacing them.

## Municipal change monitoring

[Regional municipal changes](../../.github/workflows/regional-municipal.yml)
checks the 304 pilot sectors on Mondays at 07:27 UTC. The coverage is the
300 reference sectors plus the four edge survey sectors, checked against
the sector IDs in [the 304-sector front index](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50905139356).
The first successful run on main establishes a baseline. It cannot tell
when existing municipal records changed relative to the certified meshes.

To run a comparison immediately after merge, dispatch the workflow on main.
Every successful scheduled or manual scan becomes the next comparison point.
The workflow ignores PR samples and failed runs. A missing artifact on a
known prior run stops the scan. Use the manual **reset** option only for an
intentional new series, for example after artifact expiration or a scope
change. Keep a copy of each delta needed for a later review. Artifacts
expire after at most 90 days.

### Reading the municipal-monitor artifact

- `snapshot.json` records the grid, sectors, source names, property
  selection, LiDAR mode, content fingerprints, spatial dependencies and
  pending absences. The digest checks integrity. Use only trusted snapshots.
- `changes.json` distinguishes initial coverage, actual additions,
  modifications and confirmed removals. It links both revisions and lists
  old and new dependencies. Compare `geometry`, `attributes` or grouped
  `assignment` fingerprints to distinguish shape and record changes.
  A move outside the monitored footprint appears as an absence. A source
  that renumbers stable IDs can produce additions and pending removals.
- `queue.json` groups the union of affected old and new sectors into
  review batches of at most 12. Each sector lists direct layers, additional
  layers within the 60 m processing halo and candidate processing stages.
  Batches are for review and can be disconnected. They are not construction
  package boundaries. No queue entry implies a verified change on the ground.

Review the affected sources before refreshing regional inputs. Rebuild and
certify affected packages with fresh data before using the incremental
regeneration workflow. Its own dependency checks determine downstream reuse,
including more distant color dependencies. A new observation snapshot alone
cannot refresh a cached LAZ file or rebuild a building. The monitor never
publishes meshes, changes the game or promotes an archive.

### Coverage and failure handling

The monitor queries the Intendencia de Montevideo in EPSG:5382. It reads
the 16 regional WFS layers, entrances, construction permits, department
boundary, zoning, neighborhoods, special planning areas and the LiDAR
catalog. See [the field list](../../pipeline/regional_municipal_sources.py).
The Rambla sidewalk view is geometry-only. The accessibility layer
(`mapstore-tematicas:acc_veredas_accesibles`) tracks segment geometry,
ID, ramp presence and reported count. The first comparison with a
pre-survey snapshot initializes this layer without scheduling the city.
Existing junction work moves from deferred to pending once. A replay
of a pre-survey snapshot leaves survey evidence unavailable. Address text, tax fields,
contractors, raw geometry and download URLs are excluded from artifacts.
The vector counts describe selected records after spatial filtering and
deduplication. Permit counts refer to groups by municipal ID and parcel.
Planning counts refer to sectors intersecting each layer.

Vector queries use windows of at most 4 × 4 sectors plus context. The two
keyless views use explicit ordering and split oversized windows. Conflicting
overlaps, unknown totals, truncated pages or unavailable sources stop
publication. A missing record must be absent in two consecutive successful
scans to enter the removal queue. A returning record is compared with its
last observed value. Polygon winding and page order do not trigger work.
Planning polygons are compared per clipped sector so an edit elsewhere in
a neighborhood does not invalidate the entire neighborhood.

Every selected LiDAR sheet requires coverage and a municipal download URL.
The scheduled scan checks the envelope, link, file size and SHA-256 of the
first 375 bytes via HTTP range requests. It can miss changes farther into
a file with an unchanged size and header. For full byte verification start
a separate series with `--lidar full` on **both** runs. This streams all
selected sheets on every pass and can transfer several gigabytes.

### Local comparison

Use Python 3.12 with NumPy and Shapely 2. Run from the repository root.

```sh
python pipeline/regional_municipal.py --tiles x-27_y2 x-26_y2 x-25_y2 x-24_y2 --out first
python pipeline/regional_municipal.py --tiles x-27_y2 x-26_y2 x-25_y2 x-24_y2 \
  --previous first/snapshot.json --out second
PYTHONPATH=pipeline python -m unittest discover -s pipeline/municipal_tests -v
```

Omit `--tiles` for the pilot. Use `--index` with a sealed front index or
territory plan for a separate coverage series. For large inventories,
select bounded groups with `--tiles` and keep each group's history separate.
Include only sectors with LiDAR coverage. A run requires a fresh output
directory and identical coverage, source definitions, grid and LiDAR mode
across comparisons.

## Rebuilding packages after municipal changes

[Regional package refresh](../../.github/workflows/regional-refresh.yml)
follows successful scheduled and manual monitor runs on main. The workflow
checks the run origin, snapshot, change report and derived queue. A first baseline with no pending work skips the world download. Subsequent
runs check the backlog even when the latest scan has no changes.
The initial approved input is the 304-sector backup from run `50905139356`.
The workflow has read-only repository permissions. Its output is a candidate
for review, with no changes to the approved backup, facade campaigns or game.

### Choosing work

Use both direct and halo dependencies from the old and new locations.
Sector requests are expanded to the original region's complete tile set,
including neighbors in the same package. A region is rebuilt once even if
it appears in several review batches. Entirely unaffected regions retain
their source revisions.

| Changed sources | Work |
| --- | --- |
| Trees, palms, lamps, bus stops, containers, bike racks, junctions or accessibility survey alone | Refresh the point cloud and placement evidence. Check the terrain against its certified mesh. Reuse street and building geometry, rerun [prop placement and sidewalk navigation](regional-props.md#pedestrian-clearance-and-navigation) and validate the combined world. |
| LiDAR, parcels, blocks, green space, streets or sidewalks including Rambla | Regenerate terrain, building models with Roofer, street surfaces and props for the entire package. |
| Other monitored layers | List in `deferred`. Planning polygons and architectural references need a reference update. Accesses and permits feed facade context. Road inventory and pedestrian street changes require separate handling outside these raw generators. |

Each refresh uses a fresh temporary cache for the selected packages.
The actual downloaded WFS inputs must agree with the monitored geometry,
selected properties and sector membership. The LAZ checks use the same
mode as the monitor, including its header-only limitation. The comparison
records the full SHA-256 of each staged sheet. A pending absence in a
required layer holds only the package containing its core or halo.
Other packages can proceed.

### Persistent queue and scheduling

The workflow serializes runs on main. It restores the latest successful main
refresh checkpoint and its isolated candidate when present. The approved
world is the starting point for the first build. A later refresh uses the
last verified candidate, preserving previous successful packages without
promoting them. An unchanged scan still retries outstanding work. Replaying
a scan cannot enqueue its completed changes again. Older run IDs and
conflicting snapshots for the same ID are rejected.

The queue combines each sector's pending direct and halo layers. Direct
evidence takes precedence when both mention one layer. Deferred reference
updates remain visible for separate handling. When a refresh missed an
intermediate scan, the next run compares the last checkpoint inventory
with the current one to recover net changes. This cannot reconstruct
intermediate edits that already reverted. The monitor retains records on
their first absence, so the same deletion safeguard applies during recovery.

Within the default 12-sector budget the scheduler uses the following order.

1. Longest wait since arrival or last attempt. A failed attempt goes behind
   older unserved work on the next cycle.
2. Highest impact per estimated cost. Each direct sector-layer pair scores
   two points and each halo-only pair scores one. Cost is one unit per
   sector for props alone and two for a full rebuild. These relative weights estimate work.
3. Package ID for reproducible ties.

The budget counts attempted sectors. A package that cannot fit waits intact
while smaller packages remain eligible. A failed download or rebuild leaves
that package queued. The validator first tries all successful builds together
to allow coordinated seam changes. If that fails, it checks additions in
priority order against the last passing combination, reusing staged builds.
A rejected addition stays queued. This fallback can postpone groups that
require simultaneous changes. No package is cleared until the accepted
combination has passed geometry checks and been archived.

### Reading and resuming a refresh

- **municipal-refresh-report** contains `refresh.json` with package status,
  priority, blocked sectors, failures, remaining work and the candidate
  revision. Follow each validated job's `report` to `combined/` or
  `trial-N/` for its `seams.json` and `comparison.json`. A checkpoint can
  succeed with work remaining. Check `partial` and `pending` outcomes.
- **municipal-refresh-checkpoint** contains the sealed `backlog.json` and
  matching `snapshot.json`. The sector history includes scan and cycle,
  observed layers, holds, attempts and the validated asset and object
  differences. Inspect a sector with
  `jq '.history["x-21_y-7"]' backlog.json`.
- **municipal-world-candidate** contains `candidate.zip` whenever the
  checkpoint has a candidate, including when that candidate is unchanged.
  Check the report before treating it as newly generated. It stays separate
  from the approved world, game and deployment.

The comparison rejects unrelated package edits, frame or membership changes,
lost terrain coverage, newly empty layers, additional dropped surface triangles
or rejected buildings and non-prop mesh changes on a prop-only path. Height
and fit statistics are diagnostics for review. Differences against the
input world can predate the current scan.

Automatic retries use the next monitor run. For an earlier retry, dispatch
`regional-refresh.yml` on main with the latest monitor run ID. A larger
`limit` can process packages over the previous budget. The workflow
publishes the checkpoint last and restores only successful runs. Missing
or corrupted artifacts on a known prior run stop processing. Retain copies
of both artifacts together before expiration (at most 90 days). For a
deliberate promotion, update the pinned backup run and revision together
to the exact validated candidate. Unrelated baseline changes and monitor
resets require a reviewed new series.

To reproduce two cycles locally on Linux, use the GIS dependencies from
the workflow, a Roofer 1.0.0 launcher, a restored certified world and two
monitor artifact directories. Use a fresh output directory per attempt.
For a checkpoint downloaded from Actions place `candidate.zip`, if present,
beside its `backlog.json` and `snapshot.json`.

```sh
python pipeline/regional_refresh.py --monitor data/first --scan 1 --world data/world \
  --revision "$REVISION" --roofer "$ROOFER" --out data/a
python pipeline/regional_refresh.py --monitor data/second --scan 2 --previous data/a \
  --revision "$REVISION" --world data/world --roofer "$ROOFER" --out data/b
PYTHONPATH=pipeline python -m unittest discover -s pipeline/refresh_tests -v
```
