# F1-19 · Resumable regional photo survey

Start **Regional photo campaign** from Actions on main. The campaign takes
the queue produced by [Regional street fronts](regional-fronts.md), surveys
owners without a previous report, keeps the other owners intact and rebuilds
the coverage map. It never changes a GLB, the game or the certified world.

## Inputs

| Input | First campaign | Meaning |
| --- | --- | --- |
| baseline_run | 49661494621 | Certified world backup |
| revision | 4caf77b4207762fb8e55f5fdc49f3ff449a0a86b8276d135b89c4d00ef3c92d1 | Exact combined catalog |
| index_run | 49698643320 | Run containing regional-street-fronts |
| prior_run | 49697890387 | Run containing the measurements used for that index |
| limit | 24 | Maximum selections per new owner on a pass |
| resume_run | Optional | Earlier campaign with compatible checkpoints |

The default parameters automatically restore the [completed run](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49702348535)
to avoid repeating thousands of selections. For other parameter combinations
use resume_run to recover an earlier attempt. Keep all input IDs fixed for a resume. For a fresh index built without
observations, clear prior_run. A prior survey belongs to exactly one world
revision. The public measurements contain derived statistics, image identifiers
and source dates. The Mapillary token is supplied to survey steps only. No
signed image URLs, camera frames or raw JPEGs are needed in the archive.

The first queue contains 16 batches of 12 sectors and one of 8. It includes
six previously surveyed owners because their coverage is incomplete. These
six stay in the report without spending the new photo budget. There are
194 new owners, with at most 4,656 selections on a successful first pass.
A selection is counted per owner sector. The same image can be useful to
two sectors. The unique supporting image count includes only image IDs cited
by accepted measurements, including previous measurements.

## First survey results

The [initial attempt](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49700495752)
saved 190 sectors. After excluding non-finite road distances, the
[recovery](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49702348535)
finished the four missing sectors. The original 190 checkpoint files
were byte-identical after recovery. Pull requests replay the completed
checkpoints without a Mapillary credential while the input archives exist.

| Metric | Result |
| --- | ---: |
| New analyses counted by sector | 4,453 |
| New sectors with at least one supported tint | 183 / 194 |
| Owner sectors with a bounded, truncated inventory this pass | 167 / 194 |
| Street segments with tint before the campaign | 184 / 31,402 |
| Street segments with tint after the campaign | 3,344 / 31,402 |
| Distinct buildings with supported tints | 2,094 |
| Distinct image IDs contributing to those tints | 2,868 |

Four new sectors had no selections. Seven more had photos but gained
no usable street tint. The other sectors may still need additional views.
Of the 3,344 tints, 700 have higher confidence and 2,644 have limited
confidence. The evidence is for review before material or geometry changes.

![Batch review for the completed campaign](regional-campaign.png)

## Restart and recovery

- The queue is verified against the index once per worker, before any
  observations change. Its order, the world, input revisions, budget and
  measurement code identify the campaign. Splitting the work differently
  leaves the campaign identity unchanged.
- Four workers receive disjoint stripes through the ordered owners. Each
  runs up to two sectors concurrently using the existing bounded downloader.
  Successful sector results are written atomically and sealed individually.
  Each runner exports checkpoints at the midpoint and at the end. An interrupted
  runner can repeat work since the last successful upload. Interrupted
  sectors start over, so network retries can consume additional requests.
- Rerun failed jobs or supply resume_run when dispatching again. The
  workflow restores available checkpoints and revalidates the signature,
  owner IDs, segment IDs and counters. Missing or damaged sectors run again.
  Changing the budget or source revisions starts a different campaign.
  Keep the original inputs when supplying an explicit checkpoint archive.
- The collector orders results by the frozen queue. If a sector is missing,
  inspect photo-campaign-progress before retrying. Partial measurements
  never replace the previous observation set. Recovery needs no new survey
  when all owner receipts are already valid.
- A completed run provides regional-wall-measurements and regional-street-fronts.
  Use the completed run ID for **both** the index and prior measurements to
  continue from that state. A full first pass leaves no unsurveyed owners
  in that world. Surveying the same owners with different camera positions
  is a separate follow-up, available via the bounded F1-18 survey.
- Keep the baseline and evidence outside transient Actions storage for
  long-lived reproducibility. The campaign requests 30 days of artifact
  retention. Input artifacts have their own expiration dates.

## Reading the result

Extract regional-street-fronts and open **campaign.html**. Expand a batch
or search by sector ID. Compare new tints with total supported segments
and use the link to **index/coverage.html** to inspect the geometry.
A truncated inventory means that the service may have more photos than
the bounded query retrieved. A completed sector can have zero useful
pictures. Absence of evidence does not mean that a frontage is absent.

The summary separates successful image analyses, accepted wall measurements,
and the subset of measurements usable for a mesh-supported street frontage.
The last group combines the [Mapillary](regional-mapillary.md) gates with
the road visibility, orientation, fit and exclusion checks of F1-18.
A measured tint cannot verify real building details or opening positions.

## Local reproduction

Use Python 3.12 and the existing GIS dependencies. Restore the certified
catalog to data/world and extract the two input artifacts to data/seed and
data/prior. Set REVISION and supply MAPILLARY_ACCESS_TOKEN through the
environment for live work. To reproduce a completed job without any
Mapillary access, extract the four photo-checkpoints archives into the
same data/state folder, omit the token and add --require-state to scan.

```bash
export PYTHONPATH=pipeline OPENBLAS_NUM_THREADS=1
python -m unittest discover -s pipeline/campaign_tests -v
args=(--world data/world --revision "$REVISION" --index data/seed/index/index.json
      --observations data/prior/observations.json --state data/state --limit 24)
python pipeline/regional_campaign.py scan "${args[@]}"
python pipeline/regional_campaign.py collect "${args[@]}" --out data/result
```

For a new index without previous measurements, omit --observations in
both commands. Rerun scan with the same state after a failure. Always
choose a fresh output directory for collect. The live survey and the
offline collector use the same geometry and evidence checks.
