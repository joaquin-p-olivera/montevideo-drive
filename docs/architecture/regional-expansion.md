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
