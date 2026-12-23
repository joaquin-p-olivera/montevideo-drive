# Buceo aerial and street review

Open `index.html` locally to drag the divider or switch views. The two directories contain full 1920 × 1080 Chromium WebGPU frames and their camera, clock, weather, rendering and streaming records. The baseline is main at `89452d0`. The candidate uses `3643d14`, including the added park paving. These are software renders. They show the visual result, not expected hardware performance.

## Reproduce

Run `npm ci` and `npm run build:babylon` in `web` for each revision. Use the candidate's `tools/babylon/street_review.py` on both builds. The script needs Playwright, Chromium, Pillow and the dependencies used by `tools/babylon/migration.py`. For a fixed baseline, serve the original game bundle in place of the candidate's `public/babylon/game.js` while keeping the new camera definitions. Select the same sequence on each build.

```sh
views="roofs fork split pereyra batlle display drive sunset grido night more"
set --
for view in $views; do set -- "$@" --view "$view"; done
python tools/babylon/street_review.py /tmp/buceo-screens "$@"
python tools/babylon/street_review.py /tmp/buceo-screens --view approach --view bluff
python tools/babylon/street_review.py /tmp/buceo-screens --view donizetti --view espinosa
```

The first five cameras approximate the reported drone views using landmarks and road alignment. They are fixed across both builds. Use fresh browser contexts for the two additional pairs of street cameras, as shown above. The street views inspect one photographed display on Rivera, the road film under two sun angles, shop glass, a wet night and the More Buceo frontage and the Pereyra roundabout from street level. The camera runs with a fixed simulation clock and hidden HUD. No image retouching is applied.

## Desktop route

Serve the built public directory and open `play.html?test=1&route=rivera&quality=ultra&fps=30&weather=wet&hour=12`. Choose **Medir recorrido** and keep the viewport visible and unchanged. Download the JSON when the drive finishes. Use the same viewport, browser, renderer, options and power mode between runs. Compare three repeats. The first run may include cold caches.

The route uses 520 fixed 60 Hz physics ticks with the same turn as the Babylon lab. The display clock is capped independently. A slow frame extends the run. The export includes delivered frame intervals, time spent simulating and submitting, optional GPU timestamps, draw counts and sampled peaks of JS heap and resident sector data. Heap and sector counts are not total GPU memory. Unavailable GPU or heap samples remain null. The test bypasses save slots and leaves ordinary driving controls unchanged.

## Sidewalk investigation

![Existing sidewalk surfaces in blue, additional paving and narrow curb bands in yellow](sidewalks.png)

The existing exporter in `pipeline/demo_pipeline.py` subtracts materialized blocks from the union of the IM `cb_v_sig_aceras` and `cb_AceraRambla` layers. Four 80 × 80 m samples show that the gaps already exist in those WFS polygons. The pedestrian network is a separate line layer. The queried lines in these four samples lie on the road, so treating them as literal sidewalk positions would create sidewalks down the carriageway.

| Window centre (east, north in local metres) | IM sidewalk m² | After block clipping m² | Pedestrian axes on pavement / total m | New paved surfaces m² |
| --- | ---: | ---: | ---: | ---: |
| Upper Rambla (−65, −62) | 373 | 373 | 149 / 149 | 110 |
| Rambla fork (−311, −303) | 0 | 0 | 209 / 209 | 137 |
| Juana Pereyra (−266, −95) | 1,536 | 1,536 | 191 / 191 | 155 |
| Batlle y Ordóñez (−410, 15) | 67 | 67 | 290 / 290 | 614 |

The supplement uses the visible paths on the municipal orthophoto and the published road edges. It adds about 6,651 m² across the larger area including paths and narrow curb returns. No broad sidewalk was inferred on grass-only verges. Widths are estimates. The geometry is visual only. It does not change pedestrian routing or the collision grid.

Run `python pipeline/buceo_park_walks.py` with NumPy and Shapely 2.1+ to regenerate the centimetre-quantized mesh. Run `python pipeline/audit_buceo_walks.py` to query the IM WFS (or reuse the local cache), compare coverage and check the shipped geometry for overlap with the exported triangles. Keep this patch local to the Buceo export.

## Sidewalk height and Pereyra approach

The original sidewalk audit measured plan area. It missed a vertical problem. The 2 m terrain grid is recessed by 45 cm under roads. Interpolating the grid near the park could expose the buried back of a 15 cm curb. A separate shoulder now rises to within 2 cm of the supplementary slab at its inner edge and fades back into the terrain over 2.2 m. These are model targets, not surveyed curb heights. The check samples the actual ground and road meshes without editing their height or collision arrays.

The WFS polygon on the landward side includes the grassy incline. A material split follows a roughly two-metre paved strip, preserving the original elevation on both sides of the cut. The two additional street views follow the southwest entrance to the roundabout and its eastbound exit. The IM orthophoto and the March 2025 reference supplied by the player inform the pink paving, black and white stones, grass and yield sign. No Street View pixels are included. The former short median is replaced visually with a grass splitter over the existing road. It is separate from the sidewalk area and overlap audit. Routing and collisions do not yet account for the full splitter. The exact alignment, colours and dimensions are approximate.

## Parking and clearance

The live Babylon client used to accept 539 of 774 candidates. A nearest-segment check found 80 on Rivera, 8 on Solano López and 28 on Batlle y Ordóñez. The new game rule clears those three avenues and retains 153 parked cars district-wide. Moving traffic and the player's car are independent. The taxi pickup planner receives the same accepted positions as rendering and collision detection.

Use explicit lane counts when available. Where absent, treat signed one-way carriageways up to 8.6 m wide as candidates for a single row on the right. For unresolved narrow streets without a two-way flag, limit parking to one consistent physical side without changing legal directions. The rules require 9 m centre spacing on restricted segments and sample a 3.1 m strip of road beside each car. These are game settings, not a survey of parking regulations.

Run `node tools/babylon/curb-parking.test.mjs` from `web`. The test identifies the nearest street independently for each vehicle, then checks the occupied one-way segments in the current export. It follows a line 55 cm left of the axis, sampling every 25 cm or less between the junction approaches. Each sedan and van pose checks six points on the asphalt and the full oriented body against parked vehicles. Moving traffic is excluded. Both passed all 15,040 sampled poses across 35 segments. This test does not exercise junction turns or unverified directions. Compare the two 6 m street views, Donizetti and Juan M. Espinosa.

## Geographic and visual sources

© Intendencia de Montevideo, municipal geometry, roof heights and orthophotography. Roads © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Open-space boundaries and paths are visual tracings in the Buceo frame. Lawn colour, wear, roof membrane seams and local light shielding are approximations. The classification does not alter the road surface, navigation or collision geometry.

The middle display on Rivera adapts [sirgabouy's Mapillary photograph](https://www.mapillary.com/app/?pKey=1632134304603562) of 21 March 2026. Cropped, rectified, resampled and brightened. The photograph and its adaptation are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The other bays retain illustrated stock.

## Paired counters

Run `python audit.py` with Pillow in this directory. The geographic network counters, simulation clock, camera, time, weather, backend, moving population, facade inventory and reflection settings match across each pair. The audit requires exactly one additional reviewed sign at Pereyra and 539 → 153 parked cars. The general-purpose street comparison also requires byte-for-byte equality of resident tile **counts**. This review changes the number of render batches inside the same geographic sectors by adding park paving, splitting roof caps and extending the glass selection. The audit reports those differences separately. Positive deltas mean more resources. The sector counter excludes texture memory, including the new shared 1100 × 1000 RGBA survey field (4.4 MB before mipmaps).

| Before | After | Loaded sectors | Δ resident tiles | Δ sector bytes | Δ textures | Δ drawn indices |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [roofs](before/roofs.jpg) | [Full size](after/roofs.jpg) | 23 | +19 | +494334 | +1 | -378921 |
| [fork](before/fork.jpg) | [Full size](after/fork.jpg) | 18 | +21 | +1158082 | +1 | -22887 |
| [split](before/split.jpg) | [Full size](after/split.jpg) | 13 | +22 | +1038198 | +1 | +27063 |
| [pereyra](before/pereyra.jpg) | [Full size](after/pereyra.jpg) | 17 | +25 | +1686804 | +1 | -67416 |
| [batlle](before/batlle.jpg) | [Full size](after/batlle.jpg) | 24 | +17 | +1330836 | +1 | -392055 |
| [display](before/display.jpg) | [Full size](after/display.jpg) | 26 | +19 | +665282 | +1 | -641001 |
| [drive](before/drive.jpg) | [Full size](after/drive.jpg) | 26 | +19 | +665282 | +1 | -785580 |
| [sunset](before/sunset.jpg) | [Full size](after/sunset.jpg) | 26 | +19 | +665282 | +1 | -785580 |
| [grido](before/grido.jpg) | [Full size](after/grido.jpg) | 26 | +19 | +665282 | +1 | -766890 |
| [night](before/night.jpg) | [Full size](after/night.jpg) | 23 | +24 | +757136 | +1 | -679368 |
| [more](before/more.jpg) | [Full size](after/more.jpg) | 23 | +22 | +571038 | +1 | -420930 |
| [approach](before/approach.jpg) | [Full size](after/approach.jpg) | 18 | +24 | +1532458 | +1 | +25899 |
| [bluff](before/bluff.jpg) | [Full size](after/bluff.jpg) | 18 | +26 | +1644660 | +1 | -72681 |
| [donizetti](before/donizetti.jpg) | [Full size](after/donizetti.jpg) | 26 | +19 | +1409772 | +1 | -908646 |
| [espinosa](before/espinosa.jpg) | [Full size](after/espinosa.jpg) | 25 | +23 | +1201756 | +1 | -404025 |
