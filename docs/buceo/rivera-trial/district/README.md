# Buceo from the chase camera

[Open the synchronized comparison](index.html) from a checkout, or watch the [split](split.mp4), [block](before.mp4) and [district](after.mp4) clips. The [audit](audit.json) includes player and camera poses, simulation inputs, geometry counts and streaming status. The earlier [block study](../block/README.md) compared that control with the base game.

## What to inspect

| View | Question |
| --- | --- |
| [Rivera](after/rivera.jpg) at noon | Do the corner, shaded pavement and trees stay readable in full sun? |
| [Verdi](after/verdi.jpg) at 16:00 | Are the two close walkers and the materials along the building bases convincing? |
| [Verdi toward Solano](after/return.jpg) at 14:00 | Do the historical glazing and blade sign fit the sidewalk? |
| [Juana Pereyra](after/pereyra.jpg) at 15:00 | How much detail survives down the coast behind the foreground canopy? |
| [Coastal fleet](after/fleet.jpg) at 15:00 | Are both replacement bodies attached to the existing running gear? |

The control uses `rivera=block`, including the existing GT, corner interventions, cloud map and road wear. The candidate uses `rivera=district` and retains that entire profile. The default game stays unchanged. Both sides use Babylon WebGPU, Ultra, a clear sky, 100 traffic vehicles and 200 simulated pedestrians. The parked fleet is separate. No gameplay rules, paths, collisions or normal camera controls change.

## Eight changes and their limits

1. Directional enclosure samples the existing one-metre baked sky-access raster on the outward side of walls. A closer shelter estimate is baked into panel vertices below overhangs. Warm indirect tint is an approximation of first bounce.
2. The matched café band, glazing and storefront sign near Verdi use two historical Mapillary frames. Material detail from a small stone sample repeats across lower walls. Identifiable lettering stays on the mapped frontages. Other blocks share surface detail, and full photographic coverage remains incomplete.
3. A reduced Car Concept body replaces the close sedan and a Cesium Milk Truck derivative replaces the van body at street range. The GT controlled by the player is identical across the comparison. Wheels, handling, parked bays and collision envelopes stay with the simulation.
4. Nearby trees get additional forks and drooping leaf fans. Near and far prototypes switch together at up to 64 m. Species and branch shapes are illustrative.
5. Road color and normal detail, sidewalk color and ORM, plaster and brick use 2048² composites from existing 1K scans. These retain more of the repeated detail during compositing. Their source scans remain 1K. Six RGBA8 mip chains at 2K instead of 1K would add about 96 MiB if all are resident uncompressed. Sector byte counts exclude this cost.
6. Clear daylight uses cooler distance haze, more shadow detail and softer highlights. Exposure and saturation changes follow the existing grading switch.
7. The Cesium Man skeleton is sampled offline in Blender. Up to four close walkers in Ultra use a 20-pose vertex animation with the existing clothing colors and gait phase. Other walkers, stopped poses and the player retain their existing models. The sampled gait and simplified faces are still experimental.
8. The sedan enters close detail at 24 m and leaves at 29 m, with three slots each for parked and moving vehicles. The paired benchmark reports sampled actor counts and rejects a missing asset fallback. Four close poses add at most 18,688 pedestrian triangles before subtracting the displaced meshes.

## Results from the 720p driving pairs

| Road | Positions | Submitted index change | Mean absolute RGB difference (0–255) |
| --- | ---: | ---: | ---: |
| Rivera | 12 | −2.15% | 3.83 |
| Verdi | 9 | −4.60% | 6.87 |
| Juana Pereyra | 12 | −1.95% | 4.02 |
| Combined | 33 | −2.20% | 4.12 |

Both columns give the median across matched positions in [the audit](audit.json). Each index change uses the block frame as its denominator. The color difference averages absolute changes over pixels and RGB channels before taking the median. Verdi has the largest visible change by this measure. The measure cannot rank realism. Long unbroken walls remain especially visible on Verdi.

The median mesh count rose from 1,243 to 1,250 and the texture count rose from 113 to 116. Lower index submission alone cannot establish a frame-time improvement.

## Reproduce the comparison

Build and serve the game following the [parent review](../README.md). On this branch, use the following routes.

- Drive with `play.html?rivera=district&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`.
- Benchmark with `play.html?test=1&route=rivera&pair=district&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`. Select **Comparar las dos versiones** once and keep the window visible and fixed through the automatic reload. Check the actual rendering dimensions in the report. The JSON keeps the existing keys `baseline` for block and `studio` for district. It includes the order, frame-time percentiles, missed deadlines, draw calls and GPU timing where available. The 30 FPS target gives 33.3 ms per frame at 1920 × 1080. This needs a physical GPU run.

From a built web directory with Python, Playwright, Pillow, Chromium and FFmpeg with libx264 and drawtext installed, run the commands below.

```sh
export CHROMIUM=/usr/bin/chromium
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
dir=$(mktemp -d)
for profile in block district; do
  for mode in stills motion; do
    python tools/babylon/district_review.py "$dir/$profile$mode" "$mode" "$profile"
  done
done
python tools/babylon/district_review.py "$dir" compare
```

Each frame resets and replays fixed driving inputs. The test checks camera, simulation state, population, sector requests, active assets, image dimensions and visible pixel differences. Each clip sequences 12 positions on Rivera, 9 on Verdi and 12 on Juana Pereyra at four samples per second. Simulation spacing is 16 ticks for Rivera and 14 elsewhere at 60 Hz. Playback is slightly retimed. SwiftShader provides reproducible visual evidence only.

The straight input on Verdi reaches opposing traffic around tick 161 near (-65.37, 97.14) in survey metres. Both clips stop that segment at tick 154. The final three captured positions on that road are excluded on both sides. Check the starting lane before diagnosing traffic behavior.

## Attribution

© Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Photo and sky credits](../../../../web/public/textures/rivera/CREDITS.md) cover the adapted Mapillary frames [1632134304603562](https://www.mapillary.com/app/?pKey=1632134304603562) by sirgabouy, [948623405680440](https://www.mapillary.com/app/?pKey=948623405680440) and [815500779350938](https://www.mapillary.com/app/?pKey=815500779350938) by the linked contributors, CC BY-SA 4.0, and Blouberg Sunrise 2 by Poly Haven, CC0. [Model credits and regeneration](../../../../web/public/models/CREDITS.md) cover Car Concept by Eric Chadwick and Darmstadt Graphics Group GmbH, Cesium Man and Cesium Milk Truck © Cesium, 2017, CC BY 4.0.
