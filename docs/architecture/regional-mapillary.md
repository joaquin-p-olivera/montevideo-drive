# F2-07 · Regional wall measurements

DE owns the derived evidence. PE owns rendering and decides how to combine
verified fronts with handmade Buceo. This pilot writes a separate sidecar.
It leaves the game, road data, collisions, credentials and source catalogs unchanged.

## Run

The Regional Mapillary wall measurements workflow restores the pinned #66
archive and uses the repository Mapillary secret for one step. It processes
Ciudad Vieja (x-29_y-12), Centro (x-24_y-12) and Buceo (x0_y-9, x1_y-9).
The default budget is 48 selected photos per tile. Fork PRs run offline
tests only. To run locally, install pipeline/requirements.txt, supply
MAPILLARY_ACCESS_TOKEN via the environment, restore the approved archive
as described in regional-growth.md and set REVISION to its exact hash.

```sh
PYTHONPATH=pipeline python -m unittest discover -s pipeline/mapillary_tests -v
python pipeline/regional_mapillary.py --world data/seed --revision "$REVISION" \
  --tile x-24_y-12 --limit 48 --out data/survey/observations.json
python pipeline/regional_facades.py --world data/seed --revision "$REVISION" \
  --photos data/survey/observations.json --out data/survey/check
```

Repeat --tile up to twelve times. Use a new output path. The consumer
command is a compatibility test. Its photo argument replaces the default
observation set for that export. Keep the pilot output separate from
existing color layers until PE reviews it. Raw JPEGs exist only in memory.
Use source IDs to review imagery on Mapillary with proper attribution.

## Interface and quality

* tiles reports inventory, possible API truncation, skips and accepted
  counts. A full page without a cursor triggers one quadrant refinement.
  A full final subquery or remaining cursor marks coverage as truncated.
  Camera selection uses direction, obstruction and distance to prioritize a
  second view of visible wall segments before downloading the thumbnails.
* walls contains one record per accepted exterior segment, with owner
  buildingId and wallId from the building ID and sorted projected endpoints
  in EPSG:5382 metres. IDs are stable for unchanged segment geometry.
  Each source includes its Mapillary imageId and UTC capture date if known.
* rgb is the normalized sRGB estimate in [0,1]. tintSRGB and estimatedMaterial
  use the Buceo color heuristics. They cannot reliably distinguish orange
  paint from brick. confidence is a relative quality flag, not a probability.
* The first pilot sampled perspective views inside the owner tile. Ground height
  comes from the nearest supported terrain vertex within 2 m. The existing
  projection code masks intervening footprints, foliage, sky and shadows.
  Camera height, terrain, occluders and orientation are approximate.
* Require two distinct images separated by at least 2 m, a median maximum
  channel deviation of at most 0.06 in luminance-normalized color, and the
  existing photo quality gates. Higher confidence requires three views with
  rotations and deviation at most 0.03. See F2-08 below for experimental openings.
* likely-street means at least two of three outward rays reach road triangles
  within 25 m without intersecting a modeled building. Unconfirmed segments
  can include party walls, side walls, back walls and missing road coverage.
* buildings gives one representative segment per owner, preferring likely
  fronts and then more images, lower spread and more samples. The #71
  consumer independently rejects ambiguous parcel and centroid matches.

Validation checks coverage and compatibility. Manual photo review with
PE is still required to measure association and material precision.

## F2-08 · Incremental measurements

The second pilot extends the original camera selection. Query an extra 45 m
on each side and use cameras in adjacent certified tiles with terrain support.
Use full 2:1 spherical views with a four-direction visibility sweep and one
vote per image. Each additional year of imagery between 2016 and 2026 gets
a small preference. The selector discounts already covered walls and favors
a second view. A camera budget still applies per owner sector.

Pass --prior observations.json to reuse results. The prior must match the
world revision, checksum and canonical segment IDs. Output is scoped to
the requested tiles. For a repeated wall prefer a higher confidence tier,
then a later capture, then more images and lower spread. Counts include
reused segments. In the hosted pilot the #73 baseline is optional after
artifact expiry. Preserve the JSON separately to repeat the comparison.

For each accepted color segment, project a 16 samples/m grid in the plane
of the wall up to 12 m above the building base. Use three relative intensity
thresholds, remove narrow connections and bridge thin mullions. Count
single-view proposals separately. Dark enclosed rectangles are classified by width, sill and height. Two different views at least
2 m apart must overlap by at least 45% IoU. Each openings[] entry carries
a candidate kind, supporting imageIds and rectM [along, sill, width, height]
in metres from the first sorted endpoint. Openings may come from different
views than the selected tint. Shadows, vehicles and signs can fool this
heuristic. A missing entry gives no evidence of a blank wall. Door, window
and garage predictions are for visual review only, never collision data.
