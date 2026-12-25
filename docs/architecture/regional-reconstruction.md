# Regional reconstruction review

Use **Regional road campaign** with pilot_revision set. Run the location
pilot first, leaving resume_run blank. Repeat with the same world_run,
pilot_revision, pilot_sector and photo_limit, setting resume_run to the
successful triangulation run ID. This path is separate from the road
campaign's existing checkpoint mode. Typical inputs for the second pass
are listed below.

| Field | Value |
| --- | --- |
| world_run | 51648700223 |
| pilot_revision | 6f180871b4dcbfae62fb71e6b581404e792f6b8beb17628a044201b33cefbcca |
| pilot_sector | x-21_y-7 |
| photo_limit | 16 |
| resume_run | 51658576007 |

Both inputs must still be retained. The pilot needs a location report with
rectified hashes. Verification checks the integration, report seal, owner,
camera IDs, model revision, support attribution and photo budget. Reacquire
each photo in memory and verify exact rectified RGB bytes before rendering.
A changed or missing reference aborts the review.

## Changes considered

- Take up to eight same-owner landmarks with RMS error at most four pixels.
  For two-camera support require at least seven degrees of parallax and at
  most two pixels RMS. Generate a local glTF model with the fitted center
  and ground elevation. Sign and signal faces orient toward the supporting
  cameras. Neutral signs and unlit lenses make no assumptions about a rule
  or active signal. Crosswalk strips and sloped ramp dimensions are bounded
  visual estimates. They cannot certify surface paint, curb height or slope.
- Rank procedural street walls by sampled visible masonry across at least
  two frames. Consider four walls per pass. Fit a bounded sRGB tint and
  suggest brick, concrete or plaster from image color. Search for stronger
  symmetric window edges within ten percent of the generated width. Keep
  bay centers fixed and reject conflicts. Preserve measured openings,
  building footprints and structural dimensions. The material heuristic
  can be wrong under shadows, occlusion and colored lighting.
- Verify a byte-identical rebuild of the original near facade GLB before
  separating the proposed walls. Toggle original and candidate variants in
  one right-handed Babylon scene. Run each trial against the last accepted
  state across all cameras. Rejected changes stay disabled.

## Reading regional-reconstruction

report.json links the source revisions, held IDs, individual comparisons and
decisions. Each trial needs at least 12 changed, usable pixels in a view.
Require two supporting views for street details or a different camera from
the facade fitting view. Require an average local RGB improvement of at
least one level in validation views, lower mean whole-view color error and
no mean edge F1 loss across the affected views. Reject changes costing more
than one RGB level locally or 0.002 edge F1 in any evaluated frame. These
tolerances limit rasterization noise. Inspect small effects separately.

Only engine captures appear in the paired PNGs. accepted and rejected hold
separate GLB proposals. A near.glb, when emitted, replaces the target near
facade layer and already includes accepted walls. Use the updated triangle
ranges from the report. Do not layer individual wall proposals on top.
Accepted street objects are additive in sector coordinates. With no accepted
changes keep the original package. All outputs are inspection-only.
This workflow does not modify the live scene, certified archive, traffic
priority, accessibility, collisions or routing.

## Backing shell

Use shell.glb in place of the target building layer for **both** inspection
states. The source GLB contains closed walls, including the faces covered by
the near facade layer. Those faces can hide recessed windows and produce
depth artifacts. Clip coplanar backing triangles within each facade rectangle,
retaining roof strips and uncovered portions on the original plane. The
15 mm tolerance allows for rounding. This replacement is for the near
inspection scene only and must stay paired with its facade layer. The
certified building geometry and simulation shapes are unchanged.

Project window samples in the same along-wall orientation as the mesh.
Preserve existing near overrides and special fittings. Store successful width
changes as near-only rectangles after checking fixture clearance.

## Street placement checks

A favorable image comparison alone cannot approve street geometry. Check
the original street triangles in the target sector. Require opposing sidewalks
for a crossing, a ramp center within 45 cm of both surfaces with its downhill
end on the street, and a supported sidewalk footprint for sign and signal
posts. A post at a curb may move up to 16 cm toward the sidewalk. Record
the adjustment and surface distances. Unsupported proposals are rendered
for diagnosis and marked surface-mismatch. Missing neighbor coverage can
also prevent approval near a sector boundary. These tests do not establish
legal right of way, sign content, or an accessible route.

## Regional campaign and near-detail delivery

In **Regional road campaign**, enter the integration run in `world_run`,
pin `pilot_revision` as above and supply two to twelve comma-separated
sector IDs in `pilot_sector`. For example, the eight-sector trial uses
`x-21_y-7,x-24_y-12,x-29_y-12,x-20_y-7,x-19_y-9,x-16_y-5,x-12_y4,x-5_y-7`.
Set `photo_limit` to 2–16 per sector. The example with 16 requests at
most 128 images. The single-sector survey and replay modes still work.

Leave `resume_run` blank to collect. Load the segmentation model once.
Keep rectified RGB arrays and masks in memory only for the current sector,
recheck their hashes and evaluate all changes using the same inputs.
A sector without any usable views is marked for further collection.
A bad integration, a broken render contract or an entirely empty campaign
fails the job. The campaign artifact contains derived diagnostics and engine
captures. Check the completion flag before using it.

Each track keeps its original support and ownership. Refine in a local
coordinate frame by minimizing reprojection residuals. Hold tracks that
would cross a sector boundary, exceed one metre of adjustment, violate
terrain or size checks, duplicate a neighbor or worsen the original fit.
Estimate horizontal sensitivity from the pixel Jacobian using the larger of
two pixels and the observed RMS as the noise scale. Hold tracks above
0.8 m on the most uncertain horizontal axis. This is conditional on fixed
camera poses. For three or more views, omit each camera in turn and require
at least two valid predictions with maximum error at most nine pixels.
Pairs still require the stricter parallax and image tests.

The reported initial and final RMS values use the same observations,
including held tracks, weighted by the number of supporting views.
The seeded regression fixture exercises 200 four-camera observations of a
known point with 1.5 px Gaussian noise per coordinate. Real camera bias,
incorrect matches and semantic classification errors require separate
ground truth.

### Outputs and rollback

- `regional-reconstruction-campaign` contains the sealed campaign index,
  per-sector surveys, before/after reviews and proposed near packages.
- `regional-near-map` contains a sealed map index and only the packages
  that passed delivery. It can be rebuilt offline by supplying the first
  run ID as `resume_run`, keeping the exact same integration and sector
  list and setting `photo_limit` to zero. No camera token or segmentation
  weights are needed for this step.

Delivery rebuilds the combined facade layer from approved changes to the
original wall metadata, checks triangle ranges and regenerates additive
street geometry. It loads the packaged models in a clean Babylon scene
and compares each camera with its final review capture. Hold the whole
sector if mean absolute RGB drift exceeds 0.15 on the 0–255 scale or
more than 0.5% of pixels differ by over two levels in any channel.
Only the target's near layers are replaced. Its far representation and
all neighboring owners, navigation and simulation layers are unchanged.

To inspect an extracted map on the original integration, use the revisions
reported by the trusted build. For example, with the pilot dependencies
installed and CHROMIUM_PATH pointing at Chrome, run the following from
the repository root.

```sh
python pipeline/regional_pilot.py --root data/integration --revision "$BASE" \
  --sector x-21_y-7 --overlay data/map --overlay-revision "$MAP" --out data/check
```

Omit both overlay arguments and choose a new output directory for rollback.
This selects the exact source layers. The base is never modified. An
overlay inspection cannot be used as a clean reconstruction baseline.
The map is for inspection and does not publish to Pages or replace the
certified world.

### Resuming an interrupted collection

For an incomplete campaign, set `resume_run` to its run ID and use the
same positive per-sector photo limit, ordered sector list and integration.
The runner verifies the completed prefix and copies it without requesting
any of its cameras. If the interrupted sector already has a sealed survey,
its exact camera IDs are downloaded again and the rectified image hashes
must match. This can add repeat requests without expanding the selected
set. A completed campaign uses the zero-budget replay path instead.

A missing or damaged source asset still fails the build. If a verified
near model cannot be reproduced byte for byte from the available facade
metadata, retain the original layer and record the deferred wall IDs and
both hashes in `heldFacades`. Independent street checks can proceed.
The delivery summary separates these walls from evaluated proposals.

## Camera registration and regional streaming

The regional pilot retains the primary cameras and the first complementary
pass. It can exchange at most one quarter of a sector's selection for
views that increase the number of procedural walls visible from two
positions. This estimate uses direction, range and wall orientation.
Occlusion and usable masonry are checked later from the actual images.
The `frontage` counts are planning estimates, not verified facade matches.

The registration step projects mapped curb samples onto segmented
road/sidewalk borders. Its robust fit adjusts lateral position by at most
0.55 m and yaw by at most 0.035 radians. It keeps the other pose parameters
fixed. Alternate three-metre depth bands are reserved for validation. Both
sets must improve by at least half a pixel on average. Render the candidate
again and require a higher edge F1 and no increase in RGB error. Replayed
rectification uses the original pose. Subsequent rays and renders use the
approved pose. The adjustment cannot certify global camera accuracy.

For stable same-owner tracks, test nearby street placements within a search
radius derived from horizontal sensitivity and clamped to 0.20–0.65 m.
Check ground, object size, owner, duplicates, road support and the original
camera rays again. Reject an RMS increase above 0.8 px and retain the
existing two- and multi-view limits. A geometrically compatible proposal
must still pass the independent rendering checks before delivery.
The reports retain original measurements and rejection reasons.

### Multiple batches and streaming

Use **Regional road campaign** with the same integration run and revision
for every batch. For 24 sectors, run four disjoint six-sector lists, each
with a per-sector photo limit of 16. The separate checkpoints allow a
single batch to resume. A completed batch now also builds a
`regional-near-stream` artifact.

To assemble several completed batches without acquiring images again,
set `resume_run` to the comma-separated run IDs (2–12), `photo_limit` to
zero and `pilot_sector` to their combined sector list. Use the same
`world_run` and `pilot_revision`. Duplicate sectors, missing coverage,
incompatible revisions and changed payloads fail the build. The workflow
uses only successful near maps. The streamed bundle contains no rejected
models. `verification.json` records the digest of `stream.json`, visit
costs, applied packages, eviction, revisit and rollback.

Extract the stream artifact under `near/` beside the matching regional
lab's `world.json`. Enable it with `?near=<sha256>`, using the trusted pin
printed in the build summary. The viewer checks the raw index bytes and
the catalog, origin and geometry hashes. An integration with repaired
terrain can differ from an earlier world export. Use the matching assets.
Remove the query parameter to load the original catalog alone.

The planner accounts for all base layers and building dependencies first.
Only the current owner can request its optional group. An oversized group
is deferred, leaving the base visible. All members must load and pass
checksum verification before the clipped shell replaces the original.
Leaving the sector evicts the group and restores any still-resident
building layer. The 32 MiB budget is for resident and reserved GLB bytes.
It excludes decoded geometry, textures, renderer allocations and other RAM.
The Chromium check visits sector centers at radius zero, leaves the map,
revisits one owner and reloads without the overlay. It is an inspection test,
not a frame-rate measurement.

To create a self-contained lab when the existing catalog has different
terrain, put each extracted near map in a separate directory under
`data/maps`. Run the following with the integration revision and the
combined sector list from the campaign. The optional viewer copies the
full set of base GLBs, so allow disk space for another copy of the world.
Serve the result over localhost or HTTPS for browser checksum verification.

```sh
python pipeline/regional_reconstruction_stream.py --root data/integration \
  --revision "$BASE" --maps data/maps --sectors "$SECTORS" --viewer --out data/lab
python -m http.server --bind 127.0.0.1 --directory data/lab 8080
```

Use the printed digest as the `near` query parameter on the lab URL.

### Reproducing archived mesh transforms

Some BLAS kernels fuse the horizontal products used to orient oblique trim
and others round the intermediate products separately. Near cancellation
can alter the bytes of a normal or tangent. Reconstruction explicitly uses
the fused order for new meshes. When reproducing an existing GLB it also
tries the separate order if needed. Both require the full expected digest
and the original triangle ranges for delivery. Ordinary PBR exports keep
their existing transform. As with other exporter changes, the incremental
mesh recipe changes once. Existing certified files are untouched.

The optional `regional-wall-replay-inputs` artifact contains the original
derived wall metadata of packaged sectors for offline diagnosis. It contains
no source photos. Compare the input with its integration manifest before
replaying the accepted edits.

### Fitting a large sector within the streaming budget

The stream assembler estimates the center visit using all four base layers
and every required building dependency. If the full group and base would
exceed 32 MiB, it emits an `approved-walls` group instead of `full`.
It reproduces the original approved layer, extracts only the approved
walls, verifies their vertex attributes and embedded textures by material
and clips the backing shell only beneath those walls. All other buildings
keep their base surfaces. The full near map remains available for inspection.
The planner still enforces the live limit, including during prefetch.

### Retaining camera support across campaigns

The pilot first triangulates the original poses. Each calibration that
passes the image tests must also preserve every stable owner track and
every surface-supported stable track by observation ID. A failed trial
keeps its original score, pose, render and projected links. Its calibration
record lists the affected IDs in `heldForTracks`. This protects the selected
views within a run. Different camera inventories can still change tracks
between runs.

An empty local selection triggers a second metadata query in a 32 m
border. The pilot only borrows non-panoramic cameras over verified terrain
whose central ray intersects at least 6 m of the target interior within
4–40 m. If fewer than two views qualify, a final 45 m search also tests
oblique rays within 26 degrees of the perspective camera axis and a
single perspective crop per panorama. The latter records its native
rotation separately for deterministic replay. A crop never counts as an
independent second camera. The target retains its own terrain for landmark fitting, building
ownership and street tests. Only the camera height uses adjacent terrain.
The per-sector image limit still applies. A sightline does not prove that a
wall is visible through trees, vehicles or other buildings.

For a new survey against a completed campaign, dispatch **Regional road
campaign** with the same `world_run` and `pilot_revision`, a comma-separated
subset of its sectors, a positive `photo_limit`, the original run ID in
`resume_run`, and `photo_follow_up=true`. A revisit checks the sealed
campaign, survey and review, prioritizes available cameras supporting stable
tracks and approved facade edits, and uses up to a quarter of the budget for
fresh angles on rejected street proposals. It recomputes all decisions.
Missing views are counted. A smaller budget than the protected set fails.
With follow-up disabled, interrupted checkpoints and zero-photo replays
retain their original meaning.

Wide crossing candidates can now search for opposing sidewalks up to 9 m
from the center. The entire 2.4 m wide strip must lie on continuous road and
clear all sidewalk triangles, including islands. Signals and signs still
need a supported post. A lamp over the road does not locate its pole.

### Optional playable corridor export

Open `corredor.html?regional=1` in the Pages build. This experiment applies
to the S17 facade, street and full stages. Ordinary visits do not fetch
the overlay. Append `&stage=S17-fachadas` for the facade stage alone.
The count in the heading describes the package, not the number visible
from the car.

For a campaign or combined replay wholly inside the corridor, the workflow
exports `regional-playable-facades` when wall edits pass review and Babylon
replay. The two files belong together. Update
`web/public/corredor/reviewed.json.gz` and
`web/src/corridor/reviewed-pin.json` through a reviewed PR. No workflow
publishes changes directly. To reproduce locally from extracted
`regional-near-map` and `regional-wall-replay-inputs` artifacts, pass one
`--source` per disjoint map and the corresponding trusted map revision.

```sh
python pipeline/regional_playable.py --web web \
  --integration data/integration/integration.json --revision "$BASE" \
  --source data/map-a "$MAP_A" data/walls-a \
  --source data/map-b "$MAP_B" data/walls-b
node --test web/tools/test-regional-playable.mjs
npm run build --prefix web
python web/tools/corridor-drive.py --regional
```

The exporter checks the integration, map, package, source metadata and
exact building GLB, then reproduces the accepted near GLB and its ranges.
It keeps only approved quad positions, linear vertex colors and material
classes. The playable renderer uses constant per-material roughness and
metalness without the inspection texture maps. Wall geometry can include
procedural details. Approval of a tint does not certify those details.
The exporter clips the original backing mesh only under selected walls.
Street proposals, source imagery and camera metadata are excluded.

The browser checks the decompressed length and SHA-256, catalog revision,
tile origin, building hash and owner before enabling replacements. The
original meshes still feed collisions. Only visible building indices are
substituted, including cross-tile dependencies. A missing or stale package
falls back to the original view. The optional payload is capped at 2 MiB
and reserved from the 32 MiB streaming budget for the session. This limit
covers payload bytes, not renderer memory, frame time or total process RAM.

### Street visibility and regional delivery (11.9)

Use `corredor.html?regional=streets` to stream additional measured fronts
in the S17 facade, street and full stages. The Pages sample uses its existing
16-sector world and keeps the nine reviewed walls. A reviewed building
retains its entire clipped shell if it is also in a measured package.
`?regional=1` still loads only the reviewed sample. Omit the query for the
unmodified corridor.

To process the **entire sealed integration**, dispatch Regional road campaign
with the integration run and revision, `pilot_sector=all`, `photo_limit=0`
and no resume run. No camera credentials or new image downloads are needed.
For example, the 350-sector input is reproducible while the source artifact
remains available.

```sh
gh workflow run regional-road-campaign.yml \
  -f world_run=51648700223 \
  -f pilot_revision=6f180871b4dcbfae62fb71e6b581404e792f6b8beb17628a044201b33cefbcca \
  -f pilot_sector=all -f photo_limit=0
```

The workflow produces these artifacts.

| Artifact | Contents |
| --- | --- |
| `regional-street-plan` | Per-sector evidence, counts, hold reasons and ranked batches for subsequent surveys |
| `regional-street-facades` | Full world catalog, index, pin and compressed per-owner packets |
| `regional-corridor-sample` | Same packet format restricted to owners in the public catalog |
| `regional-street-verification` | Stream checks and the browser report when the route is covered |
| `regional-playable-world` | Standalone build with all base GLBs, produced when the route test passes |

Serve the extracted game root over localhost or HTTPS and open
`corredor.html?regional=streets`. The regional build uses its own catalog and
measured layer. The separate nine-wall review is specific to Pages. Both
builds use the existing guided itinerary. The larger catalog extends free
driving within loaded territory. It does not create a citywide guided route.
The workflow never pushes to Pages. To refresh the public sample, replace
the files in `web/public/corredor/streets/` with the sample's index and
compressed packets and put its pin in `web/src/corridor/street-pin.json`.
Review the generated files as one change.

For a local run with an extracted integration, use the following command.

```sh
PYTHONPATH=pipeline python pipeline/regional_playable_streets.py \
  --root data/integration --revision "$BASE" --corridor web/public/corredor \
  --out data/streets --with-base
```

The road test samples a one-metre lattice on emitted road triangles,
excludes sidewalks and requires a clear five-by-five neighbourhood before
sampling every four metres. For each wall the planner tests up to sixteen
nearby positions within 35 m. At least two positions separated by 4 m
must face the wall and have unobstructed sightlines to two of three points.
The building footprint index covers all owners across sector boundaries.
This is a plan-view estimate of exposure. It cannot confirm legal access,
driving direction, tree cover, parked vehicles or elevation occlusion.

Within the visibility filter, prefer higher-confidence Mapillary measurements
before limited ones. Rank by projected width, facing, distance and
independent sample coverage. Clip backing geometry only after verifying
the original owner. Enforce 384 KiB of uncompressed detail per sector and
at most twelve detailed buildings. The index retains separate confidence
counts. These measurements predate the independent review of variants.
Windows and fittings can remain procedural. Unmeasured candidates stay
in the survey plan. Each batch contains at most eight owners and can be
passed as a comma-separated `pilot_sector` with a positive photo budget.

The scheduler admits core layers and cross-boundary dependencies first,
then charges individual packets to the same 32 MiB budget. A packet starts
only after its building layer is resident. A corrupt packet, eviction or
budget shortfall keeps or restores the original draw indices. Geometry
for collisions remains under the original owner. Test the public sample
with `node --test web/tools/test-regional-streets.mjs` and, after building,
`python web/tools/corridor-drive.py --street-facades`.

### Recovering measured walls within the packet budget (11.10)

The same campaign now selects one representation per wall at export time.
The choice stays fixed as the camera moves. First it replays the 11.9
selection with the original byte costs and twelve detailed owners per
sector at most. Then it indexes repeated float32 coordinates and RGBA
words losslessly, retaining raw arrays wherever those are smaller. The
second pass spends the remaining space on the integration's existing
`far` geometry in confidence and visibility order. These walls retain
the measured appearance and flat opening panels. Recesses, trim and
other near-only fittings remain exclusive to the first pass. Confidence
and photographic evidence are unchanged.

Version 2 street indices expose the near wall count per tile. Missing
`lod` on a part denotes near geometry. A dictionary is a pair of base64
strings containing 32-bit words and unsigned indices. Up to 256 words
use one byte per index, larger palettes use two. Multi-byte values are
little endian. The 384 KiB limit applies to the JSON before gzip, including
dictionaries and shell edits. Decoded vertex buffers, textures and browser
memory are separate from the stream's 32 MiB reservation limit.

Each building records its source triangle count, sorted triangle indices
to hide and only the new fragments of its clipped shell. Exact triangle
matches reuse the verified building GLB. Rejected candidates change
neither the draw indices nor the packet. The runtime batches all admitted
surfaces by finish within a fully active sector, with at most one extra
mesh for shell fragments. It keeps original indices for collision queries
and restores the full draw on eviction. The loader also accepts version 1
packets with complete replacement shells.

To compare the extracted `regional-street-facades` artifacts from both
runs, point this command at the two directories containing `world.json`
and `streets/`.

```sh
node web/tools/compare-street-lods.mjs data/baseline data/candidate
```

The command verifies both pinned indices and every packet using the game
decoder. It requires matching integrations and catalogs, checks every
original wall's owner and ordered material, position and color data, and
rejects duplicate walls across sectors. New walls must use the far tier.

#### Same-input comparison

Both [the baseline](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51746128199)
and [the new export](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51803761769)
use the 350-sector integration above. Neither run requested new photos.
The 44 survey batches remain identical.

| Street layer | 11.9 | 11.10 |
| --- | ---: | ---: |
| Sectors with measured packets | 298 | 298 |
| Buildings | 1,703 | 5,983 |
| Near walls | 2,151 | 2,151 |
| Far walls | 0 | 8,065 |
| Deferred by budget | 8,065 | 0 |
| Unmatched backing shells | 16 | 16 |
| Surface triangles, excluding backing | 1,907,302 | 2,300,714 |
| Largest packet, bytes before gzip | 393,169 | 335,689 |
| Total packet bytes before gzip | 97,963,115 | 47,121,950 |
| Total packet bytes after gzip | 17,213,249 | 17,674,554 |

Of 47,826 street-visible walls, 10,232 have measurements. The export
delivers 10,216 of those. Another 37,594 visible walls still need survey
evidence. The 16-sector sample includes 13 packets with 291 measured
walls on 184 buildings. At runtime the separate nine-wall review takes
precedence over four packet walls on three of those buildings.

### Street survey, shell recovery and distance detail (11.11)

The street export finishes both 11.10 passes before processing unmatched
walls. On the same building it projects nearby shell triangles into the
facade rectangle. The repair requires at least 99% coverage, at most
0.001 m² of overlap, depth deviations within 25 mm, a slope at most 1%
and a maximum fit residual of 4 mm. The clipping window shifts only in
depth. The exporter moves the far surface onto the fitted plane and
records the correction in `shellFit` in the sector visibility file. These
measurements describe agreement with the original building mesh. Real
world surveying accuracy requires separate reference data.

At runtime, the optional street layer derives raised trim and window
mullions from existing far panels. A wall gains these procedural details
within 30 m of its opening bounds in plan view and loses them beyond 38 m.
The two thresholds prevent oscillation. The camera follows the vehicle,
so distance uses the streamed driving position in the sector's local
frame. Trim shares the metal batch. Only its draw indices change on a
transition. The geometry stays resident until sector eviction and costs
additional vertex memory. It needs no extra network requests. Detailed
and separately reviewed walls keep their original geometry.

#### Collecting and applying photographic measurements

First export a visibility plan with `pilot_sector=all` as above. Supply
its run ID to `seed_run` in survey mode. For example, this command uses
the 11.10 integration and its matching plan while both are available.

```sh
gh workflow run regional-road-campaign.yml \
  -f world_run=51648700223 \
  -f pilot_revision=6f180871b4dcbfae62fb71e6b581404e792f6b8beb17628a044201b33cefbcca \
  -f pilot_sector=survey -f seed_run=51803761769 -f photo_limit=4
```

The job reads the Mapillary access token from Actions secrets. It visits
all planned batches with 2–16 images per target sector, processing up to
three disjoint camera neighborhoods concurrently. The example covers 44
batches and 349 target sectors, for a maximum of 1,396 selected frames.
One sector has no targets. Each image can cover several walls. A frame
budget is independent of the number of metadata queries or HTTP retries.

The survey collects only derived measurements, image IDs and diagnostics
in `regional-street-survey`. A measurement needs consistent color samples
from at least two camera positions separated by at least 2 m. The exporter
also requires a matching owner, endpoint-based wall ID and confirmed
street frontage. It preserves existing exclusions. The new far surfaces
receive measured masonry color and estimated material. Opening proposals
remain in the evidence for later geometry review. No photos are published.

- For an interrupted survey, repeat the command with the same inputs
  and add `-f resume_run=CHECKPOINT_RUN`. Completed sector files are
  verified and reused. Failures block promotion until a successful retry.
- To replay a completed survey without camera access, use
  `-f pilot_sector=all -f photo_limit=0 -f seed_run=SURVEY_RUN` with the
  same integration. The output includes the new plan, packets, public
  sample, stream verification and standalone game when the route is covered.
- For another collection pass, use the latest enriched plan as the new
  survey seed. Its history carries forward confirmed appearances and
  excludes previously selected image IDs. The plan ranks remaining
  procedural targets again.

The local equivalents are `pipeline/regional_playable_survey.py` with
`--root`, `--revision`, `--plan`, `--limit`, `--out` and optional `--resume`,
then `pipeline/regional_playable_streets.py` with `--survey` pointing to
the completed survey directory. Keep the token in the environment.

#### Replaying the first 44 batches

The [first collection](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51818395897)
used the integration and plan above. `pipeline/reference/street-survey.json.gz`
contains its sealed survey and sector records. It includes derived data
and image IDs from Mapillary contributors under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Reuse it
with `pilot_sector=all`, `photo_limit=0`, `seed_run=bundled` and the same
integration, or pass the file to `--survey` locally. The integration itself
is still required. Rebuild the archive from the extracted survey artifact
with the following command.

```sh
PYTHONPATH=pipeline python - <<'PY'
from pathlib import Path
from regional_playable_survey import archive
archive(Path('data/survey'), Path('pipeline/reference/street-survey.json.gz'))
PY
```

All 349 target sectors completed. 331 had selectable pairs and 18 did
not. The search hit inventory limits in 276 sectors. Lack of a selected
pair does not establish absence of coverage. The run analyzed 1,295
distinct images and obtained 145 consistent measurements in 69 sectors.
Four were higher confidence and 141 were limited. The opening detector
found one cross-view window candidate. Keep it in review.

| Same 350-sector integration | #344 | [Repair only](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51822253642) | [Repair and survey](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51822462361) |
| --- | ---: | ---: | ---: |
| Sectors with measured packets | 298 | 298 | 309 |
| Buildings in packets | 5,983 | 5,988 | 6,063 |
| Detailed walls | 2,151 | 2,151 | 2,151 |
| Far walls | 8,065 | 8,081 | 8,226 |
| Unmatched shells | 16 | 0 | 0 |
| Outstanding survey targets | 37,594 | 37,594 | 37,449 |
| Largest packet before gzip, bytes | 335,689 | 335,689 | 335,689 |

The comparison retained all 10,216 original packet walls exactly. The
16 repairs achieved at least 99.97% backing coverage with at most 3.63 mm
residual. All 145 new measurements fit. The 16-sector public sample now
contains 294 packet walls. Four still defer to the separate reviewed
buildings. This sample covers only part of the surveyed area.

### Stage 11.12 — Adaptive street photography

Use the same regional road workflow with `pilot_sector=survey` and a
`seed_run` that contains a street plan with `surveyHistory`. A plan without
history still starts the original paired survey. For the first follow-up
to #346 use `world_run=51648700223`, `seed_run=51822462361`,
`photo_limit=4` and the same integration revision
`6f180871b4dcbfae62fb71e6b581404e792f6b8beb17628a044201b33cefbcca`.
To retry a failed job, keep those inputs and set `resume_run` to its run
ID. For a **new** pass, clear `resume_run` and use the last successful
plan as the seed. Each checkpoint pins the plan, policy, history revision,
integration and transfer limit.

- The search keeps parent results, deduplicates image IDs and subdivides
  saturated windows breadth first. Each sector gets up to 24 metadata
  pages and four split levels. Further passes start at unresolved leaves.
  A partial search cannot establish a local coverage gap.
- The camera ledger excludes earlier selections and reservations across
  sectors. Pairs cover outstanding walls from positions at least 2 m
  apart. The selector favors more walls per additional photo, tests
  angular support and recency for ties and protects feasible checks.
  Triples and pairs share the same hard sector budget.
- A limited street observation from survey history needs three new
  calibrated views, mutually separated by at least 2 m, within 90 days
  and on or after its latest source date. Material, chroma, RGB, tint and
  clipping checks must agree. Store the receipt separately, revalidate it
  on replay and mark the visibility row `corroborated`. The original tint,
  confidence and geometry remain intact. The older integration colors
  outside street survey history lack these receipts and are out of scope.
- Each sector records a reason per wall. The completed survey exports
  `complementary.json` with WGS84 boxes and candidate wall IDs grouped by
  reason. Replaying the survey also produces `complementary.geojson` in
  the plan with a polygon and counts per candidate sector. These indicate
  where another source may help given the remaining eligible cameras.
  Truncated searches, deferred pairs, transfer failures and conflicting
  measurements stay in separate queues. No additional provider is queried.

The archived records contain derived measurements and image IDs from
Mapillary contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Raw photographs and access tokens stay out of the artifacts.

#### Results from the first adaptive pass

The [44-batch follow-up](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51826599563)
completed all 349 target sectors. The same 350-sector integration was
used for both measurements. Replay the second pass without camera access
using `pilot_sector=all`, `photo_limit=0` and `seed_run=adaptive`, or point
`--survey` at `pipeline/reference/street-adaptive.json.gz` locally.
The original `seed_run=bundled` remains available.

| Metric | #346 | Adaptive pass |
| --- | ---: | ---: |
| Photos analyzed this pass | 1,295 | 1,257 |
| Sectors with unfinished searches | 276 | 87 |
| New measured walls | 145 | 171 |
| Measured walls delivered | 10,377 | 10,548 |
| Buildings with packets | 6,063 | 6,128 |
| Sectors with packets | 309 | 313 |
| Outstanding unmeasured fronts | 37,449 | 37,278 |
| Largest packet before gzip, bytes | 335,689 | 335,689 |

All 10,377 existing wall records matched through the game decoder. Of the
171 additions, 9 had higher confidence and 162 were limited. The public
sample gained two walls. The two passes used different photographs and
targets, so the yield difference alone cannot establish higher accuracy.

None of the 141 prior limited observations passed independent verification.
85 lacked a qualifying visible, dated and separated triple, 12 were
deferred by the allocation and 9 lacked enough usable samples. Of the
remaining 35, 33 failed chroma agreement, one failed material agreement
and one exceeded the RGB tolerance.

[Open the candidate map](street-coverage.geojson). Select a sector to see
counts by reason. Teal marks 1–49 candidates, orange 50–99 and dark red
100 or more. The 262 mapped sectors contain 20,571 candidate walls,
including 60 pending checks. The 87 sectors still under search are omitted.
The map is the `complementary.geojson` output of the adaptive replay.

### Stage 11.13 — Recover deferred views under a shared budget

In **Regional road campaign**, use `pilot_sector=recovery` and a
`seed_run` with **both** the completed adaptive street survey and its
resulting plan. The prior survey revision must match the plan's history.
For a failed attempt, keep the seed and set `resume_run` to the failed
run. Checkpoints bind the exact wall queue, allocation and original
selection ledger. For a new pass use the last successful recovery as the
seed and leave resume empty. The original fixed-cap `survey` mode is
still available.

```sh
gh workflow run regional-road-campaign.yml \
  -f world_run=51648700223 \
  -f pilot_revision=6f180871b4dcbfae62fb71e6b581404e792f6b8beb17628a044201b33cefbcca \
  -f pilot_sector=recovery -f seed_run=51826599563 -f photo_limit=4
```

Here `photo_limit` is the campaign mean. Reserve two photos per sector,
or three for sectors with pending independent checks if the mean permits.
Distribute remaining slots by decreasing marginal demand. The score is
`(1 + deferred pairs by wall + 2 × pending checks) / (slots − 1)²`.
Break ties by sector ID. The ceiling per sector is twice the mean or 16,
whichever is smaller. Empty opportunities can leave slots unused.

The survey recovers **wall IDs**, then finds fresh visible pairs. A
previously deferred wall carries twice the gain of another pending wall.
Previously selected camera IDs remain excluded. When revisiting unresolved
leaves, search the parent area again for up to 15 additional metadata pages
if it contains deferred targets. Deduplicate against the leaf search. A
partial search preserves previously deferred walls that were outside the
new inventory.

#### Matched color evidence

For prior limited observations, compare the original estimator with the
existing adaptive photographic estimator. The latter uses bounded
Gray Edge correction, exposure relative to neighboring buildings, shadow
and edge rejection, and building occlusion. The integration lacks measured
street prop heights, so this pass omits volumetric prop masks. New walls
still use the original estimator.

The baseline chooses the triple by date and sample support. The comparison
must use those same image IDs, capture dates and relative camera positions.
A correction can confirm a failed chroma range or color spread check only
if the corrected triple passes the full original verdict. A missing view
cannot be replaced with a different camera. Store both derived receipts
and replay their decisions. Keep existing successful checks, tint,
confidence and geometry. Never store a frame or camera credential.

#### Complementary sources

An independent job scans the **input** survey's complementary queue.
It queries Wikimedia Commons and Panoramax metadata for each sector with
a 45 m margin and one page of up to 50 results per provider. The
`regional-street-sources` artifact contains a resumable catalog,
deduplicated summary by provider, review CSV and sector screen.
Retry missing or unavailable providers with the same catalog. A capped
page is a lower bound. Unavailable results are inconclusive.

Use `screen.geojson` to locate review candidates and `screen.json` to
find the provider IDs. A known license label and direction tag on one
record make it a candidate for rights and camera review. A direction
tag does not establish a usable pose, wall visibility or calibration.
The automated stage imports no imagery or third-party appearance estimates.
See the [source review rules](regional-photo-sources.md) before reuse.
Rebuild the screen locally from the extracted input survey and catalog.

```sh
python pipeline/regional_playable_sources.py --seed data/seed --out data/sources --verify-commons
```

The optional `--verify-commons` step requests fresh metadata in groups of
up to 50 distinct page IDs. It rechecks JPEG format and license label,
requires a true-north bearing, positive 35 mm equivalent focal length and
GPS coordinates near the sector, and projects the center ray over 45 m.
A ray intersecting the sector earns a calibration review, even if it starts
inside the square. This is a coarse sector filter. It cannot establish a
specific wall match, image date suitability or unobstructed visibility.

[Explore the input sector screen](street-source-screen.geojson) and
[inspect shortlisted page IDs](street-source-screen.json). The 262 input
sectors returned 2,515 distinct Commons JPEG references across 186 sectors.
Thirty Commons pages reached the result cap. Of 216 references with both
metadata hints, 124 passed the extra screen in at least one of 44 sectors.
Two Panoramax probes required a further retry after the automated run.
All 262 eventually responded with zero matching points. This snapshot
stores derived flags, identifiers and license hints only.

| Map color | Sector status | Count |
| --- | --- | ---: |
| Green | Check calibration and rights | 44 |
| Orange | Check direction, pose or rights | 20 |
| Blue | Labeled references without a heading tag | 110 |
| Amber | Only unrecognized license labels | 12 |
| Gray | No catalog matches | 76 |

#### First recovery results

[The first recovery](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51839349591)
completed 44 batches and 349 targeted sectors without failures. Replay
this campaign with the same integration, `pilot_sector=all`,
`photo_limit=0` and `seed_run=recovered`. Locally, pass
`pipeline/reference/street-recovery.json.gz` to `--survey`. This sealed
archive stores image IDs and derived evidence from Mapillary contributors
under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Use the archive procedure above to recreate it from the extracted survey.

| Metric | #349 | First recovery |
| --- | ---: | ---: |
| Images analyzed this pass | 1,257 | 1,233 |
| New measurements this pass | 171 | 177 |
| Unresolved inventory frontiers | 87 | 22 |
| Delivered walls | 10,548 | 10,725 |
| Buildings in packets | 6,128 | 6,219 |
| Sectors with packets | 313 | 316 |
| Unmeasured visible walls | 37,278 | 37,101 |
| Peak uncompressed packet size, bytes | 335,689 | 335,689 |

The allocation ranged from 2 to 7 images per sector and used 1,233 of
1,396 available slots. Of 11,786 previously deferred walls, 159 were
measured, 9,898 were deferred again, 627 lacked a new pair and 1,102
lacked enough consistent samples. The other 18 additions came from
outside that queue. Ten additions had higher confidence and 167 were
limited. All 10,548 older wall records matched in the game decoder.
The public sample gained two records and now includes 298 walls.

Of 303 limited observations, 40 had a qualifying baseline triple.
Seven of these lacked enough normalized samples. Normalization produced
zero extra confirmations. The sole baseline confirmation in `x-12_y3`
failed the normalized tint check. It remains a baseline receipt with
limited confidence. Treat this disagreement as a review case. The
per-pass counts compare different targets and photos, so they do not
establish an accuracy gain.

### Stage 11.14 — Close-range street architecture

Use the [street corridor](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?regional=streets)
after the Pages deployment. The public sample covers 16 sectors, including
13 packets with 298 measured wall segments and 197 new reconstruction plans.
Separately reviewed buildings retain precedence over the street layer.
For the complete integration, repeat the 11.13 recovery replay above and
open the same route in the `regional-playable-world` artifact.

| Legacy close trim | Reconstructed close view |
| --- | --- |
| ![Raised frames on flat panes](regional-street-before.png) | ![Recesses, ironwork, a shutter and a panelled door](regional-street-after.png) |

Both Babylon captures isolate wall `ba5abe90a35371bd5178e66a` in
`x-23_y-9` at the same camera pose. These are visual checks of generated
geometry. Municipal data comes from Intendencia de Montevideo, base map
data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
and measured appearance from [Mapillary contributors](https://creativecommons.org/licenses/by-sa/4.0/).

#### Scope and evidence

The replay covers 350 sectors. All 10,725 wall segments with measured
appearance keep their owner, base mesh, materials and colors. The 2,151
existing detailed meshes stay intact. All 8,574 simplified segments receive
plans for close viewing. The 37,101 visible segments without measured
appearance remain outside this layer.

Of 65,256 openings, 53 retain photo-derived candidate positions and
65,203 use procedural layouts. A candidate never becomes a storefront or
balcony. Architectural details remain estimates even on measured walls.
A parcel permit supports at most one inferred display per building, only
on a compatible ground-floor bay with clearance and matching access wall
when available. It does not establish a business name or occupancy.

| Fitting | Openings |
| --- | ---: |
| Plain window | 23,167 |
| Door | 3,552 |
| Grille | 11,122 |
| Shutter | 11,778 |
| Iron balcony | 5,239 |
| Balcony with parapet | 10,385 |
| Display with awning | 13 |

#### Delivery and validation

The packer freezes the measured set and shell repairs before using spare
space under the 384 KiB uncompressed packet limit. Each optional owner
plan references a far part by slot. It stores a fitted wall plane,
linear accent color, cornice count and 14 bytes per opening before
base64 encoding. The little-endian fields are horizontal offset (u16),
height above base (u32), width and height (u16 each), then four bytes
for fitting (high bit marks a candidate), inset, shutter percentage
and shade. Distances use millimetres. See `report.json` for aggregate
counts, including any budget deferrals, and `visibility/<sector>.json`
for per-wall features and permit basis.

The reader checks the plan against every original panel to within 2 mm,
allowing the lowered threshold of a balcony or display. This tolerance
checks serialization against the model, not accuracy against a photograph.
The campaign checks decoded counts against the report. Legacy and deferred
walls keep their previous trim. Plans cut openings in the masonry, recess
panels by 13 cm and project balconies by 82 cm. The stream swaps draw
indices across finishes at 30 m and reverts beyond 38 m. Both geometries
remain resident until eviction. The original collision mesh stays active.

Across the 316 packets the largest transfer allocation rose from 335,689
to 376,510 bytes. The largest individual street batch grew from 6,042,312
to 9,648,684 logical geometry bytes, including inactive buffers. Batches
still use at most six finishes and one backing. These figures exclude
other layers, driver allocations and temporary construction buffers.
Compare the two extracted `regional-street-facades` directories with
`node web/tools/compare-street-lods.mjs BASELINE CANDIDATE` to verify
that all original geometry remains identical.

### Stage 11.15 — Street fronts without measured appearance

The street export now includes a separate set of estimated walls. Use the
same recovered survey and integration as in stage 11.13. No new photo
request or manual placement step is required. Open
[the street corridor](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?regional=streets)
after deployment. The 16-sector sample contains 298 measured and 2,169
estimated wall segments. Reviewed buildings still take precedence at load
time. The base game and the collision mesh are unchanged.

The generation process uses municipal footprints and heights, the regional
neighborhood treatment, existing openings and the building's inferred
material and color. The 11 typologies control details such as transoms,
grilles, shutters and balcony treatments. A mixed owner keeps its measured
walls and cannot receive a second inferred shop. All estimates retain
`source=procedural` in the visibility ledger. They remain eligible for
photography. A subsequent survey that supplies measured appearance moves
the wall out of the estimate set on the next export.

#### Packet contract

- `streets/index.json` keeps `tiles` for the measured packets and adds an
  optional `estimates` list with independent hashes and byte counts. A
  reader that only understands the former can still load the measured set.
- Each estimate packet pins the owner tile, origin, base mesh and measured
  packet digest, or a null digest when no measured packet exists. For mixed
  buildings the shell patch includes both sets of cuts. Install it only
  after verifying the complete supplement. A missing or corrupt supplement
  leaves the measured geometry or original building in place.
- Each packet has a 384 KiB uncompressed ceiling. The stream charges the
  sum of both packets against the existing 32 MiB budget after allocating
  the base layers. The limit on packet bytes does not bound the memory of
  generated geometry. Flat panes and close fittings share cut masonry and
  use the existing 30/38 m distance thresholds and six material batches.
- Where the backing changes direction at a mesh seam, a single vertical
  fold can be fitted. Require 99% coverage, no overlapping backing beyond
  the existing area tolerance, a maximum residual of 4 mm and offsets
  within 25 mm. Split strips at the seam in both levels. An unverified
  backing or exhausted packet budget leaves the original geometry intact
  and records an `estimateHold` reason.

#### Reproduction

Run the [350-sector replay](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51858732578)
with the same inputs for a fresh export. Inspect `report.json` under
`estimates` for typology, fitting, repair and deferral counts. The
`totals.targets` field still measures the remaining photographic work.
Per-wall provenance and fit diagnostics are in `visibility/<sector>.json`.
The browser checks compare decoded plans and shared owners against the
report. The route test records measured and estimated building IDs
separately. A building with both types appears in both lists.

To compare measured geometry across generations, extract the two
`regional-street-facades` artifacts and run
`node web/tools/compare-street-lods.mjs BASELINE CANDIDATE`. This comparison
reads only the measured packets. The supplemental plans have separate
coverage and transition checks in `web/tools/test-regional-streets.mjs`.

#### Matched game views

| Measured packets only | Measured and estimated packets |
| --- | --- |
| ![Previous street view](regional-estimates-before.jpg) | ![Estimated fronts in the same street view](regional-estimates-after.jpg) |

Both captures use the same S17 camera 850 metres into the outbound route
in Chromium 156 with SwiftShader at 912 × 513. They compare the two
delivery modes, without establishing real-world architectural accuracy.
Municipal data comes from Intendencia de Montevideo, base map data from
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
and measured appearance from
[Mapillary contributors](https://creativecommons.org/licenses/by-sa/4.0/).

#### Selection under pressure

The planner reserves all previously eligible measured packets before
considering any estimates. It then upgrades mixed tiles or admits
estimate-only tiles in active order. A tile can cross the budget boundary
while still visible. Release its old batch or cancel the pending load
before switching variants. The campaign checks the sector center and
eight positions near the boundaries, both stationary and moving at 15 m/s
along each cardinal direction. Every measured reservation must survive
with the same digest, and base coverage must remain identical.
