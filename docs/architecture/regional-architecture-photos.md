# Photographic architecture review

F1-62 builds on [neighborhood treatments](regional-neighborhoods.md) and
[calibrated wall projections](regional-facade-ai.md). It generates a detached
inspection sample. The certified archive, gameplay assets, regional observation
confidence and original neighborhood assignments are unchanged.

## Centro reviews on Pages

The game launchers open [batch 1](https://joaquin-p-olivera.github.io/montevideo-drive/centro/lote-1/).
Switch between the two batches in the viewer or open
[batch 653](https://joaquin-p-olivera.github.io/montevideo-drive/centro/lote-653/)
directly. Each route loads its own inspection meshes. Photo links open the original
Mapillary viewer. Select **Original** or **Con fotos complementarias** to
compare the two surveys without resetting the camera, span or detail level.
Turn off **Comparar contornos** on C1 to inspect the actual mesh change.

| Run | Date of photos | Calibrated | Usable | Comparable spans | Corroborated windows | Applied adjustments |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [1 original](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50867604059) | 2019-07-01 | 4 | 4 | 3/8 | 0 | 0 |
| [1 expanded](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50878896311) | 2019-07-01 | 9 | 9 | 3/8 | 0 | 0 |
| [653 original](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50874194333) | 2025-05-06 | 14 | 10 | 3/8 | 1 | 0 |
| [653 expanded](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50878909233) | 2025-05-06 | 18 | 12 | 4/8 | 1 | 1 |

### Complementary search on the same 16 spans

Both runs used commit `abac261`, baseline run `49711799667`, input run
`50851294792` and a ceiling of 16 extra requests each. The queues, world,
front index, completion and architectural revisions matched the originals.

* Batch 1 requested five extra frames. Three new crops and one reused
  batch crop raised the number of evaluated wall views from 8 to 12.
  Individual detections rose from 3 to 7. None had independent support.
  One inventory hit its cap, so the search may be incomplete. Both GLBs
  are byte-identical to the original ones.
* Batch 653 requested four extra frames. Two new crops and one reused batch
  crop raised evaluated views from 9 to 12. A1 now passes the pair checks,
  bringing comparable frontage to 24.60 m. The three individual detections
  and sole corroborated window are unchanged. All seven building treatments
  across both batches were retained.
* C1 uses exactly the same two images and box as before. The new fitting
  rule accounts for the sole edit. In the near mesh the center moves
  1.239 m and the opening changes from 1.65 × 1.39 m to 1.754 × 1.921 m.
  Replaying the edit on the original walls reproduced every vertex position
  and index of the live result. Twelve normal components differed by less
  than 1e-18 across runners. The distant GLB is byte-identical. Both source
  views ranked obstruction first. Independent verification is still needed.

### Original batch 653 assessment

Sector `x-24_y-10` contains five sampled owners. Of the 48.02 m of targeted
frontage, 17.99 m passed the pair checks. A1 failed shared support checks.
B1, D1, D2 and E1 lacked eligible pairs. A2, C1 and C2 had comparable views
without a conclusive family. The orange frame shows the projection limit
of 90% of the modeled height, capped at 12 m. Continuous panels share the
lowest indexed eave. For example, A1 is 5.05 m high in the mesh despite a
local indexed height of 11.10 m. This predates recognition.

C1 (`38f0e5d07700436a955afe5f`) had a window candidate supported by
[one view](https://www.mapillary.com/app/?pKey=1072855258047589&focus=photo)
and [another](https://www.mapillary.com/app/?pKey=1248803353629374&focus=photo)
5.77 m apart. Their intersection over union (IoU) was 0.6501. The mean box
was 1.754 m wide and 1.921 m high. Its best overlap with the five modeled
windows was 0.1296, below the 0.25 matching threshold. The two centers
were 1.239 m apart. The cyan and pink contours display these boxes solely
as review overlays. The nearby C2 span already had a different candidate
before this run. It shares source images and cannot independently validate C1.

Both GLBs matched the reconstructed procedural baseline byte for byte
(12,654 near and 478 far triangles). There are no applied changes to score.
A surveyed reference or independently annotated imagery is required to
estimate positional accuracy. Neither IoU is a probability of correctness.

### Snapshot and checks

The build checks the SHA-256 digest of every included GLB. The expanded
reviews use `recovery-<batch>.json` plus a separate near GLB only for batch
653. The importer expects the two specific comparisons above and rejects
changes to the reviewed pair or additional openings that need new overlays.
To refresh from the extracted `regional-architecture-review` artifacts with
the same index and Python environment as the workflow, run from the root

```sh
export PYTHONPATH=pipeline
python web/tools/import-centro.py --artifact data/run-1 --index data/seed/index --run 50878896311
python web/tools/import-centro.py --artifact data/run-653 --index data/seed/index --run 50878909233
(cd web && npx prettier --write src/centro/recovery-*.json)
```

Only source IDs and derived records are published alongside the meshes.
The viewer loads no imagery or model weights.

Each `web/src/centro/review-<batch>.json` contains a subset of the job's
source IDs, votes from `recognition.json`, and wall transforms and contiguous
per-owner triangle ranges from `preview/facades.json`. Missing primitive
ranges have zero length. The C1 comparison uses opening coordinates in the
rendered wall frame. Convert stored opening x coordinates on reversed walls
with `width - x - openingWidth` before comparison. Rectified detections
already use this frame.

From `web/`, run `npm run build` and `python tools/check-centro.py`
with Playwright, Chromium and Pillow to exercise both routes and the overlay.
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

## Complementary opening recovery

The published batches above are fixed snapshots from before this change.
For a new **mapillary** run, choose `extra_frames` (0, 4, 8 or 16, default
16). Zero restricts recognition to each wall's original assignments. The
geometry checks below apply to either mode. The queue revision and batch
numbers are independent of the extra camera budget.

With recovery enabled, project the scheduled frames onto all eight or
fewer target walls. Query the inventory up to 45 m around the wall
midpoints, including across tile boundaries. Screen out scheduled IDs,
incompatible dates, bad headings and blocked sight lines before requesting
additional images. Favor cameras covering multiple undersampled walls,
space new positions at least 2 m apart and cap the job at 24 scheduled
plus 16 additional downloads. An unavailable inventory falls back to the
scheduled images. The numeric report records inventory failures and
saturation separately.

Retain scheduled pairs first and evaluate up to five crops per wall.
A complementary detail still needs one scheduled image **of that wall**
and a second calibrated view with distinct pixels, a compatible date and
at least half the wall grid in common. Additional views cannot establish
a new family by themselves or displace a corroborated original detection.
The report records the extra budget and inventory IDs with UTC dates.
`indexedViews`, `batchViews` and `inventoryViews` count selected crops.
Counters such as `indexed-window` and `complementary-window` distinguish
detail pairs after deduplication. Repeated use across walls does not
increase the number of downloaded images.

### Displaced procedural windows

The standard match still requires at least 25% IoU with exactly one opening.
Only a clean miss can use the following additional inspection rule.

* Require a window at least 0.7 m wide and 1 m high, two captures within
  30 days, a baseline of at least 4 m, 80% shared coverage, 60% inter-view
  IoU and a minimum detector score of 0.30.
* Require one plausible bay with at least 10% overlap. Both dimensions must
  remain between two thirds and 1.5 times the prior dimensions. Limit the
  center shift to 1.5 m, 75% of prior width horizontally and 60% of prior
  height vertically. Reject competing window evidence and family conflicts.
* Keep previously measured or adjusted openings, balconies and shopfronts
  fixed. Recheck wall margins, neighboring openings and fixtures before
  committing the near rectangle. A rejected edit leaves no partial changes.
  Doors and balconies still provide review evidence only.
* Inspect `photoReview` for the action and rejection reason. On a
  `repositioned` action, `previousRectM` and `nearRectM` use the stored
  endpoint axis. The detected `rectM` uses the street-facing axis.
  `priorIoU` and `centerShiftM` measure the discrepancy before adjustment.

The [sealed batch 653 receipt](../../pipeline/reference/architecture_observations_653.json)
is a regression case from the original run. The new rule moves C1 by
1.239 m in the inspection preview. Its near mesh changes from 12,654 to
12,662 triangles. The 478-triangle distant mesh stays byte-identical.
Both C1 appearance votes ranked obstruction first. This is a proposal for
human review. The thresholds are heuristics and this replay cannot
establish real-world accuracy or the yield of a new camera search.

## Geometric audit of the 17 original batches

[Open the campaign report and live runs](regional-architecture-audit.md).
The original [partition](../../pipeline/reference/architecture_campaign_17.json)
pins 194 new and six retained sectors. Only membership is reused from that
200-sector snapshot. The observations and geometry come from the current
300-sector index. The 17 survey batches map to 844 architecture jobs. Job
numbers like 1 and 653 in the Centro viewer belong to that separate queue.

The census checks every indexed opening on those 200 sectors. It runs the
opening layout twice per affected building, with and without photographic
inputs, preserving the entry policy and shared eave height in each run.
The 67 photographic candidates occupy 54 spans. Four windows fail the layout
constraints. A match against a withheld candidate measures agreement with a
prior detector. These incomplete labels cannot establish field accuracy.

The live sample selects one job per original batch before recognition.
Priority is descending wall count, window candidates with at least two
other scheduled images, window candidate count, spans with three images
and distinct owner count. Fewer frames and the lower job number break ties.
This favors existing evidence. Do not extrapolate the observed yield to
all 6,065 eligible spans. Five windows, a balcony and a door used a
complementary image in their supporting pair. Four windows matched
protected openings using the same photos as the original candidates.
None of the 14 paired details qualified for a new edit.

Two high-agreement pairs fell outside a plausible procedural bay. Check
these against independent measurements before changing placement rules.

| Batch | Sector | Camera separation | Pair IoU | Highest original IoU | Mapillary |
| ---: | --- | ---: | ---: | ---: | --- |
| 7 | `x-23_y-12` | 8.737 m | 0.7261 | 0.1438 | [A](https://www.mapillary.com/app/?pKey=288777096242241&focus=photo) · [B](https://www.mapillary.com/app/?pKey=4384185338271803&focus=photo) |
| 11 | `x-15_y-6` | 9.754 m | 0.8535 | 0 | [A](https://www.mapillary.com/app/?pKey=314876150212416&focus=photo) · [B](https://www.mapillary.com/app/?pKey=809647083312020&focus=photo) |

### Reproduction and interpretation

Use the Python environment below. The live runs used commit `75192eb`,
baseline run `49711799667`, input run `50851294792`, and 16 extra frames
at most per job. The planning pass requires only the front index and a
matching architecture queue. A different partition can be supplied with
`--partition` using the sealed regional campaign format.

```sh
export PYTHONPATH=pipeline OPENBLAS_NUM_THREADS=1 HF_HUB_OFFLINE=1
python pipeline/regional_architecture_audit.py --index data/seed/index \
  --queue data/queue.json --out data/planned
```

For each selected `job` in `plan.json`, use the Mapillary workflow below
with that architecture batch number. To replay existing results, extract
each linked run's `regional-architecture-review` artifact into
`data/runs/<numeric-run-id>/`. Keep the original folder structure.
All receipts must use the same queue, completion, budget and architecture
revisions. A missing or extra job fails the audit.

```sh
python pipeline/regional_architecture_audit.py --index data/seed/index \
  --queue data/queue.json --artifacts data/runs --out data/review
```

The output contains the sealed plan, `audit.json` and a Markdown report.
The audit replays the opening decisions in the stored endpoint axis,
checks camera overlap with earlier evidence, rebuilds both GLBs and
verifies SHA-256 digests. A placement delta measures a change to the model.
Fit to the same photos measures consistency. Neither is a surveyed error.

The annotated development control projects detections into the original
image, matches in descending score order at IoU ≥ 0.50 and uses each label
once. Location and absolute size errors are medians over matches only.
Missing denominators or empty match sets yield null. The 19 labeled
images provide pixel errors and cannot calibrate these walls in metres.

For an independent window survey, add `--survey path/to/measurements.json`.
Use a field-measured source with `method` set to `field-survey`, a nonempty
`surveyId`, the current `indexRevision`, `frame` set to
`sorted-endpoints-up-m`, and a `walls` array. Each record must contain
`buildingId`, `wallId`, the exact indexed `endpoints`, `complete` set to
true, and every measured window as a rectangle in `windows`. Rectangles
use horizontal offset from the first sorted endpoint, height above the
wall base, width and height in metres. An empty list means a confirmed
blank span. Verify independence and completeness before supplying data.
The software checks identity and geometry but cannot authenticate the
surveyor. Each modeled window in export order can use one unmatched
reference at IoU ≥ 0.50. The output includes before and after scores
per surveyed span. Without this input `fieldMeasurements` stays null.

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

With the original queue and world available, substitute
`pipeline/reference/architecture_observations_653.json` for the preview
report to reproduce C1 without provider requests or model weights. The
archive check runs this replay only when the queue revision matches.
