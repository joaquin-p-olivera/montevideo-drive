# Regional facade completion

Run **Regional facade completion** on main with a certified world backup,
its revision and a recovery run that published the matching
`regional-street-fronts` artifact. The default survey is
[50851294792](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50851294792).
The workflow builds twice, compares the files byte for byte, checks every
sector, scores masked buildings and exports two sample sectors at both LODs.
The artifact is `regional-facade-completion`. Neither step modifies the
certified world, the photo queue, observation confidence or web assets.

See [neighborhood architecture](regional-neighborhoods.md) for the optional local details, spatial lookup and matched preview comparison.

## Inspect complementary sources

Enable `live_sources` to create a separate `regional-source-review` artifact.
Supply a previous review run in `resume` to reuse completed probes for the
same gap revision. Pull requests use simulated provider responses.

```sh
export PYTHONPATH=pipeline
python pipeline/regional_completion_sources.py --seed data/seed --out data/catalog
```

The seed must contain the sealed `gaps.json` and `index/index.json`. Every
owner marked `reviewSources` is checked in groups of up to twelve. Each
provider handles one request at a time with a one-second delay. Searches
cover the owner square plus 45 m and retain at most one 50-item page.
The projected bounds filter removes points outside the search area.
The pipeline writes `catalog.json` after each probe. Rerun with the same
output to fill missing or unavailable probes. A fresh folder starts a new
snapshot. An unavailable probe is retried once automatically after a pause.

Inspect `summary.json` for unique provider IDs across overlapping search
areas and `review.csv` for each sector, reference, license hint and heading
tag. Check status before interpreting empty results. An unavailable response
is inconclusive and a capped page is a lower bound. No imagery is downloaded.
Follow the [review rules](regional-photo-sources.md) before any reuse.
A public location, orientation tag or license label alone cannot establish
current appearance, rights, calibration or visibility.

The December 21, 2026 review of 26 flagged sectors found 232 Commons JPEG
matches in 16 sectors, representing 217 distinct page IDs. Two had heading
tags. Sector `x-13_y-8` reached the cap. Panoramax returned zero points.
All 52 probes eventually responded. No new measurements were inferred.

## Rebuild and inspect estimates

Use a fresh destination and the dependencies from the photo-inputs action.

```sh
export PYTHONPATH=pipeline
python pipeline/regional_completion.py --index data/seed/index --out data/completion
python pipeline/regional_completion_check.py --index data/seed/index --estimates data/completion
python pipeline/regional_fronts_preview.py --world data/world --revision "$REVISION" \
  --index data/seed/index --estimates data/completion --tile x-24_y1 --tile x-20_y-4 --out data/preview
python -m unittest discover -s pipeline/completion_tests
```

Each owner file contains only missing wall IDs. The manifest binds its
digests to the world, front index and observation revisions. Regenerate
after any survey update. Newly measured walls leave the layer automatically.
Without `--estimates` the existing preview uses its original defaults.

1. Pick one measured wall per building by confidence, width and stable ID.
   Reuse its appearance for other missing fronts on that building first.
2. Otherwise search from the longest front midpoint for at least three
   measured buildings in the same height class within 120 m, then 320 m.
   Rank up to nine by confidence, distance, height and front width. Only
   observed walls can vote. Store their IDs for provenance.
3. A finish needs three votes and two thirds of the weight to override
   plaster. Blend the weighted channel medians (75%) with a deterministic
   local swatch (25%) using the chosen finish where available. Without
   enough buildings use the existing seeded palette.
4. Fit bays, openings and floor heights to the supported panels using
   house, block or tower proportions. Joined panels share a conservative
   eave. Preserve candidate openings and the preview's single inferred
   entrance policy. Layouts and appearance remain procedural.

The default snapshot has 47,538 indexed street segments in 300 sectors.
The 10,395 measured tints remain unchanged. The 37,143 estimates include
6,642 from the same building, 23,018 from nearby buildings, 7,189 from the
wider radius and 294 from the palette. Of 23,672 buildings with indexed
fronts, 17,603 have no measured tint. Unsupported surfaces remain outside
this workflow.

For each of 6,069 sampled buildings the check hides all its measurements
and compares one representative wall against the prediction. Mean absolute
sRGB channel error on a 0–255 scale was 36.359 versus 37.873 with the
palette. Material agreement was 5,212 versus 5,213. Plaster dominates the
sample. These diagnostics informed the material agreement threshold.
They measure consistency with photo estimates in surveyed areas. Buildings
may share a camera and no independent ground truth is available for blank
areas. Window positions and local architectural details are approximations.
