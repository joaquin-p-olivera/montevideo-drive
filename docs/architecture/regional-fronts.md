# F1-18 · Street fronts across a combined world

**Regional street fronts** in Actions accepts a certified backup run and
its exact combined revision. It indexes every owner building, repeats the
pass with a geometry cache and compares the output directories. The default
manual run needs no imagery. To survey the next two sectors, dispatch on
main with **measure** checked. Pass the previous measurement run as
**observations_run** on the next dispatch for the same world. The output
`regional-wall-measurements` retains prior tiles.

The `regional-street-fronts` artifact contains the index and a bounded PBR
sample from the first two sectors with missing coverage. CI limits that
sample to 15 buildings per sector, calls the municipal WFS and checks both
GLBs with Khronos and Three.js. It never deploys assets. The preview is
for inspecting the facade layer by itself. Rendering it over the original
solid shell would cover the recessed glass. PE needs to verify each cut and
camera alignment before replacing any shell geometry.

## From a new area to review

1. Use [regional growth](regional-growth.md) to propose connected sectors,
   reconstruct the selected batches, check seams and certify a combined
   world. Keep the old sector cache when adding a new package.
2. Build the index. The only required geographic input is the combined
   catalog. No hand-marked image corners or neighborhood list.
3. Read `index.json`. Each tile has building and wall counts, a SHA-256
   for its sidecar, whether it was surveyed, and a count of missing tints.
   Every owner appears once, including those with zero accepted fronts.
   One building may have multiple fronts. A front is an exterior **segment**,
   usually 3–8 m long. Long sides are split by the Mapillary segmenter.
4. Start with the first survey job. Each job lists up to 12 owner sectors,
   prioritizing unvisited tiles and then the largest number of missing
   tints. Rebuild the index with the resulting observations before taking
   another job. A surveyed sector can still lack usable photos. The queue
   orders attempts without guaranteeing that a camera exists or resolving
   every missing opening.
5. Pick a tile for PBR inspection. Omit the building limit to process all
   supported fronts in that tile. The optional municipal pass uses current
   access points and parcel-level commercial permits. Archive outputs for
   comparison because WFS and street photography change over time.

## Local commands

Use the same Python dependencies as [the pattern survey](regional-patterns.md).
Run from the repository root after restoring a verified backup as described in
[regional growth](regional-growth.md). Set REVISION to the approved SHA-256.
Use new output directories for each run.

```sh
python pipeline/regional_fronts.py --world data/seed --revision "$REVISION" \
  --cache data/front-cache --out data/fronts
python pipeline/regional_fronts_preview.py --world data/seed --revision "$REVISION" \
  --index data/fronts --limit 15 --out data/inspection
PYTHONPATH=pipeline python -m unittest discover -s pipeline/fronts_tests -v
```

For the optional photo survey provide MAPILLARY_ACCESS_TOKEN through the
environment. This example attempts at most 48 photos over two sectors.
The survey uses the existing Mapillary inventory, visibility, color and
multi-image opening checks. It keeps aggregate evidence and source IDs.
It downloads photographs in memory and stores no source pixels.

```sh
python pipeline/regional_fronts_survey.py --world data/seed --revision "$REVISION" \
  --index data/fronts --job 0 --take 2 --limit 24 --out data/pass1/observations.json
python pipeline/regional_fronts.py --world data/seed --revision "$REVISION" \
  --observations data/pass1/observations.json --cache data/front-cache --out data/fronts1
python pipeline/regional_fronts_survey.py --world data/seed --revision "$REVISION" \
  --index data/fronts1 --observations data/pass1/observations.json \
  --job 0 --take 2 --limit 24 --out data/pass2/observations.json
```

Use the first tile ID from the **original** job to inspect a newly surveyed
area. The updated queue may point elsewhere.

```sh
python pipeline/regional_fronts_preview.py --world data/seed --revision "$REVISION" \
  --index data/fronts1 --tile "$TILE" --municipal --out data/municipal
```

## Geometry, evidence and reuse

- Coordinates use EPSG:5382. The original municipal vertical datum is
  unverified. In the GLBs, local axes are east, up and south. Reverse the
  sorted endpoints when `reverseAlong` is true to recover the viewer's right.
- At least two of three outward rays must reach a road triangle within
  25 m before touching a modeled footprint. A missing adjacent road can
  cause a rejection at the edge of the current world. Retain the existing
  PE exclusions and skip buildings flagged for geometry review.
- The fit projects triangles within 25 mm of the footprint plane. Their
  union must cover the rectangle up to the supported eave, leaving 20 mm
  at the sides and 10 mm at the base for rounding. Require 2.5 m of height.
  Shared preview edges use the lowest supported height in a connected run.
  This checks the reconstruction against the emitted mesh. It cannot
  establish the real elevation of an entrance, balcony depth or visibility
  behind trees and vehicles.
- A matching Mapillary observation supplies an estimated tint and material.
  Door, garage and window candidates require multi-image evidence. The
  remaining openings and exterior fixtures are procedural. A permit can
  suggest ground-floor commerce. It cannot establish a storefront's size.
  Balcony rails and awnings are design proposals. The detached single-image
  [pattern lab](regional-patterns.md) stays separate.
- The geometry cache hashes owner data, complete nearby footprints, street
  assets in the ray envelope, algorithm sources and geometry library
  versions. Entries are atomically replaced and checked on read. Changing
  only the photo evidence reuses the geometry. A different combined world
  requires a fresh observation set. The cache does not migrate image
  evidence across revisions. A missing cache only costs computation.
- On a local expansion from 12 to 20 sectors, 10 old tiles were reused.
  Recomputing eight new sectors and two neighbors took 4.27 seconds.
  A clean pass took 6.57 seconds and a full replay took 0.21 seconds.
  All three 20-sector indexes agreed byte for byte. These timings include
  catalog verification and exclude photo downloads, model export and
  reconstruction of the original city.

## Coverage and the 200-sector check

Open `index/coverage.html` from the artifact in a browser. Select a cell
or use the sector list. The local plan view distinguishes walls with an
estimated photo tint from walls still missing one. The map is self-contained.
Positions are displayed in plan, with north up and no external basemap.

![Inspection map with the 200-sector grid and the selected sector's front segments](regional-fronts.png)

The [first 200-sector run](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49697890387)
scanned 27,734 models and found 31,402 supported segments across 15,254
buildings. The remaining 12,480 include internal, obstructed, short and
review-flagged geometry. An absent candidate does not prove a building
has no street frontage.

The run used the previous four-sector pilot and automatically selected
x-24_y-14 and x-20_y-5 for 24 photos each. Both inventories were truncated.
The number of supported segments with a photo tint rose from 129 to 184.
Only one multi-image opening candidate, a window, survived the index.
This is a measure of available evidence, not recognition accuracy. PR
checks replay that six-sector evidence without credentials. The live
survey is available on main. To continue while the artifacts are retained,
use baseline run `49661494621`, its default revision and observations
run `49697890387`. Save the latest measurements before their retention
window ends. Subsequent dispatches should use the newest survey run.
