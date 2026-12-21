# Adaptive facade revisits

Use **Adaptive regional facade survey** on main with a complete index,
observations from the same run, and the matching certified world archive.
The defaults plan recovery from [the completed 25-batch cycle](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50832926428).
These are inspection layers. Production geometry and appearance stay unchanged.

## Running a survey

| Goal | input_run | first | count | live |
|---|---|---|---|---|
| Inspect the five recovery batches | 50832926428 | recover | all | false |
| Measure the first recovery batch | 50832926428 | recover | 1 | true |
| Measure all five recovery batches together | 50832926428 | recover | all | true |
| Finish the remaining campaign in one run | Latest completed survey | next | all | true |
| Start a new pass with updated priorities | Latest completed survey | 1 | 1 | true |

1. Inspect `adaptive-plan/selection.json` and `queue.json` without live
   acquisition. The selection lists original batch numbers, sectors and
   the separate photo caps (`maxSelections`, `maxPartners`, `maxControls`).
   The plan pins source digests, survey code and budgets.
   Live dispatch defaults to one batch. A PR plans the full remainder
   without the Mapillary secret.
2. Use `first=next` to continue. The original groups of up to 12 sectors
   stay in order. Each completed group has advanced one pass in every
   sector. Partial groups, repeated passes and conflicting reports stop
   the run. New priorities in completed sectors wait for the next cycle.
   A numeric first is a one-based position in a **freshly ranked** queue
   and can revisit sectors. Use numeric first for an initial input
   that has no adaptive survey history.
3. Four workers split the selected range. One default batch allows at
   most 288 initial selections, 48 second cameras, 48 control originals,
   1,152 pages and 144 neural inferences.
   Set frames to zero to skip neural recognition. The full remainder on
   the example base allows up to 1,368 initial selections, 228 second
   cameras and 204 control originals. Give a finite count to reduce cost. After publication pass the new run ID as
   `input_run` with `first=next`. Reusing the old base repeats its work.
4. A failed scan retries once from saved sector receipts. The collector
   requires all selected sectors and compares two offline publications.
   For a runner loss, rerun failed jobs to restore uploaded checkpoints.
   For a separate retry use the same inputs and set `resume` to the
   interrupted run ID. Both plan and selection must match. With live off,
   resume only replays saved sectors. A lost worker with no uploaded
   checkpoints must measure its unfinished shard again in live mode.
5. Retain both output artifacts before expiry. The sealed `campaign.json`
   and human-readable `campaign.md` summarize completed batches across
   runs. Analyzed counts are per sector, distinct images are deduplicated
   across completed sectors. Rejected colors count missing targets.
   Coverage includes measurements from before the cycle. Only the latest
   pass per owner is needed, so previously completed sectors must stay
   untouched until the end of the cycle.

## Recovering gaps

Use `first=recover` only after the previous campaign has finished. Locally,
pass `--recover-gaps` to the plan, scan and collect commands. Recovery
starts its own cycle with the current pass counters. It puts incomplete
searches first, then empty sectors and the largest missing counts within
each group. Use `first=next` on the latest recovery output to continue.
A new recovery cycle requires an explicit dispatch. Failed attempts never
automatically start another cycle.

For run 50832926428 the plan selects 57 of 300 sectors (5,166 unmeasured
street segments and 739 possible checks). It includes 18 incomplete
inventories, 27 sectors without selections and 12 with no useful target
samples. The 14 sectors without any street color overlap these groups.
These are opportunities for measurement. There is no predicted color gain.

The old inventory counted 65 unresolved areas without storing their locations.
Recovery starts those 18 owners at the four quadrants of their original
search box and allows seven subdivision levels. New receipts store disjoint
quadtree paths in `search.frontier` (0 SW, 1 SE, 2 NW, 3 NE), never URLs or
cursor tokens. Subsequent recovery cycles query only those outstanding
windows, with queued siblings first. The per-sector page cap still applies.
A saturated leaf stays unresolved even at the maximum depth. A search
restricted to part of a box cannot establish an empty sector.

The plan and published index include `gaps.json`, `gaps.csv` and
`gaps.geojson`. They describe the latest state across all owners, including
sectors waiting for another batch. The sealed JSON binds the report to the
plan, observations and index. The CSV includes geographic bounds and the
GeoJSON uses sector polygons in longitude/latitude. See
[complementary imagery](regional-photo-sources.md) for the review flags.
Use `campaign.json` for unfinished batch numbers.

Ordinary recovery sectors may try up to four further spatially distinct
alternatives after the original four substitutions fail. With spare initial
slots, try pairs that include a camera rejected by the plan-view ray test.
A low building can obscure a ray while leaving upper floors visible.
Rank by slot reuse, angular support and date, with at most 16 distinct
positions per target and 96 additional camera-wall previews per sector.
Both cameras must pass terrain, roof clearance, projected sample, blocker
and exposure checks, be at least 2 m apart and within 90 days. Historical
images, displaced controls and priority allocations remain protected.
`diagnostics.rescue.extraPairs` counts geometric proposals. Actual colors
still require the usual calibrated sampling and evidence checks.

## Choosing camera pairs

For ordinary adaptive sectors, compare the existing allocation with one
that breaks equal coverage and cost ties by the weaker view of each
shared wall. Estimate apparent width from segment width, incidence and
range, penalize off-center headings for non-panoramas, then prefer the
newer minimum capture date. Compare complete selections before download.
Keep the control when the alternative needs more photos, covers fewer
pairs or loses any planned corroboration triple. Priority sectors retain
their existing exchange search.

In batches 1–7, 573 of 679 analyses without target samples had fewer
than three usable walls for exposure. After allocation, ordinary sectors
now check the planned views against terrain, roof clearance, trees and
lamps. The preview uses inventory heading, a nominal 1024 × 768 camera
or a 2048 × 1024 panorama, and the photometry grid. It requires an
unblocked sample budget on each intended wall and three viable walls
in total. Surrounding walls out to 80 m can also supply exposure.

For a weak view with alternatives, try at most four unused cameras
from the filtered inventory. Prefer more visible targets, then newer
dates and stable image IDs. A replacement must pass the preview for the
original targets, keep or improve a known date and preserve the sets of
paired targets, pairs within 90 days and feasible corroboration triples.
Otherwise retain the original. The preview uses only local data.
The final calibrated projection, exposure, sampling and acceptance
tests still run on the actual image.

Inspect `review.diagnostics.preflight` in `details.json`. The counters
track planned views with alternatives tested, weak views, alternatives
considered, replacements, replacements analyzed and those with target
samples before dense retries. Batches 8–11 had 31 replacements, at most
four per sector. They did not retain the displaced originals, so the
following paired audit applies only to new surveys.

### Comparing displaced originals with their replacements

The workflow input `controls` (CLI `--controls`) defaults to four extra
originals per sector. Use zero to disable or an integer up to 48, capped
at the selection limit. The direct Python queue builder defaults to zero
for callers that have no control budget. Batches 16–19 allow 1,152 initial
selections plus up to 192 second cameras and 192 control originals. Priority exchanges have no preview
swaps and spend nothing here. Changing the budget changes the plan digest.

For each swap, keep the original camera's intended wall IDs. Reuse the
replacement's normal adaptive samples. When its frame is available, fetch
the original through the same calibrated image path. Order pairs by a
hash of the two IDs before applying the cap, independent of sample counts.
A failed original uses one attempt. Controls use the same scene, obstacles
and exposure references. They never enter image history, neural recognition,
material or opening votes, dense retries or published wall measurements.
The workflow saves scalar evidence and relative camera offsets without
image pixels or signed URLs.

In `regional-street-fronts`, join `controls.json` to `comparison.json`
by revision. Filter `controls.csv` by sector, original, replacement and
wall ID. Each row describes one intended target for one swap. Compare
sample counts and rejection stages, then compare the decisions with the
other selected cameras held fixed. Both sides use ordinary adaptive
sampling before dense retries. New colors use the standard estimator,
while corroborations use the prior wall and the same three-view test.
An insufficient number of samples is reported directly for this test.

The Actions summary and `details.json` expose `review.controls`.

- `pairs` separates `compared` from unavailable originals or replacements,
  unknown original ground and pairs over budget. Only compared pairs
  contribute outcomes. Other CSV rows leave measurement fields blank.
- `photos` counts pairs with support on any intended wall. `support`
  compares usable samples per pair and wall.
- `missing` and `checks` count acceptance per pair and wall. Each metric
  distinguishes `both`, `originalOnly`, `replacementOnly` and `neither`.
  A wall can occur in several swaps. These counts measure individual
  substitutions and cannot be summed as net new map coverage.

Run the offline geometry comparison with `PYTHONPATH=pipeline`.
Pass the survey folder followed by a restored world or disjoint packages.
It uses simulated cameras on road triangles and neutral pixels with
different optics to compare changed views. Missing neighbors at package
boundaries can affect the results.

```bash
python pipeline/adaptive_tests/check_selection.py data/seed data/world
```

### Automatic second-camera search

On the batch 15 base, 233 walls across 42 sectors had just one usable
view after dense retries. Archived diagnostics identify these walls but
cannot reconstruct the unused inventory. The new search runs during
subsequent live scans. It needs no extra inventory pages or neural
inferences and uses the same algorithm in ordinary and priority sectors.

1. Finish the initial selection, control audit, dense retries and color
   checks. Freeze accepted walls and rejected multi-view estimates.
   Consider only missing colors with exactly one remaining usable view.
2. Reuse the per-image target sets from the visibility pass. Exclude
   historical images, every initial selection (including failed transfers)
   and displaced originals even with controls disabled. Require a known
   date on both images, at most 90 days apart, and at least 2 m of separation.
3. Rank cameras by shared eligible targets, smaller total capture gap,
   larger summed baselines capped at 10 m each, then stable image ID.
   Check the 3-D preview separately for each intended wall. Recompute
   remaining coverage after each selection. Limit preview work to 16
   camera-wall tests per budget slot. Fix at most one attempt per wall
   before downloading. A camera can support several walls.
4. Reproject each downloaded frame using its actual camera and apply
   the ordinary obstacle, exposure and photometry filters. Check spacing
   and dates again and apply the dense retry color verdict to the two
   independent votes. Only a passing pair enters the index. These colors
   start at limited confidence. No new opening detections run on this pass.

The workflow input `partners` (CLI `--partners`) defaults to four extra
cameras per sector, accepts 0–8 and uses zero to disable. Direct Python
queue callers opt in with `partner_limit`. The initial selection keeps its
own `initialLimit`. The production `photoLimit` is the sum of these two
budgets, excluding control images. Changing a budget invalidates old
checkpoints. An unavailable partner consumes a slot. Every successfully
analyzed second image enters history, including one without usable samples.
Sector analysis, image-hit and photometry totals include this pass.

Inspect `review.partners` for attempted and analyzed images and the outcome
counts per eligible wall. The sealed `partners.json` references the retry
revision. It stores frame diagnostics, sample counts, relative offsets
and numerical votes without pixels or signed URLs. Join `partners.csv` on
sector and wall ID. The outcomes distinguish undated anchors, no candidate,
preview failure, budget exhaustion, unavailable transfers, no usable support,
incompatible geometry or dates, rejected color and accepted measurements
(`measured`). Replaying the evidence never fetches a photo.

## Recovering historical colors

**Recover historical facade colors** starts from a complete survey
(default 49960951475). Supply the latest complete base when continuing
later. The approved source runs are 49944692613 and 49946492253. Their
pinned resampling digests bind the paired comparisons and source images.
Reviews 49962062877 and 49962067226 rechecked all seven gains. These older
archives lack color votes, so a favorable verdict alone cannot supply paint.

1. Run on main with live off to check the archives, owner targets and
   history. Known walls are skipped. An already complete input needs no
   publication. A missing archive, unrecognized photo or mismatched
   geometry blocks recovery.
2. With live on, remeasure the remaining targets on their original
   anchors and marginal views (19 images across six sectors on the default
   base). The workflow requires the same coarse and dense support and
   passing color checks for every target. Any failure blocks the batch.
   Images and URLs stay out of the artifacts.
3. The workflow reconstructs the index twice offline from numerical
   receipts and compares the outputs before upload. The audit preserves
   previous measurements, checks and image history. Last-pass diagnostics
   stay attached to their original survey. Recovery updates the cumulative
   wall and building counts without charging a new adaptive pass.
4. Use the successful **recovery run ID** as `input_run` for **Adaptive
   regional facade survey**. For a fresh recovery use numeric `first=1`. Inspect `regional-street-fronts/queue.json` and run
   batch 1 on that same base and budget. Keep `regional-wall-measurements`
   and `regional-street-fronts` together. The recovery artifact includes
   `recovery.json` with source hashes, base revision and votes. Per-wall
   provenance also persists under `details.json` → `walls[id].recovery`.
   Ordinary adaptive campaigns and the read-only review remain separate.

PR validation runs a synthetic publication on the certified geometry in
a temporary directory. It cannot publish survey artifacts or access the
Mapillary credential. Historical source archives must still be available
when acquiring the original views. No remeasurement is needed for these
walls once the new base is in use.

## Scheduling coverage

Each owner in `queue.json` has an `opportunity` record with the previous
selection count, new measurements, open street targets and total fronts.
After rotation, the existing one-pass priority boost, clipped inventory
and empty-sector preferences, defer owners whose last pass selected no
photos. Keep them in the queue. Within each group, sort by decreasing

`min(previousNew, open) × open / fronts`

using exact fractions. Break ties by more open segments, then more total
targets, then ascending sector ID. Missing selection history is treated
as untested. Only eligible missing colors count toward the gap. Limited
colors remain eligible for corroboration. The score measures prior yield
weighted by remaining coverage, without predicting how many usable photos
will remain after history exclusion. Selection budgets stay fixed.

On the batch 23 base, the previous first group of twelve sectors recorded
81 additions on their last passes and had 2,875 open targets. The new first
group recorded 173 additions and has 2,093 open targets. Both figures refer
to past observations. Validate new gains on a live acquisition.

## Photo recovery and color confidence

Run 49960951475 added 19 street colors to run 49946492253. Of 47,538
street segments, 9,596 have measurements. The queue includes 37,941
missing colors and 7,898 limited colors. One measured wall without
confirmed frontage stays protected. There are 72 priorities at the
default budgets. Rebuild the queue after every run.

- Ordinary searches stop at 48 pages and depth four. A previously
  truncated inventory can use up to 96 pages by default and depth five.
  The explicit page limit is a hard cap for both. A sector with no
  previous gain tries both half-wall midpoints as well as the center.
  This changes preselection only. The full projection still has to pass.
- At a budget of two images only missing tints are targeted. Otherwise,
  start with pairs for missing segments, using up to half the budget and
  leaving room for a triple. Reuse those views to find triples for limited
  tints. On retries, try triples for missing segments too. Fill any spare
  capacity with more pairs. For dense inventories, retain the 16 evenly
  sampled candidates and up to 16 extra independent triples of adjacent
  captures in date and position order. This protects short bursts that
  uniform sampling might otherwise split. The download cap is unchanged.
- Only previous `checks.notSelected` outcomes still in the limited target
  set enter `search[owner].priority`. After history and visibility filters,
  build the ordinary selection first. If a priority triple is still
  available and missed, try a second allocation on the same inventory
  and initial pairs. Rank triples by additional priority walls per new
  frame before ordinary gain. Switch only for more priority walls with
  no drop in either predicted missing-wall pair count or total limited-wall
  triple count. Individual walls can change. Actual calibrated samples
  still decide every result.
- If priority triples remain uncovered, try exchanging one to three
  selected views for the same number of fresh views, including cameras
  in the initial pairs. Prefer groups completing more missed walls per
  incoming frame. Give distinct walls a turn before trying other groups
  for the same walls. Test up to 16 distinct additions per round, with
  at most three rounds. For each addition, score every equal-sized
  removal set. At 24 images this means at most 2,024 sets per addition.
  Keep the same pair and triple count floors at each step. A winning
  exchange must increase priority coverage. Rank eligible results by
  priority count, then missing-wall pairs, then total triples. Preserve
  deterministic group and image order on ties. Download only the final
  selection. The bounded search can miss a better combination.
- A check uses three new calibrated images, each at least two metres from
  the others, within 90 days of each other, on or after the latest dated
  original source. Consider all measured frames (up to 48). Prefer
  the latest eligible capture, then the strongest minimum clean sample
  count and the largest total sample count. Break ties by the oldest
  capture date in the triple and image IDs. Test color only once. Require
  high confidence
  from the existing estimator, a per-channel chromaticity range at most
  0.06, the same material, and at most 0.06 absolute channel drift in
  both normalized RGB and the final sRGB tint. Reject excess drift hidden
  by clipping a channel to 1.0. List affected historical wall IDs in
  `historicalClippingReview` in the plan and the review. Keep previously
  published observations intact.
- `observations.json` keeps the original walls unchanged. `colorChecks`
  records successful checks by wall ID with sample statistics, dates,
  image IDs and relative camera offsets. The index raises the confidence
  only, preserving the original tint and material. `evidence.json` reports
  the effective confidence and count of supporting check images. Checked
  walls are excluded from subsequent searches. `details.json` separates
  confirmed colors, sectors with no eligible selections and inconclusive
  attempts. Keep both published artifacts together.
- The older targeted revisit workflow tests four archived receipts on PRs
  using their pinned original plan digest. Only read-only replay can use
  `--offline-plan`. All non-code fields must still match. Live resumes
  require the identical plan including program hashes.

## Adaptive photo sampling

Only new adaptive samples use this path. Both sampler modules enter the
plan digest. Keep the historical survey code and receipts pinned. Do
not resume a partial run across versions.

1. Estimate white balance in sRGB on an eight-pixel grid. Require 200
   clean samples. Compare horizontal and vertical neighbors, keeping
   unclipped transitions with consistent sign across all channels.
   At least 64 edges must agree in aggregate. Refine with matching
   midtones only when they cover most of the frame across light levels.
   Limit gains to 0.92–1.08 and use identity for ambiguous frames.
2. Project the established wall grid above intervening buildings. Test
   finite camera-to-wall segments against ellipsoids for trunks, crowns
   and lamp posts from the sector and its neighbors. Use the observed
   canopy peak if available. LiDAR-only crowns supply no trunk location.
   Rectified opening patches and detection support use the same geometry.
   The inventory approximates opaque cores and can miss changes since
   acquisition. There is no vehicle or pedestrian classifier.
3. Reject clipped pixels, sky, vegetation, mixed 3×3 boundaries and
   darker bands supported by brighter samples of matching chromaticity.
   Require eight sites and 45% of all projected sites, including blocked
   sites in the denominator. Estimate relative exposure against the
   median of per-building medians across at least three visible wall
   segments. The independent-view and corroboration thresholds still apply.

For a manual stability check, run
`PYTHONPATH=pipeline python pipeline/adaptive_tests/check_photometry.py`.
It fetches the five checksum-pinned Commons thumbnails in the Ciudad Vieja
manifest. To run offline, add `--photos DIR` with those thumbnails named
by the manifest's `file` field. Each image receives two color casts at
two exposures. The error is the maximum absolute channel difference
between baseline correction and perturbed correction multiplied by the
known gain, each normalized to unit luminance. These five images helped
tune the estimator. The test measures sensitivity to known changes and
cannot establish absolute paint accuracy or live corroboration rates.

## Comparing samplers on the same photos

Each new adaptive scan runs the pre-normalization survey sampler
(`regional_mapillary.measure`, including its original gray-world correction)
and the adaptive sampler on the same decoded image, calibration and scene.
The control uses a camera copy because its panorama sweep changes heading.
It adds CPU work without additional downloads or neural passes. Only
adaptive results contribute colors, corroborations, openings, proposals
and future selection decisions. The comparison covers color measurement,
not the detector. Both estimators use the same downstream acceptance rules.
Each can retain different views or choose a different corroboration triple.

A plan-only run does not acquire photos. For a pilot on the current
default archive, choose `first=1`, `count=1`, verify the owner list,
then enable live acquisition on main. The comparison runs automatically.
The PR checks use synthetic images. Prior runs lack the raw images needed
to reconstruct rejected samples. A resume uses the sealed comparison in
each matching checkpoint. Collection validates the reports without photos.

Open the current pass in the `regional-street-fronts` artifact.

- In `comparison.csv`, filter `group` to `missing` for new measurements or
  `checks` for confirmations. Filter `priority` for the subset of previously
  missed checks. Every targeted wall has one row, including unobserved
  walls. Join `sector` and `wallId` to `index/<sector>.json` for geometry.
- Compare `legacyOnly` (lost acceptance) against `adaptiveOnly` (gained
  acceptance) in `outcome`. Inspect `legacy` and `adaptive` for each final
  decision before retries. The `published` column includes dense retries and second cameras.
  `both` and `neither` indicate agreement on acceptance. Agreement
  does not establish real paint accuracy. Inspect `legacyViews`,
  `adaptiveViews` and `sharedViews` before interpreting color differences.
- For adaptive losses, `poorReference` counts frames without a usable
  reference, `noGrid` counts recorded views without enough projected sites,
  `lowSupport` counts grids below eight sites or 45% after filtering, and
  `fewWalls` counts supported grids lost to insufficient exposure context.
  Site counts explain what was filtered on this wall. They can include
  multiple contributing causes per view. Zero retained samples and no
  projected grid are different cases.
- For individual views, open `comparison.json` and look up
  `sectors[sector].walls[wallId].views[imageId]`. The two method counts
  are usable samples, with zero for a missing measurement. `sites` holds
  the adaptive projected and filtered counts before the support decision.
  Omitted site counts are zero. `frames[imageId]` in the sector records
  adaptive balance and exposure status. The view list is sparse. It covers
  adaptive targets inside the sampling cone and range, control observations,
  and analyzed preselection candidates for limited walls. Omitted pairs
  contribute to neither method and are excluded from view counts.
- On shared observations only, `chromaDelta` is the largest absolute
  channel difference in unit-luminance chromaticity. `exposureDelta` is
  the absolute difference in relative luminance. CSV medians are per wall.
  Blank medians mean no shared observation. No pixel data is stored.
- `review.comparison` in `details.json` and the Actions summary counts
  outcomes per group and per recorded wall-image pair. `medianAbsoluteDelta`
  pools shared pairs across processed sectors. The summary is also in
  `comparison.json` with the plan and resulting index revisions. The
  priority subset overlaps checks and must not be added to the total.

## Selective resampling

After the ordinary adaptive pass, freeze the set of missing walls with
exactly one usable view. Skip previously measured walls, checks, walls
without a usable view and walls with multiple views, including those
rejected for color or camera spacing. Retain marginal frames in memory
until selection finishes, bounded by the sector photo limit. Release
them during the second pass. The scan adds no downloads or detector
passes. A recovered vote contributes color and material information
only. It supplies no opening candidates or neural masks.

1. Require an exposure reference from the ordinary pass. Keep the same
   decoded image, camera, geometry, gain and reference. Retry grids with
   at least eight projected sites that missed the support threshold by
   one or two sites. The threshold is the larger of eight and 45% of
   projected sites, rounded up.
2. Insert one midpoint per interval along both axes over the same wall
   extent. Recheck buildings, projection and street objects. The maximum
   is 15 × 15 sites per attempt. Collapse identical pixel centers. A
   blocked ray masks that center even if another ray is clear. Overlapping
   3 × 3 neighborhoods can still correlate adjacent measurements.
3. Stop with `lowResolution` when the unique centers do not outnumber the
   original projected sites. Otherwise reapply the same pixel, edge and
   shadow filters. Count blocked centers in the denominator. Require
   eight retained centers and 45% of all unique centers. Record
   `lowSupport` or `usable` once per attempted wall-image pair.
4. Scale dense support to the original projected count, rounding up
   with a minimum of eight. Combine the original vote with all usable
   retries once. Require distinct images, a camera baseline of at least
   two meters and the usual spread and trusted-color checks. Additionally
   reject any vote more than 0.06 from the median chromaticity in any
   channel and reject pre-clamp RGB drift above 0.06. Only a passing
   group enters the observation export.

In `regional-street-fronts/resampling.csv`, each row describes an attempt.
Join by sector, wallId and imageId. The `adaptive` and `afterRetry` columns
show the decisions before and after dense retries. The `transition` field
compares those two decisions. The `published` column also includes any
later second camera. Blank filter counts indicate insufficient resolution.
The paired comparison describes the initial selection. The final missing-wall
histogram, new segment count and index include both recovery stages.
`review.resampling.missing.gained` counts recovered walls once. The
`views` counts are individual attempts.

Sealed `resampling.json` schema 2 links to the comparison revision. It
records support counts and numerical color votes with relative camera
positions, excluding photos and URLs. Offline collection derives eligible
views again, checks the source IDs and counts, and recomputes the decision,
RGB, tint, confidence and material before publication. Resume requires a
matching plan. Keep the reports from each run to preserve this evidence.

### Reviewing archived gains

Run `PYTHONPATH=pipeline python pipeline/adaptive_tests/check_resampling_archive.py data/seed/comparison.json`
for offline eligibility. In the two original trials the selective rule
retains 22 of 104 attempts and covers all seven gains. This estimates work
avoided on those photos. Schema 1 lacks the color votes needed to apply
the additional gates offline.

| Input run | Batch | Eligible attempts | Earlier gains | Photos to review |
| --- | ---: | ---: | ---: | ---: |
| 49944692613 | 25 | 15 | 4 | 11 |
| 49946492253 | 24 | 7 | 3 | 8 |

For a separate live check, run **Review recovered facade colors** from
main with one `input_run` at a time. It fetches just the anchor and
attempted views for previously successful single-view recoveries. The
job summary and log show the same report as the downloadable
`facade-review-<input_run>` artifact. It contains `facade-review.md`
with the source run number and one result per wall. A result can be
the current decision, `changedSupport` for
a different sampling result or `changedVotes` for differing schema 2
votes. Missing photos fail the review before upload. A schema 1 match shows that the
current measurements pass with the same sample counts. It cannot establish
the original RGB or ground-truth paint color. Review never writes to the
index and its run ID cannot serve as the next survey base.

## Comparing allocation strategies

For owners with priority targets, read `tiles[].diagnostics.allocation`
in `observations.json`. The ordinary selection is `baseline`. The second
greedy selection is `preferred`. Its decision records `unavailable`,
`alreadyCovered`, `sameSelection`, or the first applicable score test
below. The two selections and all exchanges use one inventory.

Each exchange round records addition counts by group size and groups
equivalent outcomes by image, pair, triple and priority counts. No
candidate IDs or camera metadata are needed to replay the arithmetic.

| Decision | Meaning |
|---|---|
| `pairLoss` | Fewer missing walls with a sampled pair at least two metres apart. |
| `tripleLoss` | Fewer limited walls with a feasible triple. |
| `noPriorityGain` | Neither coverage count fell, but priority coverage did not increase. |
| `lowerRank` | Eligible, but another exchange scored higher. |
| `accepted` | One selection wins. Additional instances of the same score count as `tied` in the summary. |

`stop` distinguishes no usable priority triple, full estimated coverage,
no improving exchange in a round, and reaching the round limit. Resume
and publication check the score decisions, number of removal sets and
winning counts against the sector receipt.

Use `review.diagnostics.allocation.beforeExchange` and `afterExchange`
in `details.json` for the incremental comparison against the selector
from #174. Both refer to the same priority sectors and the same number of
images. The summary also counts decisions for each strategy. For actual
corroborations use `review.diagnostics.priority.confirmed`. The control
is never downloaded separately.

Run the offline comparison with
`python -m unittest discover -s pipeline/adaptive_tests -p test_exchange.py`.
The fixed seed covers 450 synthetic inventories and budgets from 3 to 48
images. The test enumerates support in the final selections independently
of the exchange implementation.

## Diagnosing lost coverage

Read `review.diagnostics` in `details.json` or the Actions job summary
for the current pass. Each sector stores its last results in
`observations.json` under `tiles[].diagnostics`. Untouched owners keep
their prior report. Older runs cannot provide missing rejection reasons
retroactively.

| Field | Unit and interpretation |
|---|---|
| `photos` | One outcome per unique inventory ID within a sector. History, location, context, heading and visibility filters come first. Visible images outside the selected set are `notSelected`. Downloads or cameras that fail are `skipped`. Analyzed frames contribute samples to missing walls, checks, both, or neither. |
| `photometry` | Frame and projected-site counts for the adaptive sampler, described below. |
| `skipped` | Breakdown of the skipped subset from each sector's existing `skipped` counters. Do not add these to the inventory count. |
| `missing` | One outcome per missing target. Distinguishes no samples, a single view, insufficient separation, color rejection and successful measurement. |
| `checks` | One outcome per limited target. Sector records map wall IDs to outcomes. The review counts outcomes across processed owners. |

For photometry, `balanced`, `neutralFallback` and `poorReference` sum
to analyzed frames. The last group is skipped for lack of a reference.
`fewWalls` is a subset of the first two groups with fewer than three
usable segments. Across target and exposure-reference walls,
`projected` counts sites on grids with at least eight in-frame points.
Each site contributes once to `obstructed`, `contaminated`, `mixedEdge`,
`shadow` or `retained`. Retained sites include those on walls that later
fail support or multi-view checks. Absent counters mean zero within a
photometry report.

When priority targets are present, compare `review.diagnostics.priority`
across the same batch. `planned` counts previous misses still eligible,
`available` counts those with a triple found during inventory search or
when scoring complete allocations. `baseline` and `selected` count
estimated coverage before prioritization and after exchanges.
`confirmed` counts actual successful checks
on the planned walls. Full 3-D sampling can find walls missed by estimated
visibility. Only the latter measurement can raise confidence.

For sectors with zero selections see the [complementary source audit](regional-photo-sources.md).

For a failed check, inspect available views and dates first. If fewer
than three samples reach a wall, use the heading and visibility estimates
to distinguish too few visible frames, date or spacing constraints,
unselected triples, failed downloads and insufficient projected samples.
`boundedSearch` means the dense inventory search could not establish a
triple. It cannot rule out other combinations. These are estimates and
do not establish physical occlusion. Actual measurements take priority.

With three or more samples, the first failed check identifies calibration,
dates, camera separation, evidence validity, chromaticity range, trusted
color, spread, material agreement or RGB/tint drift. `clippedRGB` flags
a difference hidden by saturation. Each wall receives one outcome even
if several tests could fail. Collection verifies counts against planned
targets, inventory, analyzed IDs and the accepted evidence.

Reproduce the PR sensitivity check without network access using
`PYTHONPATH=pipeline python pipeline/adaptive_tests/check_color_archive.py data/prior/observations.json`.
It evaluates each archived triple, then adds a same-day independent view
with eight samples and a red shift, then tests a separate scenario with
all three original views shifted. The red shift is 0.16 with green adjusted
to preserve luminance. Synthetic samples stay in memory. This measures
sensitivity to those perturbations, not accuracy or live survey yield.

## Evidence

Mapillary queries use the same projected owner bounds and 45 m margin as
the original survey. Inspect at most three pages per window. Split only a
saturated window, including a full last page without a cursor. Traverse
breadth first, retain parent IDs, count unresolved leaves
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
