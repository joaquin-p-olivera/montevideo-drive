# Buceo street review

The playable Babylon client at 1920 × 1080, Ultra, WebGPU, simulation clock paused at zero. The baseline uses the game bundle from `a58e425`. Both builds use the same municipal assets, 100 traffic vehicles, 200 pedestrians and 539 parked vehicles. The counts describe the simulation, including objects outside the view. The JPEGs are Chromium screenshots with the HUD hidden. Each adjacent JSON contains the pose, weather and frame counters.

| Camera | Local time and surface | Baseline | Candidate |
| --- | --- | --- | --- |
| Rivera, chase camera | 12:00 · wet | [Before](before/drive.jpg) | [After](after/drive.jpg) |
| Rivera in low sun | 19:15 · wet | [Before](before/sunset.jpg) | [After](after/sunset.jpg) |
| Rivera, low camera | 18:00 · wet | [Before](before/avenue.jpg) | [After](after/avenue.jpg) |
| Rambla and beach | 16:00 · clear | [Before](before/rambla.jpg) | [After](after/rambla.jpg) |
| Verdi at night | 22:00 · wet | [Before](before/night.jpg) | [After](after/night.jpg) |
| More Buceo and Farmashop | 16:00 · clear | [Before](before/more.jpg) | [After](after/more.jpg) |
| Rivera and Solano López | 12:00 · wet | [Before](before/grido.jpg) | [After](after/grido.jpg) |
| TaTa Express | 12:00 · wet | [Before](before/rivera.jpg) | [After](after/rivera.jpg) |
| Storefront detail | 16:00 · clear | [Before](before/shops.jpg) | [After](after/shops.jpg) |
| Solano López | 16:00 · clear | [Before](before/solano.jpg) | [After](after/solano.jpg) |
| Verdi | 16:00 · clear | [Before](before/verdi.jpg) | [After](after/verdi.jpg) |

## Reproduce

Use Node.js 22, Python, Pillow, Playwright and Chromium. Run from the repository root. Set `CHROMIUM` to use an installed Chromium binary.

```sh
cd web
npm ci
npm run build:babylon
python tools/babylon/street_review.py /tmp/ultra --view rivera --view more --view shops --view verdi --view solano --view rambla --view night
python tools/babylon/street_review.py /tmp/ultra --view grido
python tools/babylon/street_review.py /tmp/ultra --view drive --view sunset --view avenue
python tools/babylon/street_review.py /tmp/fallback --backend webgl --view night --view rambla
python tools/babylon/street_review.py ../docs/buceo/street-review/after --compare ../docs/buceo/street-review/before
```

Use the same script with the baseline build for a fresh comparison. Repeat `--view` to run a subset. Sector residency can depend on view order, so use the same route in both runs when comparing resource counts. The check rejects different capture conditions, scene inventory, resolution, backends, tile counts or sector request histories. It also checks for incomplete requests and blank frames. It prints the difference in resource counts. Review the actual pixels for visual quality.

## What to inspect

- At the Rambla, check the grass against the sand, the ramp and the existing promenade tiles. At More Buceo, check the lower balcony tracks and street glazing.
- Compare the light on Verdi at 16:00 and 22:00. The wet lamp highlights are a bounded specular approximation for four nearby fixtures. They rely on the planar setting and do not trace occlusion.
- Look for excessive glare around white markings, clipped shop detail, facade repetition and distant haze. Mineral streaks, repairs and plant colour variation are deterministic surface treatments. They do not identify individual surveyed stains, potholes or tree species.
- The browser uses software rendering for this review. Mesh counts and resident sector bytes describe scene resources. Neither establishes GPU memory consumption or frame rate on a Mac.
