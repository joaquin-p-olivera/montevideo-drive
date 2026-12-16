# F1-17 · Recovering repeated facade openings

![Studio view of a partial Platea Sur panel with two continuous balconies](regional-patterns.jpg)

Blender Cycles view of the near GLB. The camera faces the upper section of
[Platea Sur](https://commons.wikimedia.org/wiki/File:2016_Montevideo_Platea_Sur_en_Bartolom%C3%A9_Mitre_1488.jpg)
in Ciudad Vieja, photographed by Felipe Restrepo Acosta
([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).
The studio floor is an arbitrary height reference. This partial reconstruction
misses three of ten labeled windows. The trim, railing design, plaster and
glass are procedural.

## Reproduce the preview

From the repository root, use Python 3.12 and a new output directory.

```sh
python -m pip install numpy scipy shapely pyproj geopandas rasterio pillow
PYTHONPATH=pipeline python -m unittest discover -s pipeline/pattern_tests -v
python pipeline/regional_patterns_build.py --out data/patterns
npm install --prefix data/check --ignore-scripts --no-audit --no-fund gltf-validator@2.0.0-dev.3.10
NODE_PATH=data/check/node_modules node pipeline/pbr_tests/validate.cjs data/patterns
```

The **Regional facade patterns** workflow also runs the PBR and AI suites,
opens both meshes with the game's Three.js version in Chromium and uploads
`facade-pattern-preview`. Import `inspection-near.glb` or `inspection-far.glb`
in a glTF viewer. Both contain the same panels side by side at arbitrary
local offsets. Use `facades.json` to find the source file, estimated dimensions,
opening rectangles, rail spans and per-material triangle ranges for each panel.
These are isolated assets. Their coordinates have no geographic meaning.
Keep them out of the certified world and the Buceo scene.

## Refresh the evidence

The replay uses a checked-in survey of boxes, match scores and color estimates.
To repeat detection, follow the [model installation steps](regional-facade-ai.md#run)
for Grounding DINO Tiny, then run the following commands with network access
to Wikimedia Commons.

```sh
HF_HUB_OFFLINE=1 OPENBLAS_NUM_THREADS=1 python pipeline/regional_patterns_survey.py --model data/model --out data/new-survey.json
python pipeline/regional_patterns_build.py --survey data/new-survey.json --out data/new-patterns
```

The input lists [five earlier panels](../../pipeline/reference/ciudad_vieja_facades.json)
and [fourteen additions](../../pipeline/reference/montevideo_panels.json) carry
the Commons source URLs, credits, licenses and thumbnail digests. Images
stay in memory. Check image digests and model revision before comparing runs.
Platea Sur has two reviewed thumbnail encodings. Changes to other images
require reviewing the manually selected clockwise corners, frontal raster size
and approximate source-pixel labels before accepting a new hash. No training
or fine-tuning is performed.

## From one view to a mesh

1. Detect in the original and straightened views of one image. Map edge
   midpoints into panel space. Merge overlapping same-class boxes at 0.45 IoU.
   Agreement between these crops cannot verify depth.
2. Search for repeated windows at five scales from 80% to 120%. Two separate
   detected windows must match the same region with normalized correlation
   of at least 0.72 and mutual box IoU of at least 0.65. Keep the seed indices
   in the fused window list. Never reuse a match as a new seed.
3. Cluster centers and sizes by row and column. Limit alignment to small
   offsets. Require at least one row with two accepted windows. Leave unsupported
   gaps in `reviewOnlyGapsM`. A detected entrance needs both views and a
   plausible ground threshold. A balcony must span at least two aligned openings.
4. Assume a 3.2 m pitch between repeated rows or a 1.55 m window height.
   Balcony depth is fixed at 0.84 m. The tint is the median unmasked sRGB
   color after rejecting shadows and highlights. Lighting, vegetation and
   missed objects can bias it. It does not measure physical albedo.
5. Reuse the regional PBR exporter for recessed openings and embedded
   base color, normal and packed material maps. The near mesh adds lintels,
   glazing bars, balcony slabs and railings. The far mesh keeps flat openings.

## Evaluation

Open `review.html` from the artifact to toggle the annotated and generated
rectangles in source pixels, inspect misses on skipped panels and follow
the links to credited originals. This report is self-contained and embeds no
photos. The label file is read for scoring after export. Changing every label
leaves the meshes and their hashes unchanged.

The first 14 photographs (105 labels) informed the rules. The last five
(35 labels) were selected separately after fixing the rules. The latter
include two neighboring houses in Ciudad Vieja. This small convenience
sample cannot estimate citywide performance. There are 13 partial meshes
across 19 panels. Six panels failed the layout gates and still count as
misses. The two review-only gaps add no geometry.

One-to-one matches at IoU ≥ 0.5 use axis-aligned bounds projected back into
the thumbnail. The full-frame control projects detections into panel space
and back, so it differs from the raw F1-16 benchmark. The second control runs
the final layout with template matching disabled. Entries count matched,
extra and missed elements in that order.

| Group | Class | Full frame | Layout without templates | Final mesh layout |
| --- | --- | --- | --- | --- |
| Development | Window | 33 / 6 / 42 | 38 / 2 / 37 | 52 / 4 / 23 |
| Development | Door | 5 / 3 / 4 | 2 / 0 / 7 | 2 / 0 / 7 |
| Development | Balcony | 7 / 5 / 4 | 3 / 0 / 8 | 3 / 0 / 8 |
| Test | Window | 22 / 2 / 5 | 22 / 0 / 5 | 22 / 0 / 5 |
| Test | Door | 2 / 2 / 2 | 1 / 1 / 3 | 1 / 1 / 3 |
| Test | Balcony | 2 / 4 / 2 | 0 / 1 / 4 | 0 / 1 / 4 |

Templates helped on development images only. In the five test images the
one generated rail at Washington 285 reaches just 0.37 IoU. A ground-floor
window in Barrio Jardín is misclassified as a door. None of the three
storefronts or seven AC units in development have geometry in this preview.
The test group has no labels for those two classes. Before geographic placement,
verify elevations and depth from independent views and measured wall dimensions.
