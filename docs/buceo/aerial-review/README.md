# Buceo aerial and street review

Open `index.html` locally to drag the divider or switch views. The two directories contain full 1920 × 1080 Chromium WebGPU frames and their camera, clock, weather, rendering and streaming records. The baseline is main at `89452d0`. The candidate uses `fde8f77`, including the separation of parks from the dune material. These are software renders. They show the visual result, not expected hardware performance.

## Reproduce

Run `npm ci` and `npm run build:babylon` in `web` for each revision. Use the candidate's `tools/babylon/street_review.py` on both builds. The script needs Playwright, Chromium, Pillow and the dependencies used by `tools/babylon/migration.py`. For a fixed baseline, serve the original game bundle in place of the candidate's `public/babylon/game.js` while keeping the new camera definitions. Select the same sequence on each build.

```sh
views="roofs fork split pereyra batlle display drive sunset grido night more"
set --
for view in $views; do set -- "$@" --view "$view"; done
python tools/babylon/street_review.py /tmp/buceo-screens "$@"
```

The first five cameras approximate the reported drone views using landmarks and road alignment. They are fixed across both builds. The remaining views inspect one photographed display on Rivera, the road film under two sun angles, shop glass, a wet night and the More Buceo frontage. The camera runs with a fixed simulation clock and hidden HUD. No image retouching is applied.

## Desktop route

Serve the built public directory and open `play.html?test=1&route=rivera&quality=ultra&fps=30&weather=wet&hour=12`. Choose **Medir recorrido** and keep the viewport visible and unchanged. Download the JSON when the drive finishes. Use the same viewport, browser, renderer, options and power mode between runs. Compare three repeats. The first run may include cold caches.

The route uses 520 fixed 60 Hz physics ticks with the same turn as the Babylon lab. The display clock is capped independently. A slow frame extends the run. The export includes delivered frame intervals, time spent simulating and submitting, optional GPU timestamps, draw counts and sampled peaks of JS heap and resident sector data. Heap and sector counts are not total GPU memory. Unavailable GPU or heap samples remain null. The test bypasses save slots and leaves ordinary driving controls unchanged.

## Geographic and visual sources

© Intendencia de Montevideo, municipal geometry, roof heights and orthophotography. Roads © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Open-space boundaries and paths are visual tracings in the Buceo frame. Lawn colour, wear, roof membrane seams and local light shielding are approximations. The classification does not alter the road surface, navigation or collision geometry.

The middle display on Rivera adapts [sirgabouy's Mapillary photograph](https://www.mapillary.com/app/?pKey=1632134304603562) of 21 March 2026. Cropped, rectified, resampled and brightened. The photograph and its adaptation are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The other bays retain illustrated stock.

## Paired counters

Run `python audit.py` with Pillow in this directory. The geographic network counters, simulation clock, camera, time, weather, backend, population, facade inventory and reflection settings match across each pair. The general-purpose street comparison also requires byte-for-byte equality of resident tile **counts**. This review changes the number of render batches inside the same geographic sectors by splitting roof caps and extending the glass selection. The audit reports those differences separately. Positive deltas mean more resources. The sector counter excludes texture memory, including the new shared 1100 × 1000 RGBA survey field (4.4 MB before mipmaps).

| Before | After | Loaded sectors | Δ resident tiles | Δ sector bytes | Δ textures | Δ drawn indices |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [roofs](before/roofs.jpg) | [Full size](after/roofs.jpg) | 23 | +19 | +614 | +1 | -4554 |
| [fork](before/fork.jpg) | [Full size](after/fork.jpg) | 18 | +16 | +52958 | +1 | -1029 |
| [split](before/split.jpg) | [Full size](after/split.jpg) | 13 | +5 | -2476 | +1 | -1956 |
| [pereyra](before/pereyra.jpg) | [Full size](after/pereyra.jpg) | 17 | +6 | -37098 | +1 | +2250 |
| [batlle](before/batlle.jpg) | [Full size](after/batlle.jpg) | 24 | +3 | -83758 | +1 | +0 |
| [display](before/display.jpg) | [Full size](after/display.jpg) | 26 | +18 | +29936 | +1 | +4692 |
| [drive](before/drive.jpg) | [Full size](after/drive.jpg) | 26 | +18 | +29936 | +1 | +9420 |
| [sunset](before/sunset.jpg) | [Full size](after/sunset.jpg) | 26 | +18 | +29936 | +1 | +9420 |
| [grido](before/grido.jpg) | [Full size](after/grido.jpg) | 26 | +18 | +29936 | +1 | +6597 |
| [night](before/night.jpg) | [Full size](after/night.jpg) | 23 | +23 | +77700 | +1 | +6162 |
| [more](before/more.jpg) | [Full size](after/more.jpg) | 23 | +22 | +52652 | +1 | +4230 |
