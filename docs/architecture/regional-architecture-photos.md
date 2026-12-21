# Photographic architecture review

F1-62 builds on [neighborhood treatments](regional-neighborhoods.md) and
[calibrated wall projections](regional-facade-ai.md). It generates a detached
inspection sample. The certified archive, web assets, regional observation
confidence and original neighborhood assignments are unchanged.

## Centro batch 1 on Pages

Open [Centro 3D](https://joaquin-p-olivera.github.io/montevideo-drive/centro/lote-1/)
directly or from either game launcher. This is a fixed inspection of
[run 50867604059](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50867604059).
Three of eight spans had comparable views. No detail was corroborated,
so the two inspection meshes still show the prior procedural treatment.
The orange outline marks the 12 m projection limit. Photo links open
the original Mapillary viewer with attribution.

The web build checks both GLBs from the run's `preview/` against their
SHA-256 digests. The small `web/src/centro/review.json` snapshot combines
the first job's source IDs, selected votes from `recognition.json`, and
wall transforms and contiguous per-owner triangle ranges from
`preview/facades.json`. Only this page loads the inspection models.
Running another survey does not update the published snapshot.

From `web/`, run `npm run build` and `python tools/check-centro.py`
with Playwright, Chromium and Pillow to exercise the project subpath.
Set `CHROMIUM_PATH` to use a system Chromium executable.

## Evidence and interpretation

The CPU pipeline uses two separate models.

* [CLIP ViT-B/32](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/6b7c523703ae26e39be4b03774966f8571c7f523)
  ranks ornamented, modern, house, industrial, shopfront and obstructed
  appearances. Normalize embeddings for two descriptions per family,
  average them and normalize again. Compare cosine scores against the
  padded 224 px image. Abstain if the best label is obstructed or the gap
  to second place is below 0.012. This gap is a ranking heuristic.
* [Grounding DINO Tiny](https://huggingface.co/IDEA-Research/grounding-dino-tiny/tree/a2bb814dd30d776dcf7e30523b00659f4f141c71)
  localizes windows, doors, balconies, storefronts and AC condensers
  using the existing pinned model and class thresholds.

These coarse appearance families cannot determine all eleven neighborhood
treatments, building age, current commercial use, construction materials or
architectural heritage. No model is trained here. All inference stays on
the worker. Only derived records and source references are retained.

### Montevideo controls

[The label file](../../pipeline/reference/architecture_labels.json) adds
visual reference categories assigned during development. The original 19
rectified Commons panels use the existing
[Ciudad Vieja](../../pipeline/reference/ciudad_vieja_facades.json) and
[Montevideo](../../pipeline/reference/montevideo_panels.json) corner and
object annotations. An additional 17 distinct photos have manually selected
crop rectangles and visual labels fixed before scoring that set. Only the
first set has object boxes. Evaluation excludes expected classes, district
names, filenames and target boxes from model input.

| Set | First choice correct | Proposals | Correct proposals | Abstentions |
|---|---:|---:|---:|---:|
| Development, 19 photos | 17 | 13 | 13 | 6 |
| Held out, 17 photos | 15 | 10 | 10 | 7 |

The small, curated control set has no industrial examples. All house
examples fell below the threshold. Different photographs can have similar
subjects. The labels are a single visual assessment. Neither calibration
on Mapillary nor citywide accuracy follows from these figures.

Project predicted rectangles back to the source image and match by class
and descending score, once per label at intersection over union ≥ 0.50.

| Detail | Correct boxes | Unmatched predictions | Missed labels |
|---|---:|---:|---:|
| Window | 64 | 10 | 38 |
| Door | 7 | 8 | 6 |
| Balcony | 6 | 11 | 9 |
| Storefront | 0 | 1 | 3 |
| Condenser | 2 | 0 | 5 |

A correct storefront classification does not locate the shop window.
The controls have no geographic join to the game. Keep all photographs
out of the repository and uploads. The three source lists include the
photographer, Commons file page, license, thumbnail and reviewed digest.

## Regional operation

Use **Regional photographic architecture** in GitHub Actions.
The default **plan** mode scores the pinned numeric predictions, validates
the matched inputs, builds a queue and tests the no-photo fallback against
the certified world. It runs without provider credentials. **commons**
downloads the pinned models and public controls for fresh inference.
**mapillary** runs on main with the repository's Mapillary credential and
a one-based batch number from the queue. Download the resulting
`regional-architecture-review` artifact. Only live mode produces a
geographic recognition record and its preview.

1. Match each indexed street front to its underlying observation. Retain
   distinct image IDs with dates within 90 days, at most three per wall.
   Group up to eight walls in one sector, sharing frame downloads. Sort
   full batches first and prefer fewer downloads. Regenerate the queue on
   survey revision changes. A scheduled pair has yet to pass camera checks.
2. Use calibrated camera rotations, terrain, building occlusion and
   sampling support. Rectify the lower 90% up to 12 m at 24 pixels/m.
   Require at least 48 pixels per side, at least half the panel visible,
   at least 2 m of camera separation and 50% shared area. Reject identical
   shared pixels. Family votes require 70% coverage in each contributing
   view and agreement without a conflicting confident third view.
3. Localized details need plausible metric bounds, 85% supported box
   pixels and cross-view overlap ≥ 0.45. Preserve image IDs, capture
   dates, baseline and overlap. Low-support and conflicting results stay
   visible in the report. A window adjustment must fit a single synthetic
   opening, avoid equipment and respect existing candidates. Other
   classes and projecting features remain review-only.
4. An ornamented or modern proposal can refine a compatible building
   treatment only with a corroborated window from the same pair. Conflicting
   walls within the sample keep the prior treatment. Preserve Reus rows,
   towers and unsupported cases. The effect on other panels of that
   building is procedural. The inspection sample is scoped to that batch.
   Review other batches before drawing conclusions about an entire owner.
   The exporter checks byte-identical far LODs.

[Survey 50851294792](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50851294792)
has 8,375 dated targets in 286 of 300 sectors (1,177 batches). Another
2,020 measured fronts lack a suitable pair and 37,143 have no measured
appearance. Availability, calibration, image quality and actual detections
are unknown until live processing. A missing detection never removes an
existing feature.

## Local reproduction

Use Python 3.12 and the dependencies from the photo-inputs action.
Replaying the control numbers needs neither model downloads nor a token.

```sh
export PYTHONPATH=pipeline OPENBLAS_NUM_THREADS=1 HF_HUB_OFFLINE=1
python -m unittest discover -s pipeline/architecture_tests
python pipeline/regional_architecture_benchmark.py --out data/control
python pipeline/regional_architecture_survey.py --index data/seed/index \
  --observations data/prior/observations.json --out data/queue.json
```

For fresh inference install the CPU PyTorch and Transformers dependencies
from the workflow along with onnxruntime 1.23.2 and tokenizers 0.22.1.
Both installers verify SHA-256 hashes. Review changed public thumbnails
before updating the reference. Keep credentials in the environment only.

```sh
python pipeline/regional_architecture_model.py --install data/clip
python pipeline/regional_facade_ai_model.py --install data/dino
python pipeline/regional_architecture_benchmark.py --clip data/clip --dino data/dino --out data/fresh
python pipeline/regional_architecture_survey.py --index data/seed/index --observations data/prior/observations.json \
  --world data/world --clip data/clip --dino data/dino --batch 1 --out data/recognition.json
python pipeline/regional_architecture_preview.py --index data/seed/index --world data/world \
  --architecture data/neighborhoods.json --estimates data/completion --queue data/queue.json \
  --report data/recognition.json --out data/preview
```
