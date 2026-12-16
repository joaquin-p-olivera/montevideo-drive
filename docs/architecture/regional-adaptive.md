# Adaptive facade revisits

Use **Adaptive regional facade survey** on main with a complete index,
observations from the same run, and the matching certified world archive.
The defaults follow the 12-owner adaptive pilot on the 300-sector world.
The first pass over all owners must already have finished. These are
inspection layers. Production geometry and appearance do not change.

## Running a survey

1. Run without live acquisition to inspect adaptive-plan/queue.json.
   Inputs pin the world, full observation and index digests, survey code,
   page and selection budgets, and neural inference budget. Batches are
   one-based, with up to 12 owner sectors. Order favors owners with fewer
   adaptive passes, then saturated inventories and more unmeasured walls.
2. Select first and count on the same queue. Set live to measure. Four
   workers divide the selected owners. The defaults cap one batch at
   288 photo selections, 576 inventory pages and 144 neural inferences.
   Set frames to zero for the lighter, non-neural path. For large regions
   process manageable ranges inside the job timeout.
3. Each worker saves independent receipts. To recover an interrupted
   measurement, retain the exact inputs and set resume to the run ID.
   A live run fills missing receipts. With live off, resume only replays
   the selected receipts. Never change the source index during a retry.
4. For the next pass supply the completed run as input_run and start again
   at batch 1. The queue updates deterministically as gaps are filled.
   Archive the two outputs before expiry. Only new observations may be
   added. The old receipts do not record every historically rejected photo.

## Evidence

Mapillary queries use the same projected owner bounds and 45 m margin as
the original survey. Inspect at most three pages per window. Split only a
saturated window, including a full last page without a cursor. Traverse
breadth first to depth four, retain parent IDs, count unresolved leaves
when limits or repeated cursors intervene, and deduplicate IDs per owner.
Page counts exclude transport retries and individual image downloads.
An untruncated response does not imply photographic coverage of every wall.

Material candidates require independent calibrated views within 90 days,
at least 2 m apart, consistent chromaticity and a strict majority agreeing
with the original aggregate material estimate. Surface appearance cannot
prove the underlying construction. Rectified contrast detections use the
existing canonical endpoint order. The optional pinned Grounding DINO Tiny
model sees the original image. Projection onto visible, resolution-supported
mesh panels assigns a query to at most one wall. Ambiguous placements and
single-view results are excluded. Consensus needs two independent views,
metric box overlap of at least 0.45 and plausible dimensions. A balcony
candidate does not establish depth or support a collision surface.

The regional-street-fronts artifact contains index/coverage.html, the
frozen queue, evidence.json and details.json. Details are keyed by wall ID.
Neural rectM coordinates are metres right and up from the street-facing
bottom left, using reverseAlong from the index. They are distinct from the
canonical contrast detections. The review in details.json describes the
current pass. Prior details are preserved. The regional-wall-measurements
artifact contains the complete observations. Never archive image buffers,
credentials or signed URLs.

## Detector selection and controls

Full-frame inference uses calibrated source pairs from accepted walls.
Require at least one square metre of shared projected support, at least
2 m of camera separation and at most 90 days between images. Greedily
choose the pair covering the most additional walls per new inference.
Reproject only the selected frames. Keep images and masks in memory for
one sector, never in the saved receipts. A detector pass is optional.
The pairedWalls and wallsWithHits counters distinguish sufficient camera
coverage, a single neural hit, and independent two-view agreement.

The five labeled Ciudad Vieja panels in the repository provide a small
calibration check. At 0.5 IoU the pinned model on original photos matched
16/20 windows, 4/5 doors and 3/3 balconies with 3, 2 and 5 false positives
respectively. The rectified comparison gave 15, 2 and 2 matches with 3,
4 and 6 false positives. These counts apply to single images. They do
not establish precision across Montevideo. Reproduce with

```bash
python pipeline/regional_facade_ai_local.py --model data/model --out data/control.json
```

## First operational run

[Run 49723207284](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49723207284)
on 19e4be8 reused the observations of run 49721699608. It removed the
truncation flag from all 12 selected inventories and produced 233 new
street tints. The four sectors overlapping the previous pass accounted
for 65 of the additions. The two groups have different starting coverage,
so their totals are not a controlled comparison of algorithms.

There were 122 material candidates and 111 inconclusive cases. None of
the 100 neural inferences yielded a corroborated opening. This led to the
paired-frame scheduling change described above. That change has unit
coverage, including the frame budget, dates and common support. The first
run used the previous scheduling rule. Its checkpoint files are specific
to 19e4be8. Continue with its published index and measurements instead of
attempting to resume its intermediate files on new code.
