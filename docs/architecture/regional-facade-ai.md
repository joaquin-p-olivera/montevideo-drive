# F1-15 · Multi-view facade recognition

This isolated DE pilot uses the Apache-2.0
[Grounding DINO Tiny checkpoint](https://huggingface.co/IDEA-Research/grounding-dino-tiny/tree/a2bb814dd30d776dcf7e30523b00659f4f141c71)
on full Mapillary frames from the #90 facade lab. Model files are fetched
once and SHA-256 checked before loading. Only safe tensors are loaded.
Inference runs locally on CPU. No source photos, model weights, access
tokens or signed URLs are included in the export.

## Run

Use Python 3.12 and the regional dependencies. Restore the #66 verified
world at data/world, #80 observations at data/observations and the #90
regional-facade-finish artifact at data/input. Preserve them before
artifact expiry. See regional-pbr.md to recreate the input lab.

```sh
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0+cpu
python -m pip install transformers==4.57.6
export HF_HUB_OFFLINE=1 OPENBLAS_NUM_THREADS=1 PYTHONPATH=pipeline
python pipeline/regional_facade_ai_model.py --install data/model
python pipeline/facade_ai_tests/check_render.py data/model
python pipeline/regional_facade_ai.py --world data/world --model data/model \
  --lab data/input/finish/facades.json --observations data/observations/observations.json --out data/ai.json
python pipeline/regional_facade_ai_fit.py --lab data/input/finish/facades.json \
  --survey data/ai.json --out data/preview
python -m unittest discover -s pipeline/facade_ai_tests -v
```

Supply MAPILLARY_ACCESS_TOKEN through the environment only for the
survey step. Replaying the fitting step requires only the lab manifest,
the versioned survey and the same export dependencies as #90. The
workflow validates each GLB using Khronos and checks LOD switching in
Three.js. No game, simulation or certified world files are modified.

## Gates and interpretation

1. Reuse only eligible source IDs, calibrated camera poses, terrain,
   line-of-sight and resolution masks from #90. Use one inference per
   eligible image. Prompt for windows, doors, balconies, storefronts and
   air conditioners. Average token scores inside each phrase. The 0.28
   threshold is raised to 0.65 for condensers because a shutter in the
   #83 control scored 0.606. The controls are calibration examples,
   not a labeled field benchmark.
2. Sample each wall at 24 points/m. Estimate pixel coverage using the
   local area of the projected grid cells. Require 70% coverage, plausible
   dimensions and a unique assigned wall. Suppress duplicate boxes.
   The raw query count is measured before these filters.
3. Require the same class in two views at least 2 m apart within 90 days
   with at least 45% intersection over union on the wall. Keep at most one
   pair per matched object. Each candidate carries supporting image IDs,
   capture dates, baseline, overlap, minimum detector score and rectM
   [left, sill, width, height] in metres from baseLocal. Scores are ranking
   signals. For field review use the image IDs in Mapillary with attribution.
4. Generate a separate preview. For a single matching procedural bay the
   near opening can follow a candidate. Preserve municipal placements,
   earlier image candidates and occupied space. For a condenser, try a
   standard unit at its estimated center. Keep balconies and storefronts
   for review because a box cannot establish depth or current use.
   aiReview records each decision. Opening nearRectM uses the original
   sorted endpoint convention, including reverseAlong. Far hashes must
   match #90. Use each preview's own near triangle ranges.

Only a portion of the pilot has independent camera coverage. Shadows,
vegetation, reflective glazing, partial occlusions and the approximation
of projecting protruding objects onto the wall can cause errors. A missed
detection is never used to remove an opening. Validate against real photos
before replacing hand-built assets or making claims about accuracy.

## F1-16 · Rectified views

The workflow now runs the rectified survey. Run the commands above with
`regional_facade_ai_rectified.py` in place of `regional_facade_ai.py`.
The latter still runs the original full-frame control. Use separate
output paths for each. Both take the same #90 input and feed the same
conservative fitter. The rectified report is an independent experiment.
Do not combine its votes with the full-frame run, which shares source
cameras. Keep any earlier review evidence alongside the new report.

* Reuse all dated observation sources, including photos associated only
  with other walls. Request up to 48 additional images through the regional
  selector, using heading, sight lines and a second-view preference. Count
  saturated inventories explicitly. Results depend on live availability.
* Project each calibrated image onto every eligible panel within the
  distance, incidence, occlusion and sampling limits of #90. Resample RGB
  bilinearly at 24 pixels/m and hide invalid pixels. Count panels with any
  projection and independent views as in #96. The more restrictive
  wallsWithSharedArea counts pairs with at least 1 m² jointly visible.
* Take the pair with largest shared area per wall and at most one further
  view sharing area with one member of that pair. Run the detector on
  sheets of up to four different panels with neutral gutters. Opposite
  views of a single panel always go through separate calls. Reject boxes
  crossing a crop boundary and require 85% valid pixels. Convert the
  top-down raster back to the upward metric frame before applying the
  existing size, time, distance, class and IoU rules.
* Compare coverage, usable views, accepted pairs and placement decisions
  separately. More detections may include false positives. A changed
  near mesh is an inspection proposal only. A missed object has no effect
  on protected details or game assets. No raw or rectified photos leave
  memory in this survey.

## Independent single-image benchmark

Use the [CMP Facade Database](https://cmp.felk.cvut.cz/~tylecr1/facade/)
base ZIP locally. The evaluator verifies the archive hash and reads the
JPEG and object labels in memory. No dataset files belong in the repo.

```sh
curl -fSL https://cmp.felk.cvut.cz/~tylecr1/facade/CMP_facade_DB_base.zip -o data/cmp-base.zip
python pipeline/regional_facade_ai_benchmark.py --archive data/cmp-base.zip \
  --model data/model --split test --out data/cmp-counts.json
```

The development stride starts at 1 and advances by 32. Test images start
at 5 and advance by 8 through 378, giving 47 disjoint photographs. CMP
object x coordinates index rows. Compare detector boxes, highest score
first, with the best unused same-class manual box at IoU >= 0.5. Compute
precision as TP/(TP+FP) and recall as TP/(TP+FN). Map shop to shopfront.
There is no condenser class. Labels describe architectural regions and
may differ from individual display panes or glazing. This measures the
detector on external rectified photographs, without atlas packing or the
multi-view fitter. It does not estimate accuracy in Montevideo.

Reference: Radim Tyleček and Radim Šára, *Spatial Pattern Templates for
Recognition of Objects with Regular Structure*, GCPR 2013.

## Ciudad Vieja control

Run the small local comparison separately from the regional survey.

```sh
python pipeline/regional_facade_ai_local.py --model data/model --out data/ciudad-vieja-counts.json
```

The five Wikimedia Commons references in
`pipeline/reference/ciudad_vieja_facades.json` include credit, source,
license and the SHA-256 digest of each 500 px thumbnail. The photographs
are fetched in memory for this command. Review labels if a digest changes.
Each entry contains the panel corners in clockwise order from the upper
left, an approximate frontal raster size and manually estimated visible
boxes [left, top, right, bottom] in the original thumbnail. The 31 labels
cover upper glazed openings as windows, doors including one garage, projecting
balconies as continuous spans and exterior AC units. Flush window guards
are outside the balcony class. No shops are scored on this small sample.

Compare full photographs against individually cropped and straightened
panels using the same detector. Map predictions back to their original
pixel bounds and score only detections centered inside the annotated panel.
This combines changes in framing, scale and perspective. The corners are
manually selected, with no metric depth or camera calibration. Counts are
a local diagnostic, not evidence that an object is safe to place in 3D.

Two reviewed Wikimedia encodings of the Platea Sur thumbnail differ by
one raster row. Both are accepted. Compare inputDigests when repeating
an experiment, as re-encoding may change borderline detections.
