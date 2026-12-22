# Regional expansion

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
   and ownership before composing the world.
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
