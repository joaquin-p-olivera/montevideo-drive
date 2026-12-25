# Buceo driving review

The opt-in [Volume profile](../volume/README.md) uses the same city, collision shapes, traffic, on-foot models and driving camera as the previous build. Use `play.html?rivera=volume&quality=ultra&vehicle=gt&fps=30&hour=16` to drive. The regular game keeps its existing profile.

## What to look for

| Area | Change | Limit |
| --- | --- | --- |
| Street elevations | Sloped canopies, projecting balcony bases, darker soffits and rail returns on selected lower bays | Built on existing survey strips. The projections are estimates. |
| Apartments | Recessed room backs, curtains, furniture silhouettes, physical frames and selective warm window lighting | The viewing angle separates the foreground from the room. These are shallow sets. |
| Indirect daylight | Two bounded diffuse transfers in the street light field, sampled by pavement and walls | Static geometry, updated by quarter hour. Use `&indirect=single` to remove the extra transfers. |
| Sunlight | Two stabilized 1536 px WebGPU cascades to 108 m with 14% blending | The two passes can increase submission cost. Use `&shadow=single` for the 2560 px reference. Unsupported engines use one map. |
| Visibility | Increase the Ultra detail radius from 218 to 234 m and hold visible tiles for an additional 12 m. Shade lower floors and window returns in the far tier. | More sector memory is expected. Objects can still switch tiers. |
| Traffic and parking | Prioritize the closest eligible bodies, retaining a 2 m preference for existing detail. Add tinted glazing, seats, headrests, dashboards and tyre shading. | Three near bodies per eligible type in each moving or parked pool. Cabins are unoccupied. |
| Night | Dip headlights, reduce output when aimed into a nearby building and balance signs, luminaires, exposure and bloom | The coarse height grid cannot resolve narrow posts or passing vehicles. |
| Pacing | A fixed 520-tick automatic drive reports delivered intervals, slowest 1% FPS, consecutive missed deadlines, frames over 50 and 100 ms and route samples. | Browser timing includes submission and scheduling. GPU time requires timestamp support. |

## Mac check

Open `play.html?test=1&renderer=webgpu&rivera=volume&route=rivera&benchmark=1080&vehicle=gt&hour=16` in a visible tab. The run starts automatically after loading. Leave the window size unchanged, then save the JSON. Repeat with `&shadow=single` and with `&indirect=single` separately. Check the backend and shadow map count in the initial snapshot. The test locks 1920 × 1080, Ultra, 100 cars, 200 pedestrians, a 30 FPS cap and no adaptive scaling. Normal saved preferences are isolated from test mode.

The reference frame budget is 33.33 ms. Check p95 and p99 alongside the longest run of frames over budget (1 ms tolerance). The 1% low is 1000 divided by the mean duration of the slowest 1% of intervals. Compare several runs on the same machine with the same power and browser settings.

## Reproduction

Use the scripts from the review branch with the built public folder of each revision. Run from `web` with Playwright, Chromium, Pillow and FFmpeg installed. Keep the output root outside the checkout.

```sh
export CHROMIUM=/usr/bin/chromium PYTHONPATH=tools:tools/babylon
# Build the reference application first, then the updated one.
# Set SIDE=b for the reference and SIDE=a for the candidate.
python tools/babylon/continuity_review.py "$ROOT/$SIDE-motion" motion
python tools/babylon/continuity_review.py "$ROOT/$SIDE-stills" stills
# Run once both sides are present.
python tools/babylon/continuity_compare.py "$ROOT" ../docs/buceo/rivera-trial/continuity
```

## Attribution

Geography © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Rivera display by [sirgabouy](https://www.mapillary.com/app/?pKey=1632134304603562) and [Verdi](https://www.mapillary.com/app/?pKey=948623405680440) [facade](https://www.mapillary.com/app/?pKey=815500779350938) adaptations from Mapillary, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See the [source and crop notes](../../../../web/public/textures/rivera/CREDITS.md), [street and vehicle credits](../streetlife/README.md#attribution), [Volume materials](../volume/README.md#attribution) and [character assets](../../../../web/public/models/buceo/PEOPLE.md). The street references supplied for Pereyra were used for visual inspection only.
