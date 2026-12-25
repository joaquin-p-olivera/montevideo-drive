# Buceo in three lighting conditions

[Daylight](day.mp4) · [After rain](wet.mp4) · [Night](night.mp4)

Both columns use the playable Babylon client in Volume, WebGPU Ultra, with the GT and the 30 FPS setting. The left column is [the pedestrian revision](https://github.com/joaquin-p-olivera/montevideo-drive/commit/f4365301c08df5cae82e8ea8292f206443878ceb). The right is [the lighting revision](https://github.com/joaquin-p-olivera/montevideo-drive/commit/e6bbc705cd39b3802fc3c4d99d5c0f075309d036). Select any full frame to inspect it at 1920 × 1080. The three H.264 videos use a two-second wipe between stills with a one-second hold at either end. Each reel is 16 seconds at 1280 × 720. The GIFs are reduced previews.

| View | Before | After |
| --- | --- | --- |
| Rivera · day | [Before](before/rivera-day.jpg) | [After](after/rivera-day.jpg) |
| Verdi · day | [Before](before/verdi-day.jpg) | [After](after/verdi-day.jpg) |
| Pereyra · day | [Before](before/pereyra-day.jpg) | [After](after/pereyra-day.jpg) |
| Roofs · day | [Before](before/roofs-day.jpg) | [After](after/roofs-day.jpg) |
| Rivera · wet | [Before](before/rivera-wet.jpg) | [After](after/rivera-wet.jpg) |
| Verdi · wet | [Before](before/verdi-wet.jpg) | [After](after/verdi-wet.jpg) |
| Pereyra · wet | [Before](before/pereyra-wet.jpg) | [After](after/pereyra-wet.jpg) |
| Roofs · wet | [Before](before/roofs-wet.jpg) | [After](after/roofs-wet.jpg) |
| Rivera · night | [Before](before/rivera-night.jpg) | [After](after/rivera-night.jpg) |
| Verdi · night | [Before](before/verdi-night.jpg) | [After](after/verdi-night.jpg) |
| Pereyra · night | [Before](before/pereyra-night.jpg) | [After](after/pereyra-night.jpg) |
| Roofs · night | [Before](before/roofs-night.jpg) | [After](after/roofs-night.jpg) |

## Integrated daylight check

These 1920 × 1080 captures include the Pereyra and street-front updates from #315 and #344. They use the same four daylight cameras on [the synchronized branch](https://github.com/joaquin-p-olivera/montevideo-drive/commit/60fafa573c326d88b920d525e2ed7694cf40439d).

[Rivera](integrated/rivera-day.jpg) · [Verdi](integrated/verdi-day.jpg) · [Juana Pereyra](integrated/pereyra-day.jpg) · [Rooftops](integrated/roofs-day.jpg)

The integrated build used the JavaScript traffic fallback. The paired shots above intentionally keep the original street survey on both sides. The canopy in front of the first upper window on Verdi still obscures part of that window.

## What to inspect

- **Rivera and Solano López.** Follow the line across the pavement in front of the shops. The infill now meets the surveyed inside edge. Only the visual copy changes. Check the wall feet and car contact in daylight and the pools of light at night.
- **Verdi.** Compare the plaster above the windows, the lower crowns and the road between the tyre tracks. Fine relief uses the existing concrete scan. The broad stains and differences between repair batches are illustrative.
- **Juana Pereyra.** Compare the distant towers, light through the trees and the median in the coastal haze.
- **Rooftops.** Compare the membrane courses, brightness of the party walls and shade beyond the local sun map.

## Scope and cost

The eight-direction diffuse field reads wall colours and roof heights at two-metre intervals. It updates on a quarter-hour change and reuses the street lightmap. It approximates a single bounce. It cannot resolve a moving occluder or light through a window. The near field still uses directional shadows and SSAO. Voxel IBL shadows would add voxelization and screen-space tracing. Reflective shadow maps would add another geometry pass. Neither alternative was benchmarked here.

The Volume street fleet switches to detailed sedan, SUV and hatchback bodies inside 31 m and retains them to 36 m. The previous band was 24–29 m. The limit is still three detailed vehicles per model per fleet, with independent moving and parked fleets. The contact pads follow the wheelbase. The test in `volume-streets.test.mjs` exercises the thresholds and cap.

Across the twelve pairs, the counts of allocated meshes, textures, active tiles and loaded sectors matched. The largest increase in reported resident geometry was 392 bytes. These counters omit shader cost and CPU arrays. None of the fixed views activated the detailed civilian sedan, SUV or hatchback batches. Use the fleet regression test to check the thresholds and a moving street run for GPU timing.

The SSAO kernel drops from 16 to 12 samples and the bilateral filter from 10 to 8. The change also adds facade texture reads and a larger CPU-side distance table. The [day](day.json), [wet](wet.json) and [night](night.json) reports include per-camera engine counters. The mean absolute channel difference is a check for accidental duplicate frames. It is not a quality score. The Chromium software adapter cannot validate 30 FPS on a Mac. Run the same route with the target hardware before changing the default profile.

## Reproduction

Use Node, Chromium with WebGPU, Playwright for Python, Pillow, FFmpeg, FFprobe and the DejaVu Sans fonts. From `web`, keep a copy of the two review scripts and their Python dependencies on the lighting revision. Build the baseline first, run the capture script against its public directory, then rebuild on the lighting revision. The capture harness imports the local `migration.py` and `street_review.py`. Copy the capture script into the baseline's tools/babylon directory before running it there.

```sh
export CHROMIUM=/usr/bin/chromium
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
npm run build:babylon
python tools/babylon/district_light_review.py /tmp/buceo-light/before

# On the lighting revision, from its web directory
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
npm run build:babylon
python tools/babylon/district_light_review.py /tmp/buceo-light/after
python tools/babylon/district_light_reels.py /tmp/buceo-light

# On the synchronized branch
npm run build
python tools/babylon/district_light_review.py /tmp/buceo-light/integrated --daylight-only
```

## Attribution

Geography © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Rivera by sirgabouy](https://www.mapillary.com/app/?pKey=1632134304603562) and the [Verdi sources and adaptations](../../../../web/public/textures/rivera/CREDITS.md) are used under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [materials](../../../../web/public/textures/CREDITS.md), [pedestrians](../../../../web/public/models/buceo/PEOPLE.md) and [scene credits](../streetlife/README.md#attribution).
