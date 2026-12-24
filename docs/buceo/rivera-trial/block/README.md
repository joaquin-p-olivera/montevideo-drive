# Rivera through the turn

[Compare the frames](index.html) or watch the [split](split.mp4), [base](before.mp4) and [block](after.mp4) recordings. Open the HTML locally with the adjacent folders and videos intact. Choose **Recorrido** for a synchronized scrubber. The base is on the left. The five still pairs are 1920 × 1080. Each video contains 41 original 1280 × 720 images sampled at 6 Hz. The split view crops the inner edges of the two views at the centre line and keeps the original scale. There is no interpolation.

## Scope

This is a combined trial from the regular chase camera. The control uses the default profile at 96f7199. The candidate uses 78d7be9 with `rivera=block`. This includes the [Studio vehicle, daylight and sky](../README.md) and [recessed stores](../frontage/), so use the earlier isolated comparisons to attribute changes. The switch leaves the default profile, collision hull, population, sector selection and traffic rules intact. Shared lighting and material changes apply throughout this session. The surveyed corner work is local.

- The diagonal shop entrance connects both faces of building 879. The other corners get More Buceo balcony edges, pharmacy canopy returns, Diamantis shop framing and grille details above the mural. Solano López also gets additional bay and store details along the exit.
- The wear field follows the municipal curb mesh and surveyed tree bases over a 128 × 96 m footprint. The R8 mip chain takes about 4 MiB on the GPU. Patch seams, road stains, drains and the extent of curb paint are illustrative.
- Existing CC0 scans supply concrete grain, masonry and plaster variation. The bounce calculation takes two additional samples of the street light field on selected walls. Leaf normals and colour vary over each crown without expanding its geometry.
- Building locations come from the existing Buceo survey. Visual references include [Mapillary 1394730875792148](https://www.mapillary.com/app/?pKey=1394730875792148), [1632134304603562](https://www.mapillary.com/app/?pKey=1632134304603562), [1250491820011044](https://www.mapillary.com/app/?pKey=1250491820011044) and owner-supplied March 2025 street views. The doorway angle, divisions and stock are estimates. No pixels from the owner-supplied street views are used as textures.

## Reproduce

Build and serve the game as described in the [parent review](../README.md). Use the following paths on the branch build.

- Drive with `play.html?rivera=block&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`.
- Measure both profiles with `play.html?test=1&route=rivera&pair=block&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`. Select **Comparar las dos versiones** once and keep the window visible at constant size. The JSON retains the historical `studio` key for the candidate. Check `studio.initial.graphics.riveraBlock` and `frontage`. Both must be true. The benchmark covers 520 ticks, including the 400 ticks sampled in the clips.

For captures, install Playwright, Pillow, Chromium and FFmpeg with libx264 and drawtext. Run from a built `web` directory using the same code for both profiles to repeat the experiment.

```sh
export CHROMIUM=/usr/bin/chromium
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
dir=$(mktemp -d)
python tools/babylon/block_review.py "$dir/staticA" stills
python tools/babylon/block_review.py "$dir/staticB" stills --block
python tools/babylon/block_review.py "$dir/rideA" motion
python tools/babylon/block_review.py "$dir/rideB" motion --block
python tools/babylon/block_review.py "$dir" compare
```

The [audit](audit.json) checks vehicle state, clock, population, sector loading, resolution, backend, active reflections and input settings at each pair. A screenshot also fails if the lower third is unexpectedly dark, even when the sky was rendered. The capture runner treats WebGPU validation warnings as errors. Image differences indicate change, not quality. SwiftShader does not measure the target hardware.

## Results

All 46 pairs matched the route state and loaded sector counters. The 41 dry route samples covered 80.67 m with 100 traffic vehicles and 200 pedestrians. Median paired growth in submitted indices was 24.6%. Median resident sector geometry increased from 97,779,554 to 99,211,526 bytes. Those counters exclude the vehicle, texture allocations and render targets. The GT alone goes from 75,648 to 188,907 triangles.

| View | Base indices | Trial indices | Change |
| --- | ---: | ---: | ---: |
| Approach | 4,779,837 | 6,052,092 | +26.6% |
| Turn | 4,749,534 | 5,927,769 | +24.8% |
| Evening | 3,642,543 | 4,444,659 | +22.0% |
| Night | 4,968,795 | 6,243,906 | +25.7% |
| Wet | 6,106,506 | 7,851,252 | +28.6% |

Use position 17 to inspect the diagonal storefront and position 35 to inspect the asphalt and sidewalk after the turn. Laika and the grocery display are legible sooner. The materials change more than the distant silhouette. The tower lobby, pedestrians, night interiors and shops farther down the street still look generic. The added geometry warrants a hardware comparison before any default change.

## Credits for stills and clips

Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Cropped and rectified display from [sirgabouy on Mapillary](https://www.mapillary.com/app/?pKey=1632134304603562), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [CarConcept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) adapted from Eric Chadwick / Darmstadt Graphics Group GmbH, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Blouberg Sunrise 2 and material scans from Poly Haven, CC0. See [texture credits](../../../../web/public/textures/rivera/CREDITS.md).
