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
