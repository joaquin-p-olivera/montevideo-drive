# Regional planning and facades

For department-wide coverage and prioritized survey windows, start with the [Montevideo territorial plan](regional-territory.md).

Use **Regional planning and facades** in Actions with a certified backup run ID,
its approved combined revision, a survey window and the number of cells to add.
The window uses west, south, east and north grid indices with exclusive upper
bounds. The workflow restores the original packages, exports facade previews
for the existing buildings and prepares a separate proposal for new terrain.
It does not schedule reconstruction, deploy the game or modify the baseline.

## Local use

Install the pipeline requirements in Python 3.12. With the extracted backup
artifact under data/backup, run from the repository root.

```sh
REVISION=4caf77b4207762fb8e55f5fdc49f3ff449a0a86b8276d135b89c4d00ef3c92d1
python pipeline/regional_archive.py restore --archive "data/backup/world-$REVISION.zip" --world data/seed --revision "$REVISION"
python pipeline/lidar_catalog.py catalog
python pipeline/regional_growth.py --world data/seed --revision "$REVISION" \
    --indices -32 -10 -14 -3 --count 16 --out data/growth
python pipeline/regional_facades.py --world data/seed --revision "$REVISION" \
    --preview --out data/facades
```

Choose new output folders for each run. Both commands verify the complete
archive against the requested revision. Neither downloads point clouds.

## Planning contract

Repeat `--indices` for additional windows (up to 256 cells per window) or
supply one or more `--survey path/to/urban-survey.json` files produced by
regional_survey.py. Conflicting overlaps and stale planned sheet IDs fail.
Each candidate needs current LiDAR index matches with URLs, positive parcel
and sidewalk area and positive street length. Sheet overlap cannot guarantee
actual reconstruction quality. The existing workload count summary alone
does not provide these measurements.

The selector tries larger rectangles first (2–8 cores, sides up to four),
then prefers a smaller added perimeter, fewer additional source sheets and
stable coordinate order. Each rectangle must share an edge with existing
coverage or an earlier choice. A bounded search tries alternative layouts
if the requested count leaves a singleton or stranded cells. It fails
explicitly after 1,000 states. Narrow the window or reduce the count if
necessary. The selector makes no optimality claim.

* selection.json contains the selected measurements and hashes of input surveys.
* target.json pins the baseline and every source region. The target name is
  growth-N where N is the total sector count.
* plan.json is directly consumable by regional_orchestrator.py.
* workload.json and schedule.json provide workload weights and shared-source jobs.

After reviewing the proposal, seed an isolated state for reconstruction.

```sh
python pipeline/regional_orchestrator.py seed --combined data/seed \
    --plan data/growth/plan.json --state data/growth-state
```

The existing regional certification steps remain necessary, including
cross-package geometry checks, browser traversal and archive restoration.

## Appearance layers

facades.json pins the input world, observation hashes, source counts and
per-sector JSON hashes. Each mesh appears once under its owner ID. Join
on the building node name. References from other sectors remain unchanged.

1. Street photographs use the existing quality gates in facades.py. The
   checked-in observations use the Buceo demo center as their local origin.
   Matching requires the same parcel and a unique centroid within three
   metres in both directions. The footprint number is local to the photo set.
2. Optional `--ortho image.tif` accepts an RGB8 EPSG:5382 orthophoto. Sample
   valid, non-shadowed pixels between 0.15 and 0.9 m inside the outline.
   A parapet tint is an indirect estimate of wall appearance.
3. Remaining buildings get a stable tint keyed by building ID. The source
   is explicitly procedural. No street photo is copied into an artifact.

For another area pass `--photos observations.json` with projected coordinates
in metres. Use derived statistics from facade_photos.py, converting local
centroids to absolute coordinates using that survey's own origin. Example
with illustrative values:

```json
{"crs":"EPSG:5382","buildings":[{"footprint":1,"padron":123,"x":580300,"y":6137900,
"rgb":[0.72,0.64,0.50],"photos":3,"spread":0.03,"brick":0.02,"brick_views":0}]}
```

Style and floor count are height estimates. Blocks start at 7 m and towers
at 25 m. The block rule lacks the demo's PH attribute. Material labels are
inferred even with photo evidence. Optional GLBs are separate inspection
copies with repeating 3.2 m bays on near-vertical triangles and original
roof materials. They can show windows on party walls and partial bays at
corners. They do not resolve street fronts, door positions, balconies or
actual window counts. Keep them outside the production streaming catalog.

## Reusing colorized LiDAR

While the baseline run retains its complete short-lived LAZ artifacts, Actions
automatically pairs them with the independent receipts and distributed plan.
This can transfer several GB inside GitHub. There is no new municipal point
cloud download. Missing archives fall back to photos and the palette, with
a notice. A checksum failure in an available source aborts processing.

To use extracted artifacts locally, keep one regional-laz-ID folder per sheet
under data/raw and one regional-source-receipt-ID folder under data/receipts.
Use the distributed plan from the same run.

```sh
python pipeline/regional_facade_rgb.py --plan data/regional-distributed-plan/plan.json \
    --schedule data/regional-distributed-plan/schedule.json --receipts data/receipts \
    --raw data/raw --out data/rgb.tif
python pipeline/regional_facades.py --world data/seed --revision "$REVISION" \
    --ortho data/rgb.tif --preview --out data/facades-rgb
```

The raster covers the fresh batch envelope plus the processing halo from
that run. The projector keeps the highest nonblack class 6 return per
0.5 m pixel, with 16-bit source RGB and a 200 million pixel memory guard.
Missing pixels are black and excluded from estimates. The exported source
label lidar-rgb-parapet denotes an indirect estimate from roof edges. An
earlier area's sheets might be absent from the latest source pool.
