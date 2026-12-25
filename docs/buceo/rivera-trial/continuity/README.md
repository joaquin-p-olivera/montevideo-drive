# Buceo driving review

The opt-in [Volume profile](../volume/README.md) uses the same city, collision shapes, traffic, on-foot models and driving camera as the previous build. Use `play.html?rivera=volume&quality=ultra&vehicle=gt&fps=30&hour=16` to drive. The regular game keeps its existing profile.

## Matched driving samples

[Full frame before](before.mp4) · [Full frame after](after.mp4) · [Fixed split](split.mp4) · [Camera and workload audit](audit.json)

![Rivera, Verdi and Juana Pereyra driving comparison](drive.gif)

All three H.264 clips use 31 matched 1280 × 720 frames played at 4 fps. Each frame comes from a fixed-step simulation driven from the selected starting point. The sample spacing is 15 ticks on Rivera and 14 ticks on the other streets, at 60 ticks per second. For real-time frame delivery, use the hardware check below.

| Full HD views | Before | After |
| --- | --- | --- |
| Rivera and Solano López · afternoon turn | [Open](before/rivera.jpg) | [Open](after/rivera.jpg) |
| Verdi · sidewalk and canopy shadows | [Open](before/verdi.jpg) | [Open](after/verdi.jpg) |
| Juana Pereyra · looking toward the Rambla | [Open](before/coast.jpg) | [Open](after/coast.jpg) |
| Juana Pereyra · parked vehicles | [Open](before/fleet.jpg) | [Open](after/fleet.jpg) |
| Rivera · night | [Open](before/night.jpg) | [Open](after/night.jpg) |
| Rivera · wet pavement at night | [Open](before/wet.jpg) | [Open](after/wet.jpg) |

The baseline is `03d4fbf`. The candidate uses the renderer from `ec6a15c`. Both sides use Chromium WebGPU on SwiftShader, the GT and Ultra with 100 cars and 200 pedestrians. For every pair the comparison checks camera pose, driver state, simulation time, clock, weather, population, resolution, collision status and sector readiness. Network totals can differ because of the larger visibility radius. Resetting the world for each sample also affects fetch counts.

| Mean across 31 motion samples | Baseline | Candidate |
| --- | ---: | ---: |
| Resident geometry | 79.7 MiB | 85.2 MiB |
| Active indices | 4.49 M | 6.32 M |
| Active tiles | 728 | 813 |

The 40.6% increase in active indices includes changes to both rendering passes and visible geometry. It does not establish a hardware frame-time penalty of that size. Sector geometry excludes textures, render targets and other GPU allocations.

## Visual limits

The difference in the wide Rivera turn is subtle. The canopy shadow boundary on Verdi is easier to assess at full resolution. The [Mapillary references](../../../../web/public/textures/rivera/CREDITS.md) show varied window depths, strong dark reflections and local light sources. The game still repeats room arrangements. The Pereyra street references show a less regular tree line and more varied ground around the trunks than the coastal drive. These changes leave the vegetation assets and sidewalk layout intact.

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

## Static shadow workload · 1920 × 1080

The Volume profile now filters static tiles in sun space for each shadow map. The full list still sets the light bounds. Dynamic objects keep their previous path. Both 1536 px cascades, the 108 m shadow reach and the 234 m Ultra detail radius stay enabled.

| View | Full list | Filtered | Rejected near · far | Indices saved | RGB delta |
| --- | --- | --- | --- | --- | --- |
| Rivera | [Open](after/rivera.jpg) | [Open](filtered/rivera.jpg) | 49/274 · 0/274 | 1.66% | 1.46 |
| Verdi | [Open](after/verdi.jpg) | [Open](filtered/verdi.jpg) | 78/284 · 2/284 | 2.05% | 1.96 |
| Juana Pereyra | [Open](after/coast.jpg) | [Open](filtered/coast.jpg) | 22/167 · 0/167 | 0.73% | 0.84 |

Across these three matched Full HD views, active indices fell by **1.58%** in aggregate. The captures differ slightly around foliage, reflections and edges. The last column is the mean absolute RGB difference on a 0–255 scale across the decoded JPEGs. The 31-frame driving clips and workload figures above predate this filter. These separate samples cannot establish the frame time on a Mac. [Frame audit](cascades.json)

Use the automatic Mac route below with default settings, then add `&casters=all` to bypass filtering or `&range=base` to restore the original draw range and thresholds. Change one setting per run. The JSON includes per-layer object counts and skipped indices under `shadowPasses` when filtering is active.

To repeat this check from `web/`, build the game and run `python tools/babylon/cascade_review.py /tmp/buceo-cascades` with Playwright, Pillow and Chromium. The script checks the published Volume camera, actor state, sector counts and rendering settings. It also checks that the observed index reduction equals the sum of rejected tile indices for both layers. The baseline is the unfiltered Volume build at `9a167ae`.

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
