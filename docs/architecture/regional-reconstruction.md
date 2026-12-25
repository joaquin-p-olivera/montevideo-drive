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
