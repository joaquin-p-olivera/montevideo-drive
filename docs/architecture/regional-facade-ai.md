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
