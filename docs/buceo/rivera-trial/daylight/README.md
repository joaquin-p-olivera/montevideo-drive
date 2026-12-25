# Street daylight study

[Open the local comparison](index.html) from a checkout. The eight pairs show the same Street profile before and after this pass. The earlier [District comparison](../street/README.md) and its 720p clips document the previous stage of #330.

## What to inspect

- **Verdi**. Follow the reveals, metal guards, shop transoms and the upper brick return. The coast and Verdi share 64 fitted openings, up from 46, and retain eight galleries. These counts refer only to this small set of manually fitted facades. Existing street access and panel masks take precedence. The geometry follows the LiDAR contours. Bay divisions and shop contents are inferred.
- **Solano López**. Compare the lower left windshield, the counter displays and the glass facing Rivera. The daylight profile feathers the hit near roof and canopy boundaries and favours the sky probe at steep angles. It filters the half-resolution shop mirror without another scene pass. The district field still uses discrete occupancy cells. Some side-window transitions remain visible.
- **Pereyra**. Compare the trunks and shade below the tree line. The added openings around the far bend are difficult to see from the fleet camera. The static contact field uses the same pruned tree list as the instancer. Sun shadows remain dynamic. Pole hardware shares the existing lamp batch.
- **Materials**. The 1024² masonry mask preserves the earlier wash and Verdi stone channels and packs native scan detail into alpha. The scan is the existing CC0 Gravel Concrete texture by Dario Barresi and Charlotte Baglioni. The previous 256² mask and the new one use one RGBA8 sampler each. The change adds about 5 MiB including mipmaps. This does not upgrade the resolution of the source photographs.
- **Lighting**. Ground contact, loss of skylight and a warm near-ground bounce affect different terms of the PBR shader. This is an approximation. The images cannot establish physical accuracy or frame pacing on a Mac.

## Reproduction

Use two builds, first `5aed9ad` and then the new Street branch. Keep a copy of the new review script for the first build. Run these commands from `web` with the same Chromium binary and a shared output directory. Run the first two commands in each checkout, changing `before` to `after` on the second run. Run the audit once, after both captures.

```sh
npm run build:babylon
PYTHONPATH=tools:tools/babylon python tools/babylon/daylight_review.py /tmp/daylight before
PYTHONPATH=tools:tools/babylon python tools/babylon/daylight_review.py /tmp/daylight audit
```

The [audit](audit.json) matches player state, camera, sector counts, time, weather, effects and workload. Both runs use WebGPU Ultra, the GT, 100 traffic vehicles and 200 simulated pedestrians. The first sequence replays three approaches at 1920 × 1080, then a fresh browser replays the original five views in their original order. All images are unretouched JPEGs. The renderer ran in Chromium on SwiftShader.

The windshield check counts adjacent vertical luminance jumps of at least 12 levels within the fixed pixel rectangle [1, 105) × [925, 1030) in `rivera11` and [301, 385) × [737, 799) in `pereyra03`. It excludes the seal, wiper and direct sun glint. The count falls from 219 to 0 on Solano and from 140 to 0 on Pereyra. This is a local regression check for one artifact, independent of the full-frame difference and of perceived realism.

## Attribution

See the [material credits](../../../../web/public/textures/CREDITS.md), [adapted storefront photographs](../../../../web/public/textures/rivera/CREDITS.md) and the credits in the [viewer](index.html). Geographic data © Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).

## Render cost

Across these eight snapshots the paired median increase was 1.16% in submitted indices and 2.39% in reported resident geometry bytes. Texture and mesh counts did not change. The geometry counters exclude the larger masonry texture and the cost of shader sampling. These measurements do not predict hardware frame times.
