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

## Stage 10.2 · Geometry and control review

The campaign publishes a separate `road-refinement-for-pe` artifact
for the bundled run and for each new batch. Keep the matching
`road-review-for-pe` for source records. The new index pins that review
revision and, for the legacy bundle, the recovered sample revision.
Both layers are inspection only. No part of the game loads them.

### Reproduce the bundled result offline

```sh
python pipeline/regional_road_refinement.py \
  --pack pipeline/reference/road-review.json.gz \
  --samples pipeline/reference/road-paint-samples.json.gz \
  --out data/refined
```

Run this command with a fresh output directory. Actions compares two
independent exports byte for byte. The index lists sector hashes and counts.
Each sector keeps its original ID, image fingerprint and origin. Coordinates
are absolute EPSG:5382 metres. Subtract the tile origin once for local XY.
Paths may reach into adjacent sectors. Read each ID from its owner once.

### Reading the geometry

* In `paint` and `zebras`, only `status == "candidate"` includes
  `pathsXY`. Each entry is a **separate** two-point segment. Never connect
  the end of one to the start of another. No height, thickness or full
  stripe length is assumed. These are inspection centre lines.
* Resolve a paint ID against the original review. The source identifies
  the IM street axis and part, OSM control or pedestrian edge. A zebra's
  `probeIndex` identifies its original probe in that sector. A suppressed
  duplicate points at its representative. In a zebra record this reference
  is a sector ID and probe index. Load that sector even across a seam.
* Each bright/dark profile uses the detector's 25 cm samples in **stored
  endpoint order**. The observed span, profile length and supported
  distance must agree. Isolated lit pixels have no extent. A solid candidate
  needs at least 88% support and no consecutive dark samples. A dashed
  candidate needs at least three similar runs of 1–5 m separated by similar
  gaps of at least 75 cm. A single dark sample may be ignored when testing
  periodicity. Every dark sample still breaks the exported path.
* Transverse probes need agreement at two or more headings. Require
  75% support, no three consecutive dark samples and at least 2 m of
  measured geometry. A crossing boundary needs a unique reciprocal partner
  2–5 m away. Competing stop lines remain under review. A matched control
  cannot confirm a stop line.
* A zebra needs four or more regularly spaced bands with continuous
  1–2 m white cores inside the paved footprint. Keep the longest supported
  sequence. Within 3 m, competing probes are held unless all measured sets
  agree with the chosen set to within 50 cm Hausdorff distance.
* Resolve a flagged overlap group only if **every pair** agrees on colour
  and pattern, differs by at most 3 degrees and shares at least 80% of
  the shorter span inside a 20 cm corridor. Select one measured observation
  by candidate status, support and ID. Preserve all source IDs. Do not
  extend the winner with a losing observation's tails. Unresolved groups
  carry reasons and have no output paths. A representative with irregular
  support can itself be withheld.

### Reading control reviews

`controlReviews` addresses only ambiguous observations and stop/yield
conflicts. All features within the original 12 m search compete across
sector boundaries. A mutual nearest preference requires both directions
within 6 m and at least 2 m separation from any runner-up. Same-class
sign observations within 4 m of each other and 6 m of a single common
OSM node may be linked to one site. Never apply this grouping to lights.
Opposite control types veto preferences at the contested node.
Keep the ranked alternatives and dates. A Mapillary sighting after
an OSM edit does not establish the age of the sign or which approach
it controls. No new association replaces a baseline match or sets priority.

### Sample provenance and future campaigns

Fresh surveys record the profiles and stripe cores during the existing
scan. Run the command above without `--samples` for those campaign packs.
Earlier checkpoints remain reusable. An older line without a profile
cannot produce geometry. Empty or incomplete batches remain explicitly
scoped to their available observations.

The bundled #309 review stays byte-identical. Its companion file contains
only recovered masks and stripe cores bound to that exact revision.
To reproduce it, use the original revision-pinned inputs described above,
including the merged urban LAZ context and the original Buceo image.

```sh
python pipeline/regional_road_samples.py \
  --pack pipeline/reference/road-review.json.gz --streets data/streets \
  --world data/world --cloud data/urban/context.laz --buceo \
  --catalog data/catalog.json --cache data/lidar --out data/samples.json.gz
```

Recovery checks imagery, probe classifications, ordered endpoints, support
and observation IDs before writing. A changed snapshot requires a new
survey. Do not reuse a sample file across review revisions. No raw images
or point clouds are included.

### Growth-300 inspection results

The 300-sector replay recovered all 5,758 profiles. Each of the 203
flagged observations is accounted for. There are 41 two-observation
groups with one representative each and 121 observations held for review.
A representative must still pass the support tests.

| Candidate | Count |
| --- | ---: |
| Solid longitudinal spans | 754 |
| Dashed longitudinal spans | 3 |
| Stop lines | 33 |
| Paired crossing boundaries | 0 |
| Zebra probes with measured cores | 13 |
| Individual stripe cores | 104 |

The original detector favours long bright spans within windows of up
to 12 m. Its 5 m support requirement and the three-dash test severely
limit recall for dashed lines. Two nearby zebra probes remain on hold.
The original Buceo road footprint discrepancies are still unresolved.
These counts describe candidate fragments, not the number of real
markings or an accuracy estimate.

Of 50 ambiguous detections, eight have a mutual nearest preference and
two share one site. Forty remain unresolved. Eleven stop/yield conflicts
refer to nine OSM nodes. Nine sightings postdate the corresponding OSM
edit. The remaining two predate it. Keep all eleven for visual review.

See [stage 10.3](regional-road-corridors.md) for the separate corridor supplements and comparison.
