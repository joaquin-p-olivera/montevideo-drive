# Territorial expansion campaigns · stages 11.1–11.3

In **Actions → Territorial expansion campaign**, choose a neighborhood, a
sector count and **campaign-plan**. The default seed is the 304-sector
pilot. Inspect `plan.json` in `territorial-campaign-plan`, then choose
**campaign** to reconstruct. Only manual builds can request photographs.
Completed builds automatically run the [integration and quality checks](regional-campaign-quality.md).
Nothing is deployed or promoted to the game's catalog.

## Selecting the area

- Use a municipal name such as `Unión` or `Pocitos`. Case, extra whitespace
  and accents are normalized. A positive clipped municipal intersection
  includes a sector. Boundary sectors can also belong to another neighborhood.
- Alternatively use four space-separated grid indices such as
  `-16 0 0 16`. The east and north limits are exclusive.
- Request 2–256 new sectors per campaign. A batch holds at most
  `batch_size` sectors (2–12). A batch size of two requires an even total.
  Packages remain intact. Two consecutive eight-sector packages need
  separate batches even when the limit is twelve.
- Municipal queries are split into disjoint windows of at most 256 cells.
  Candidates need LiDAR envelope coverage, parcels, streets and sidewalks.
  The planner respects repair exclusions and requires an edge-connected
  path through buildable rectangles. It stops if the exact count cannot be
  reached inside the requested area. Start closer to the existing world if
  the chosen neighborhood is disconnected.
- A fresh build surveys again. Live data can change after a planning run.
  The resulting campaign freezes the ordered rectangles, evidence, seed
  revision and budgets. The builder checks sheet identities and envelopes
  and rejects source or seam conflicts. The municipal WFS is not versioned.

## Running and resuming

| Source | Use |
| --- | --- |
| `pilot-304` | [304-sector pilot](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50905139356) with its own index and wall evidence |
| `reference-300` | [300-sector world](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667) and [matching wall campaign](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50851294792) |
| `resume` | Continue the exact unfinished plan using its last successful certificate |
| `repair` | Replan disputed sectors after a failed seam audit against a certified neighbor |
| `next` | Start another area or count from a completed checkpoint |

Set `max_batches` to bound one invocation. Zero runs through the queue.
For long builds, choose a limit that fits the 350-minute job and runner
storage. Each batch restores the certified predecessor and its incremental
cache. Every output directory is staged privately and renamed after all
checks pass. The latest certificate replaces the previous one within the
run. An ordinary later failure still uploads the last successful bundle.
A killed runner or a hard timeout can prevent upload. No progress within
an unfinished batch is guaranteed.

For `resume`, `repair` and `next`, supply the prior workflow run ID in
`checkpoint_run` and the **certificate** digest shown in its summary.
The digest covers the ordered history, plan revision and file inventory.
Use trusted runs. Hashes check integrity, not authorship. Preserve the
artifacts before they expire. GitHub Actions is temporary storage.

Use the **verify-checkpoint** operation with a run ID and certificate to
restore a checkpoint on a clean runner. It checks connectivity, totals
and handoffs without new municipal or camera queries. The compact
`verified-campaign-report` contains the certificate and `summary.json`.
The route peak comes from the recorded browser runs.

### Recovering a failed seam

The default repair budget is two. Continuous urban runs allow five repairs
per batch, including a failure in the first batch. It records both plans and the
diagnostics for each attempt. Failed attempts do not consume the successful
batch limit. Local operators can set `--repair-limit 0` to stop immediately.
Only a successfully certified replacement advances the checkpoint.

Use **repair** manually only when the failed run uploaded both the latest certified
checkpoint and its failed next batch diagnostics. Use **resume** for
transient errors. The repair run compares the input plan, certificate,
failed build revision and sector set. A failed edge, corner or conflicting
building reference must identify one unbuilt sector against a frozen
neighbor. Unknown ownership errors and conflicts between frozen sectors
stop the repair.

Repair surveys the original area again, retains every undisputed sector
and selects connected replacements with municipal, LiDAR and vegetation
or lighting evidence. The updated plan records the previous plan and
certificate, audit digest, deferred cells, replacements and new survey
digests. Check the `repairs` array in `plan.json` before promotion. A
deferred sector still needs reconstruction. A repair never counts it as
built. All validation gates run again.

For a local run, supply `--repair PATH` instead of `--resume`. PATH is
the extracted `territorial-campaign-plan` artifact from the same run.

### Automatic recovery across urban runs

Keep the checkpoint run and certificate pinned. After an exhausted geometry
budget, the controller passes the failed run separately in the area field as
`geometry-RUN_ID`. The failed run supplies only the plan and audit evidence.
On a manual resume from an older workflow, set this field to the last failed
run with complete diagnostics. Locally, add `--geometry-history PATH` to
`--resume`, where PATH contains the extracted failed campaign plan.
A one-off resume with urban target zero stops at the current milestone.
Only a fresh dispatch on main advances the continuous chain.

The planner replays the ordered attempts against the restored world and
pinned surveys, rejecting a different certificate, broken plan lineage,
changed replacements or repeated strategies. It carries the proofs forward
in the next diagnostics artifact. An interrupted LiDAR fetch keeps the
pending geometry eligible. No failed package enters the next build.

- Two fresh neighbors can share a reconstruction rectangle when the exact
  group admits a bounded cover. The selected sector count stays fixed.
- A certified receiver can supply a previously observed footprint to a new
  owner. The existing unique parcel and overlap checks still apply.
- For a new prop beside an existing building, the authoritative polygon
  enters the placement, clearance and navigation stages. Unsafe placements
  remain in review. The frozen package retains its original assets.
- If shared context cannot resolve the conflict, the connected urban planner
  defers conflicting fresh cells. All normal composition and browser checks
  still apply. The workflow stops when it exhausts the dispatch budget.

## What each batch does

1. Reuse frozen source packages and reconstruct the selected LiDAR terrain,
   street and sidewalk surfaces, buildings, vegetation and street furniture.
   Audit seams and rebuild the pedestrian network.
2. Transfer observations only across unchanged owners. With a
   `photo_limit` of at least two (default 4, maximum 100 per new owner), use the repository
   Mapillary secret to inspect only pending new owners. Reuse successful
   observations on a retry. A repeated service failure blocks certification.
   Zero or one queues photography instead. Empty coverage remains an estimate.
3. Recompute the front index and neighborhood architecture, reuse matching
   incremental products, and export near and far GLBs for **all** sectors
   added since the campaign began. Rebuild the municipal territory inventory
   against the same revision.
4. Require pedestrian navigation in every added sector. List legacy gaps
   separately. Check GLBs, streaming, Chromium traversal and the 32 MiB
   resource budget. Verify immutable geometry, pack the complete archive
   and restore it before issuing the certificate.

## Handoff

Extract `territorial-checkpoint` together. `pe.json` and `ge.json` reference
a common `world.zip`. Resolve world asset and metadata paths inside that
archive. Resolve `preview/facades.json` relative to the checkpoint root.

- PE receives terrain, buildings, building dependencies, streets, props
  by kind and the cumulative facade preview. The estimates and measured
  observations remain separate.
- GE receives street and urban descriptors, per-sector prop metadata with
  navigation meshes and accessibility, crossing records and the network
  descriptor. Review inferred crossings before using them for simulation.
- DE receives the plan, territory, observations, camera queue, updated
  front index, generation snapshot and the per-batch certificate history.

These are inspection products. Street surfaces and crossings do not grant
traffic priority. The separate detailed road-paint campaign from #313
and the scheduled municipal monitor retain their reviewed baselines.
Neither automatically changes with an experimental expansion. The
production Babylon renderer, simulation and Pages remain unchanged.

## Local use

Install the dependencies from the workflow. Use an empty destination.
For example, after restoring a matching seed and its observations, run

```sh
python pipeline/regional_expansion_campaign.py --world data/world \
  --revision "$REVISION" --index data/seed/index/index.json \
  --observations data/prior/observations.json --neighborhood "Unión" \
  --count 14 --batch-size 12 --plan-only --out data/plan
```

For offline planning add `--catalog PATH` and one `--survey PATH` per saved
municipal window. To build, omit `--plan-only`, specify a Roofer 1.0.0
launcher with `--roofer`, install the web and validation dependencies,
and set `CHROMIUM_PATH` and `NODE_PATH` as in the workflow. Use
`MAPILLARY_ACCESS_TOKEN` or `--photo-limit 0`.

```sh
python pipeline/regional_expansion_campaign.py --resume \
  --checkpoint data/series/batch-001 --certificate "$CERTIFICATE" \
  --roofer "$ROOFER" --out data/continuation
```
