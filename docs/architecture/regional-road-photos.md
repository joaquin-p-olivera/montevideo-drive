# Street-level road validation · stages 10.4 and 10.5

Use this check to compare the [corridor supplements](regional-road-corridors.md)
and the underlying [paint review](regional-road-campaign.md) against
Mapillary photographs. The layer is for inspection. The game does not
read it. Keep the attribution in the report, including Mapillary
contributors under CC BY-SA 4.0.

## Run the check

A normal PR or a manual **Regional road campaign** run with default
inputs verifies both sets of bundled measurements offline. The verification
recomputes decisions from stored camera measurements. It cannot recreate
the pixel measurements without fresh access to the original imagery.

Set `photo_limit` to a positive integer up to 4,000 to acquire photographs
for the current run. Only the manual acquisition step receives
`MAPILLARY_ACCESS_TOKEN`. The budget limits image requests selected for
download. Inventory queries, metadata requests and transport retries are
separate. A new street batch with the photo budget disabled skips this
step to avoid attaching old evidence to new geometry.

Enable `photo_compare` with a budget of at least 1,317 and no seed to
repeat the [paired campaign](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51380164066).
The command reserves one slot for each distinct recorded photo before
making requests. Both detectors share the same decoded pixels, image IDs,
capture dates, camera locations rounded to millimetres and assignments.
They use the current camera intrinsics and rotation. An unavailable photo
is omitted from both sides. `historicalDecisionChanges` compares the
rerun of the original detector with the recorded stage 10.4 decisions.

Enable `photo_follow_up` with a positive budget and no new seed to
repeat the targeted follow-up from the 1,317-photo paired comparison.
This pass skips all photo IDs in that comparison. It replaces the
previous additional batch for this run. It does not chain multiple
follow-up batches.
It requires a different sequence and at least 4 m of separation from
a responding camera. Up to eight rounds share the budget between
targets. The resulting report includes the original observations,
their revision and separate acquisition counts for each pass. Replaying
the same pinned input does not automatically incorporate later runs.

For local replay, use the matching `road-refinement-for-pe` and
`road-corridors-for-pe` directories. No camera service is needed.

```sh
python pipeline/regional_road_photo_benchmark.py \
  --refined data/refined --corridors data/corridors \
  --report pipeline/reference/road-photo-validation.json.gz \
  --comparison pipeline/reference/road-photo-comparison.json.gz \
  --additional pipeline/reference/road-photo-additional.json.gz \
  --out data/paired

python pipeline/regional_road_photo_review.py \
  --refined data/refined --corridors data/corridors \
  --report data/paired/report.json --out data/verified-photos
```

Omit `--additional` and its filename to replay the first pass alone.
Replace that option with `--follow-up 700` to repeat the targeted
acquisition. To refresh the first pass, omit `--additional` and its
filename and replace `--comparison` and its filename with
`--limit 1317` and use a fresh output directory. For a historical replay
of stage 10.4 alone, pass `pipeline/reference/road-photo-validation.json.gz`
directly to the review command.

For a fresh inventory install the camera dependencies from the workflow.
This separate mode scores new photographs using the calibrated detector.
It does not have a paired baseline or the translated-path controls.
Use an environment variable for the access token. Supply the resulting
JSON to the same replay command.

```sh
python pipeline/regional_road_photos.py --refined data/refined \
  --corridors data/corridors --limit 1200 --out data/live/report.json
```

## Evidence and limitations

Resolve all candidate IDs after applying zebra replacements. Reject
mismatched sector hashes, incomplete sector lists and different review
or sample revisions. Do not offer rejected overlaps as new targets.

Search a bounded inventory page for each sector containing targets,
with a 25 m halo. Deduplicate image IDs. Prefer nearby, forward-facing
views and seek separate sequences. Full panoramas can view targets
in any direction. Photo selection uses the mean of the measured path
vertices, so a very long marking can extend outside the camera view.

The scorer requires a calibrated perspective or panoramic projection
and a computed rotation. It projects strokes and flanks on a local
road plane. The original detector tests two heights per camera type.
The calibrated detector rotates the projected grid into the local
east/north frame and tests six perspective heights (1.25 to 2.25 m)
or five panorama heights (1.75 to 2.75 m). The best height is a fit
per marking and view. A straight line alone may not distinguish
height error from a lateral shift. Treat this as a local projection
estimate, never as a measured physical camera height.

The new detector interpolates pixels bilinearly and samples every
6.25 cm across the marking. Each candidate centre can use one sample
on either side, without bridging a gap along the path. For white paint
the required contrast is 22% of the brighter flank, bounded to 15–30
intensity levels. Yellow continues to require red and green separation
from blue. Both versions use the same hit ratios and consensus rules.
It compares brightness and colour with both sides of each stroke,
ignoring underexposed flanks, saturated paint and insufficient image
resolution. Dashed markings need support on several strokes and dark
gaps. Paired boundaries need both sides. A zebra needs four visible
stripes. Competing peaks within a frame are withheld.

A camera can respond at a lateral offset from −1.5 to +1.5 m in
12.5 cm steps (25 cm in the original detector). At least two responses must come from separate sequences
with camera positions at least 4 m apart. All responding views must
agree within 50 cm. An offset beyond the tested range cannot be measured.
Residual error can reflect slope, camera height, localization, occlusion,
repaving or an adjacent marking. A low response does not establish that
the line is absent. This is a photometric check of visible portions,
not a guarantee of every endpoint, sign face, legal priority or present
road condition.

## Reading the artifact

`road-photo-checks/report.json` lists every active candidate by owner
and ID. Views carry the Mapillary image and sequence identifiers, camera
XY, capture time in Unix milliseconds and diagnostic results. Open a
source image with `https://www.mapillary.com/app/?pKey=<photo>`. The
artifact contains no JPEGs, credentials or signed thumbnail URLs.

| Decision | Interpretation |
| --- | --- |
| corroborated | Multiple sequences support the current geometry within 50 cm. |
| offset-review | Multiple sequences support a common displacement of at least 75 cm. |
| conflicting-views | Responses differ by more than 50 cm. |
| borderline | Responses straddle the acceptance and displacement bands. |
| single-source | No separated pair from distinct sequences supports the target. |
| inconclusive | Projected views were insufficient or ambiguous. |
| unobserved | No usable downloaded frame was assigned. |

`pe.json` keeps the supported paths separate from offset proposals.
Coordinates are absolute EPSG:5382 metres. Never connect separate paths
or render a replacement beside its original. An offset proposal translates
the existing vertices along the measured normal. Check the road footprint,
surrounding paint and camera dates before accepting any proposal. No
changes are made to the source geometry, signal matches or simulation.

For a paired replay, `comparison.json` records the legacy, calibrated and
translated-path observations by photo ID and target ID. The control
translates each marking by 5.5 m along its normal, with a deterministic
sign from its ID. The shift exceeds the search radius. Other actual
markings, different occlusions or less visible pavement can occur there.
This diagnostic cannot measure the false-positive rate. Only calibrated
observations of the original paths reach `pe.json` in paired mode.
`additional.json` links the extra measurements to the first pass.
The bundled replay checks both revisions and recomputes every decision.

## Stage 10.4 · 300-sector replay on 23 December 2026

The [first pass](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51374480425)
analyzed 1,200 distinct photographs. The 300 sectors had 1,282 active
targets across 264 sectors. Of these, 895 targets across 222 sectors
had an assigned camera. The inventory reached its page limit or reported
a next page in 187 sectors. Missing evidence is not a coverage survey.

The initial measurements produced 51 single-source responses and one
disagreement. The [follow-up](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51376588406)
selected 117 additional photographs for 36 of those 51 targets, within
a budget of 300. The stage 10.4 baseline combines both passes. The first
pass alone is available at commit `8ffb4a5`.

| Final decision | Retained from #311 | Corridor additions and replacements | Total |
| --- | ---: | ---: | ---: |
| Corroborated | 1 | 1 | 2 |
| Offset for review | 0 | 2 | 2 |
| Conflicting views | 7 | 2 | 9 |
| Borderline | 0 | 1 | 1 |
| Single source | 23 | 15 | 38 |
| Inconclusive | 478 | 365 | 843 |
| Unobserved | 287 | 100 | 387 |
| Total | 796 | 486 | 1,282 |

All four paths below are white solid lines. Offsets are signed metres
along the path normal. The proposed translation is the median of the
responses. It does not imply millimetre accuracy.

| Sector and target | Image dates | Responses | Handoff |
| --- | --- | --- | --- |
| x-22_y-11 · `4ce58ce8f68e2fefb7a72461` | Nov 2016, Jul 2025 | +0.25, +0.50 | Retain for inspection |
| x-26_y0 · `fc5fb25dc98c05cf8db0f127` | Apr and Aug 2026 | +0.25, +0.50 | Retain for inspection |
| x-21_y-11 · `80da1be5ea26130cd0e6d635` | May and Jul 2025 | +0.75, +0.75 | Review +0.75 |
| x-26_y0 · `876162644224a185014c3f0f` | Apr and Aug 2026 | +1.25, +1.50 | Review +1.375 |

The two x-26_y0 targets share a camera pair. Inspect them together.
One proposed offset reaches the search boundary. Both proposed paths
remain more than 1.2 m from other active paint paths, but still require
roadside checks. Photographs span 2016–2026. The targeted follow-up
and limited number of independent responses do not establish a general
precision rate. Never use these results to delete unobserved markings.

## Stage 10.5 · paired results on 23 December 2026

Use the latest paired replay for inspection. It supersedes the four
stage 10.4 suggestions above. Do not merge the two handoffs.

All 1,317 original images were available. Of 895 targets with a view,
546 had a pair from independent sequences at least 4 m apart before
contrast testing. The legacy rerun reproduced 1,281 of 1,282 historical
decisions. Target `a60eb9c24713ced5b59a6756` went from single source
to inconclusive. The exact cause is unknown.

| Raw decision | Original 1,317 · legacy | Original 1,317 · calibrated | All 1,601 · legacy | All 1,601 · calibrated | All 1,601 · translated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Corroborated | 2 | 2 | 3 | 6 | 3 |
| Offset for review | 2 | 3 | 2 | 6 | 1 |
| Conflicting views | 9 | 21 | 10 | 52 | 26 |
| Borderline | 1 | 1 | 0 | 6 | 4 |
| Single source | 37 | 161 | 48 | 118 | 136 |
| Inconclusive | 844 | 707 | 832 | 707 | 725 |
| Unobserved | 387 | 387 | 387 | 387 | 387 |

The [additional pass](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51381231865)
found 284 distinct additional photos for 105 of the 161 calibrated
single-source targets. Both models evaluated the same 1,913 photo and
target pairs. There were 561 targets with independent cameras. The
selection favours sites where the new detector already responded.
Neither the extra candidates nor the 18 synthetic low-contrast cases
with known heights and offsets prove an improvement in real-world
precision. The number of conflicting views increased. The translated
control also produced two corroborations on the original 1,317 photos.

### Inspection handoff

Read `metrics.reviewHolds` in `report.json` before comparing raw counts
with `pe.json`. The comparison withholds a candidate if the translated
control also qualifies, the two models support different actions, or
the span of all responding offsets across models exceeds 50 cm.
The review does not promote any path based on the legacy response alone.

- `83094c0f08bb6b559286edc5` also triggered an offset on the control.
- `876162644224a185014c3f0f` had opposing offsets across detectors.
- The other old proposal, `80da1be5ea26130cd0e6d635`, now has a single
  source. The old agreement at `4ce58ce8f68e2fefb7a72461` now has
  conflicting views.

The final inspection file includes four solid lines and one dashed
span within tolerance. It lists five independent proposals for visual
review below. The signs follow the stored path normals. No translation
has been applied.

| Sector | Target | Kind | Proposed shift (m) |
| --- | --- | --- | ---: |
| x-24_y-8 | `082a254f3bd40e57e370666a` | Solid | −1.00 |
| x-23_y-12 | `53a8e83f0615980b03a94f36` | Stop line | +1.125 |
| x-21_y-13 | `60ee72282c034f5af9d232e9` | Solid | −1.25 |
| x-24_y-13 | `95dd9e2d5cf2d48731864240` | Solid | +1.25 |
| x-14_y-5 | `b40282918e2a1e2a2f71fa3c` | Solid | −1.0625 |
