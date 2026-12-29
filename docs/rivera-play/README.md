# Rivera in regular Play

## Diamantis · three towers

Compare the partial balcony strip on `56f63b81` with the three residential towers on `a8eaedff`. The first pair repeats the original street camera. The other views check the returns, back walls and upper setbacks. The existing commercial podium stays in place.

| Camera | Before | After |
| --- | --- | --- |
| Original corner | [1080p](diamantis/before/corner.jpg) | [1080p](diamantis/after/corner.jpg) |
| Avenue | [1080p](diamantis/before/avenue.jpg) | [1080p](diamantis/after/avenue.jpg) |
| Eastern approach | [1080p](diamantis/before/east.jpg) | [1080p](diamantis/after/east.jpg) |
| Rear | [1080p](diamantis/before/rear.jpg) | [1080p](diamantis/after/rear.jpg) |

The three footprints follow municipal buildings 725, 606 and 568. Each has its own outline at three heights. The [balcony divisions, glazing and setbacks](../../web/public/textures/rivera/CREDITS.md#architectural-glazing) are artistic estimates. The project also uses [fictional shops](../art/technical/rivera/README.md) such as El Ceibo on Solano López. Building 879 identifies a mesh in the district data.

Build each revision as below. Run the following command from `web` using the capture tools from `a8eaedff` for both builds and a separate output directory for each. The [camera and layer counts](diamantis/capture.json) measure the architecture selected at each position. The triangle counts include repeated floors and exclude the rest of the district.

```sh
CHROMIUM=/usr/bin/chromium python tools/babylon/play_showcase.py /tmp/diamantis/after --diamantis
```

## Earlier Showcase integration

The following five pairs and two clips predate the three-tower revision.

Compare the first revision after #517 (`473c4630`) with the renderer at `ec37aa02`. Both run the same WebGPU Play entry point. The baseline already has the Solano kit, including the café. No Rivera study, custom storefront switch or separate avatar is selected.

| View | Before | After |
| --- | --- | --- |
| GT approach | [1080p](before/drive.jpg) | [1080p](after/drive.jpg) |
| Café glass | [1080p](before/walk.jpg) | [1080p](after/walk.jpg) |
| Diamantis | [1080p](before/tower.jpg) | [1080p](after/tower.jpg) |
| Corner sightline | [1080p](before/corner.jpg) | [1080p](after/corner.jpg) |
| Café at 21:30 | [1080p](before/night.jpg) | [1080p](after/night.jpg) |

## Motion

[GT turn](drive.mp4) · [Sidewalk](walk.mp4)

The first two seconds show the baseline. The next two show the change. The last four show synchronized center crops at half speed. Each pass uses twelve native 1280×720 images at ten simulation ticks per sample. Frames are repeated at 24 fps for playback. No interpolation or retouching was applied. The sidewalk camera follows the same 5.4 m path at eye height in both builds. The driving camera follows simulated steering and acceleration from tick 110 to 220.

## Repeating the review

Build each revision with the web dependencies and district assets available. Use the same capture tools from this PR for both builds, including the added Play mode in `solano_capture.py`. Run from the corresponding web directory with Playwright and Chromium installed.

```sh
npm run build:babylon
CHROMIUM=/usr/bin/chromium python tools/babylon/play_showcase.py /tmp/rivera-play/after
```

Use a separate output directory for the baseline. The harness requests Ultra, GT, clear weather, fixed exposure, 16:00 and a 30 fps cap. Test mode controls time and hides the HUD. Compare the JSON sidecars for camera coordinates, simulation tick, internal size, WebGPU status, shadow maps and sector errors. The clips are sampled on SwiftShader and do not establish real-time frame rate or memory usage on a Mac.

Map data © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Adapted storefront imagery © [sirgabouy / Mapillary](https://www.mapillary.com/app/?pKey=1632134304603562), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [Play credits](../../web/public/play.html) for vehicle and other attributions.

[Matched camera and rendering data](capture.json) records all 29 sample pairs. Sector counts and shadow map counts are ordered before, then after. The architecture, tree and reflection counters describe the candidate.
