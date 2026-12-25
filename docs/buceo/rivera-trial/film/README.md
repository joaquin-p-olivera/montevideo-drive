# Buceo · Film

Compare [Street](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?rivera=street&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30) with [Film](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?rivera=film&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30) once deployed. The regular game and Street keep their existing defaults. The renderer respects the saved graphics switches. For a matched drive, use the same viewport and save, 1080p, 30 FPS, fixed resolution, GT, Ultra, 100 cars and 200 pedestrians. Use the ten-second recording in the pause menu. The JSON includes the active group flags under `initial.graphics.film` and the actual render dimensions.

## Inspect the evidence

Open [the slider](index.html) locally. Each side is a native 1920 × 1080 WebGPU capture. Drag over the pavement, window edges, vehicle roof and distant skyline. Switch from midday to late afternoon, sunset, wet pavement and night. See [matched state and render counters](audit.json).

The [Street replay](before.mp4), [Film replay](after.mp4) and [split replay](split.mp4) contain two cuts of the same drive. The divider preserves the original field of view. The first 12 frames sample the Rivera turn every 16 simulation ticks. The next ten sample Verdi every 14 ticks. Playback is four samples per second at 1280 × 720. These offline samples show spatial changes. They cannot establish presentation cadence, fine temporal shimmer or Mac GPU throughput.

## Observations

The extended shadows reach the opposite sidewalk at Rivera. Verdi loses about seven levels of mean luma in the afternoon. The wet intersection has a darker, less continuous reflection. At 21:30 the share below 13/255 falls from 13.43% to 8.37%. These values describe the final JPEGs. A lower dark-pixel share alone does not establish realism. The coastal shot was recaptured after removing the amber cast from the water at low solar elevation.

| Scene | Mean luma, Street → Film | Pixels below 13/255, Street → Film | Submitted indices |
| --- | --- | --- | --- |
| Rivera | 96.6 → 90.8 | 2.24% → 2.25% | +3.45% |
| Verdi | 67.7 → 61.0 | 8.01% → 8.06% | +1.83% |
| Coast | 101.9 → 89.1 | 1.28% → 1.46% | +0.68% |
| Rain | 85.2 → 74.4 | 1.23% → 1.39% | +5.09% |
| Night | 45.7 → 52.2 | 13.43% → 8.37% | +4.11% |

The median relative increase in submitted indices is 3.45% across these five views and 2.41% across the 22 replay samples. The largest replay increase is 7.36%. The mesh count and resident sector bytes stay unchanged. Film adds about 10.3 MiB of optional JPEGs, a 32³ LUT and a wider shadow depth buffer. Resident geometry bytes omit texture storage and render targets. Test physical GPU cost separately.

## Isolate an experiment

Append `&filmOnly=sky` to the Film URL for a single change or `&filmOff=sky,trees` to remove a combination. Off takes precedence. Use `&weather=wet` in place of `&weather=clear` for the road mirror. The switches below control only the additional treatment. Disabling an underlying game effect still applies.

| Key | Change | What to check |
| --- | --- | --- |
| bounce | Two short passes on the existing height and facade irradiance field, less flat fill, wider SSAO | Light under awnings and contact under tyres |
| shadows | 88 m orthographic coverage, filtered 2560² map if supported, 70 m caster selection and texel snapping | Contact and edge continuity during the turn |
| color | 32³ display LUT after tone mapping, adjusted exposure and bloom | Sunlit plaster, red signals and dark shop interiors |
| materials | Five native 2048² [Poly Haven maps](../../../../web/public/textures/CREDITS.md) | Asphalt albedo and normal, brick, plaster and concrete aggregate. Remaining maps retain their original resolution |
| sky | Solar scattering, cloud self-shading and reduced coastal extinction | Distant shoreline and cloud silhouettes |
| glass | Angle-dependent local reflection weight, earlier filtering of facade bands and depth-dependent wet roughness | GT glass, storefronts and discontinuous puddles. The road uses planar reflections with SSR disabled in the replay |
| trees | Directional thin-leaf transmission and stable per-tree tint across LODs | The underside of crowns and backlight along Verdi |
| detail | Specular antialiasing, anisotropy up to 16× on asphalt and light-aware sharpening | Glints and lane texture. FXAA remains independently switchable |

### Indirect light decision

The installed Babylon version provides SSAO2 and reflective shadow maps. A screen-space GI pass would require additional depth and radiance sampling plus history rejection for a moving camera. A wall behind the camera cannot supply a reliable screen-space sample. This experiment uses the existing world-space street field instead. The CPU spreads some light between adjacent open cells at a clock change, blocking transport across roof cells and abrupt height changes. The GPU reuses the same light maps. This approximation does not model arbitrary interior or moving-object transport. SSGI has not been benchmarked here.

### Reproduce

Keep the same Chromium version and software adapter for both runs. From `web` run the following with Playwright, Pillow, ffmpeg and ffprobe available. To compare against the historical branch, use the Street bundle from `e22aa30` for the first run, retaining the new review script. The current build can also run both profiles.

```sh
export PYTHONPATH=tools:tools/babylon
npm run build:babylon
python tools/babylon/film_review.py /tmp/film before
python tools/babylon/film_review.py /tmp/film after
python tools/babylon/film_review.py /tmp/film audit
```

See [the underlying scene and asset credits](../daylight/README.md#attribution), including adapted Mapillary shop imagery and the CarConcept model. Geography © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL.
