# Cumulative road inspection

The [stage 10 survey](regional-street-plan.md#road-infrastructure-survey)
is a snapshot. The campaign preserves every sector that already has an
image and collects new observations only for the others. Nothing in the
pipeline changes the game, road network or pedestrian permissions.

## Running a campaign

Run **Regional road campaign** in Actions with the default inputs to
unpack the bundled review data without new downloads.

For a new acquisition select a **Regional street plan**
run with both `regional-street-plan` and `regional-road-survey` artifacts.
Use the same seed run for all batches. Run 51352840920 is an example with Mapillary signs and the Buceo
reference image. It does not contain a pedestrian world. To evaluate pedestrian links, first create a street plan with the
desired world revision. Supply the corresponding world backup run when a
pending sector references that network.

Set `limit` to the number of pending sectors or 0 for the entire remainder.
To continue, set `resume_run` to the most recent campaign run with
`road-checkpoints`. This includes failed runs that got as far as saving
sectors and uploading state. Each successful sector is saved independently.
Always retain the seed and the latest complete set of checkpoints before
the Actions artifacts expire. Use one writer per campaign.

Optionally provide a sign survey run covering the same sector IDs.
Only independent Mapillary sign observations are imported. Its OSM
associations, imagery and street geometry are discarded. Recompute the
matches against the original controls. Conflicting feature IDs fail closed.

The workflow compares a fresh publication with an offline replay. It
uploads sector receipts, the cumulative survey and unpacked PE geometry
separately. The PR job verifies the bundled review pack without starting
a new municipal survey.

### Local commands

Use Python 3.12 with the dependencies in
`.github/workflows/regional-road-campaign.yml`. Extract the two seed
artifacts into separate folders. Use fresh output directories.

```sh
python pipeline/regional_road_campaign.py run --streets data/streets \
  --base data/seed --state data/checkpoints --limit 12 --out data/first
python pipeline/regional_road_campaign.py run --streets data/streets \
  --base data/seed --state data/checkpoints --all --out data/complete
python pipeline/regional_road_campaign.py run --streets data/streets \
  --base data/seed --state data/checkpoints --offline --out data/replay
diff -qr data/complete data/replay
```

Use `--world` for the restored pedestrian world, `--signs` for the
additional survey, `--catalog` for a saved municipal sheet index and
`--cache` to read existing municipal LAZ files. Supply the same evidence
options for replay. A resumed batch may need the same sheet again for
different sectors. Checkpoints bind source SHA-256 hashes to the seed
revision and processing recipe. Checkpoint reuse stops if a shared sheet
changes, the previous footprint changes in the index, a tile is corrupt
or the source revision differs. Start a separate state folder for changed
inputs.

Sheet processing uses the highest non-noise return per 25 cm pixel with
a common absolute elevation ordering. The 16 m margin covers the detector
windows. Three downloads can overlap. Each sheet is decoded once within a
batch, then distributed to every selected sector that needs it. Failed
downloads leave the affected sectors pending while independent sectors can
finish. Temporary source downloads are discarded. Rasters and street
photographs are excluded from the outputs.

## PE handoff

```sh
python pipeline/regional_road_campaign.py unpack \
  --pack pipeline/reference/road-review.json.gz --out data/review
```

Verify `index.json` and use its tile hashes for on-demand loading.
Coordinates are absolute east and north in EPSG:5382 metres. Subtract
`origin` from `worldXY` or each `pathXY` endpoint. Use local east for
Babylon X and negative local north for Z. Heights require the terrain
or road surface. Owners are assigned by the observation site or axis
part. Keep a segment crossing the boundary with its owner.

| Field | Interpretation |
| --- | --- |
| `survey` | Receipt and survey hash. New sectors also carry source sheet IDs and two-metre road probe counts. Inherited sectors lack this coverage measurement. |
| `controls` | OSM nodes, tags and dates. One intersection can have many approach nodes. |
| `signs` | Mapillary detections and original class labels. Dates, where present, are epoch milliseconds. Never infer exact pole pose or facing from these points. |
| `paint` | White or yellow candidate segments, observed support in metres, stable observation IDs and source references. Compare any `reviewWith` neighbors before drawing. |
| `probes` | Transverse detection diagnostics. A zebra pattern has no surveyed stripe endpoints. Treat unstable results, unmarked conflicts and road mismatches as review only. |

A longitudinal source is [IM axis ID, street tile part index]. Other
sources point to an OSM control ID, a pedestrian network edge ID or a
reviewed reference within its tile. Paint proposals can be fragments
of one marking. A point, fragment or repeated probe is not a unique
physical asset.

`same-class` requires exactly one same-class OSM node within 12 m and
exactly one matching detection for that node, including neighboring
sectors. Stop versus give-way conflicts are withheld. Time, heading,
left/right assignment and visibility remain unverified. `controlFeature` links the control point to its matched detection.
`nearbyWarnings` lists pedestrian warning signs within 15 m of a crossing
probe for comparison only. A sign match cannot confirm the shape of a line, an accessible crossing or a live
traffic phase. Road support counts indicate image availability only.

Retain attribution to Intendencia de Montevideo, © [OpenStreetMap
contributors](https://www.openstreetmap.org/copyright) under ODbL and
[Mapillary](https://www.mapillary.com/) contributors. Preserve source
and feature IDs when reviewing the data.

## Bundled run, 23 December 2026

The portable review for growth-300 combines the [300-sector street
snapshot](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711840260)
used by the local #307 pilot, the municipal 2024 RGB survey and
[Mapillary detections collected on 23 December](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51352840920).
The stage 9 network comes from local world revision
`d455af0302d8692543a2e706f7a4f77cac2a7d8001416eb279e565202819c97b`.
Four sectors of that world were outside the street plan.

The seed had 14 image sectors. Its 286 pending sectors used 50 distinct
municipal sheets, with 794,989 supported road samples out of 795,705.
The counts measure coverage, not classification accuracy. Each of the
300 sectors now has a survey, including partially imaged coastal sectors.
The two reviewed Buceo zebras still conflict with the road model.

The review has 5,459 longitudinal fragments and 299 transverse line
observations. Compare 203 potentially overlapping observations before
using them. The 135 possible stop lines are probe classifications.
Of 5,775 traffic sign features plus 39 existing light observations,
19 stop signs and 22 yield signs have a unique same-class OSM match.
There are 50 ambiguous associations and 11 stop versus yield conflicts.
Do not interpret unmatched or historical observations as current signage.

The packed file SHA-256 is
`30e0033657f9e8248dc9210157ec963db308f7d617c22f1e6578f804c508cbb4`.
It contains derived observations and the sector provenance needed for
inspection. It does not replace campaign checkpoints for resuming work.
