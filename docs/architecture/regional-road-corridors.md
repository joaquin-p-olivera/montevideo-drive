# Road corridors · stage 10.3

The [campaign](regional-road-campaign.md) now publishes
`road-corridors-for-pe` alongside the stage 10.2 geometry. The new
artifact contains **supplements** for inspection. Keep the matching
`road-refinement-for-pe` and `road-review-for-pe` archives. Nothing in
the game loads these files or changes a traffic rule.

## Replay and acquisition

Run the following from the repository root, using the Python dependencies
in the Regional road campaign workflow.

```sh
python pipeline/regional_road_corridors.py \
  --pack pipeline/reference/road-review.json.gz \
  --samples pipeline/reference/road-paint-samples.json.gz \
  --scan pipeline/reference/road-corridor-scan.json.gz --out data/corridors
```

Actions runs this command twice in fresh directories and compares every
file. Both the baseline and the supplements use the same review and sample
revisions. For new campaigns, omit both optional files. The street survey
measures profiles while its image is in memory. The campaign carries them
through checkpoints and includes them in the review. A resumed campaign
can mix old checkpoints with new ones. Only sectors with profiles contribute
to new corridors. Compare `totals.scanned` and `totals.sectors` in the index.

For older packs, regenerate measurements from the exact acquisition inputs.
The following example uses the #311 seed, its street plan, pedestrian world,
urban context, Buceo image and municipal 2024 LAZ sheet catalog.

```sh
python pipeline/regional_road_corridor_scan.py \
  --pack pipeline/reference/road-review.json.gz --streets data/streets \
  --world data/world --cloud data/urban/context.laz --buceo \
  --catalog data/catalog.json --cache data/lidar --out data/corridor-scan.json.gz
```

The scan pins the input revision, checks image fingerprints and stores
axis traces and measured transverse segments. No raw photos or point
clouds are versioned. Preserve the attribution in the index, including
Intendencia de Montevideo, OpenStreetMap and Mapillary contributors.

## Geometry

Each sector uses absolute EPSG:5382 metres. The index includes hashes
for individual files. Read each addition once, from its owner. A corridor
can cross tile boundaries. `parts` lists the contributing sector IDs and
street-axis part indices in traversal order. The first supported part
owns the observation. The axis ID refers to the municipal street network.

* Keep only `status == "candidate"` for visual inspection. If `replaces`
  is present, substitute the extended zebra for the specified baseline
  probe. Never draw both. `review-cadence` and `review-overlap` have
  no exported paths. Conflicts reference an observation ID or a
  `sector/zebra/probeIndex` key.
* `pathsXY` is a list of separate polylines. Follow all vertices of
  each path in order. Never bridge the spaces between paths. Each
  boundary in a `paired` crossing may contain several measured strokes.
  Split the path array at `boundarySplit` to recover the two sides.
* `comparison` reports old, additional and combined candidate counts.
  A paired crossing counts as one pair. A longer zebra counts once.
  A longitudinal observation can contain many paint strokes. Counts
  describe fragments, not unique roads or the city's total paint length.
* `confidence` expresses rule strength. Strong longitudinal responses
  have at least five pulses or 25 m of support. Strong transverse
  responses pass at all three headings. Other accepted observations
  are moderate. These categories are uncalibrated.

## Detection rules

The scan samples approximately every 25 cm along the arc of each
street axis at 25 offsets between −6 and +6 m. Street shoulders and
the central trace must support a narrow contrast response within
25 cm of the target offset. Profile codes are white (`1`), yellow
(`2`), no response (`0`) and unavailable (`.`). The output follows
the trace centre, so subpixel offsets and stripe widths remain unknown.

Join endpoints with the same IM ID, millimetre-rounded coordinates
and a heading change up to 12 degrees. Reverse lateral offsets when
walking a part backwards. Stop at forks. Use windows of approximately
50–96 m, overlapping by 48 m on long corridors. Combine overlapping
sequences only when cadence agrees. Short isolated axes retain the
baseline. Reject sharp discontinuities in the sampled path.

A solid span requires at least 15 m and 82% response. White discontinuous
paint requires at least four similar pulses, each 1–5.5 m with 65%
support. Gaps must be observed and mostly dark. Reject missing coverage
inside a gap. Two dim samples may interrupt a pulse for scoring only.
The export always breaks paths at a dim sample. Hold three-pulse and
yellow sequences because parked vehicles and worn centre lines can
produce similar patterns.

At crossings, test the normal and rotations of ±3 degrees. Require a
unique pair 2.5–5 m apart sharing at least 4 m of projected extent and
support at two headings. A stop bar needs three headings and a unique
dense span. An extended zebra must preserve every original core and
stop at dark or unsupported pixels within the road. Filter duplicate
proposals across sectors against the baseline and stronger proposals.

Control diagnostics record shared IM axes within 5 m, directly linked
stop bars and previously reviewed signal sites matching both source IDs.
These clues do not establish facing, approach or priority. Do not
promote a stop/yield conflict by proximity or date alone.

## Inspection of the nine stop/yield conflict sites

The 11 detections refer to nine OSM controls. I compared the point
locations with 30 m municipal RGB crops centred on each control.
The overhead views cannot establish a sign face or the road user's
approach. Keep all nine sites in the street-level review queue.

| OSM node | Observed limitation |
| --- | --- |
| 917428177 | The detection is near the opposite curb at a multi-approach junction. |
| 2357535491 | Tree cover obscures the control location. |
| 2438235158 | The detection falls in a tree-covered area beside the junction. |
| 2452417159 | The two positions are offset along the approach. No clear sign face is visible. |
| 3657833184 | Observations from two dates are on different sides of the road near a work area. |
| 4265423604 | The positions are separated by the corner and tree cover. |
| 4557975227 | A vehicle overlaps the control area. |
| 5606066346 | Two same-day observations fall together near a different curb. |
| 12646638946 | Tree cover and shadow obscure the approach. |

## Growth-300 replay against #311

The same 300 sector IDs and image fingerprints produced 3,408 corridors
and 5,967 windows. Of the corridors, 1,400 cross a sector boundary.
The baseline replay matched all 301 files of the #311 archive. The
two new exports also matched byte for byte.

| Inspection unit | #311 | Additional | Combined |
| --- | ---: | ---: | ---: |
| Solid spans | 754 | 170 | 924 |
| Dashed spans | 3 | 286 | 289 |
| Paired crossings | 0 | 23 | 23 |
| Stop lines | 33 | 0 | 33 |
| Zebra sites | 13 | 0 | 13 |
| Stripe cores | 104 | 0 | 104 |

Seven existing zebras gained 74.5 m of measured stripe length
summed across stripes. No site was counted twice. Of 456 new
longitudinal spans, 71 cross sector boundaries. All exported vertices
were checked against the source profiles. The pipeline held 352
sequences for cadence or colour and 194 proposals for overlap.

Of the 40 unresolved associations in #311, two share both IDs with
a reviewed signal site, 17 have common nearby IM axes and 21 have
neither clue. Retain the original 40 as unresolved at individual
control level. None of the 11 conflicts gained a directly linked
stop bar. The separate Buceo footprint mismatches remain open.

### Visual check

The [sample labels](../../pipeline/reference/road-corridor-visual-review.json)
record the new candidate IDs. Exclude the nine development sectors
listed there, including proposals whose contributing parts touch those
sectors. Take the lowest hexadecimal IDs per class. The review compared
overhead RGB crops with the proposed marking type and location. The
marking type was visible for 16 of 16 dashed lines, 7 of 8 solid lines,
6 of 6 paired crossings and 6 of 6 extended zebras. One white line
at a cycle crossing was uncertain. There were no additional stop lines
to sample.

The observations use the detector's own municipal imagery and a small
stratified sample. They do not measure citywide precision, recall, exact
geometry or current street-level conditions. Retain the observation
IDs and the revision when comparing a later run.

See [street-level validation](regional-road-photos.md) for the independent
Mapillary campaign and its coverage limits.
