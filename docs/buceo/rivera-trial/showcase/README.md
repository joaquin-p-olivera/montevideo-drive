# Rivera and Solano López

The control is the Volume profile on main after #350. Both profiles use the same GT geometry, city, time, traffic, player path and camera inputs. The first view is a driving frame at simulation tick 108. Three fixed eye-level cameras then inspect the same scene. Only the first image represents the normal chase camera. All pairs are game renders, captured at 1920 × 1080 with the HUD hidden.

| View | Volume | Showcase |
| --- | --- | --- |
| Crossing, looking along Rivera | [Open](volume/drive.jpg) | [Open](showcase/drive.jpg) |
| Shopfronts from the street | [Open](volume/passing.jpg) | [Open](showcase/passing.jpg) |
| Along the storefront glazing | [Open](volume/counter.jpg) | [Open](showcase/counter.jpg) |
| Looking down Solano López | [Open](volume/solanoSide.jpg) | [Open](showcase/solanoSide.jpg) |

## Source and scope

- The [March 2026 Mapillary frame by sirgabouy](https://www.mapillary.com/app/?pKey=1632134304603562) shows the projecting canopy, dark vertical parapet, cooler, fascia, narrow side sign and red curb. Compare the pedestrian-level glazing view with it. The rendered camera is an approximation. [Photo and sky credits](../../../../web/public/textures/rivera/CREDITS.md).
- The Grido and Ta-Ta bay dimensions follow the existing surveyed openings. Printed offers, roller shades, road wear and pier finishes are art direction. The red curb and faded markings are visual only. There are no new collision bodies.
- The [GT mesh](../../../../web/public/models/CREDITS.md), [civilian rigs](../../../../web/public/models/buceo/PEOPLE.md), [mineral and bark scans](../../../../web/public/textures/CREDITS.md) already ship with Volume. This study changes how those assets appear. It does not import another fleet, scan a new tree or add a new motion library.

## Reproduction

From web, build the site and install the existing review dependencies (Python, Pillow, Playwright and Chromium). Set CHROMIUM to the local Chromium executable if needed. Run these commands from the same checkout.

```sh
npm run build
python tools/babylon/volume_review.py ../samples/volume volume --corner
python tools/babylon/volume_review.py ../samples/showcase showcase --corner
python tools/babylon/showcase_review.py ../samples ../samples/verified
```

[Frame audit](audit.json) records the actual camera, workload, resource counters and mean absolute difference between decoded JPEG channels. That difference describes the magnitude of the change. A larger number does not imply greater realism. The review rejects incomplete assets, mismatched cameras, missing population, streaming errors and near-black signs at the new window positions. Captures use Chromium 156 on Linux, SwiftShader WebGPU, JavaScript traffic, clear skies, 16:00, Ultra, 100 cars and 200 pedestrians. They provide no evidence of real-time hardware performance.

## Physical device test

Run the site locally or use these URLs after deploying this revision.

- [Drive the block](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?rivera=showcase&quality=ultra&vehicle=gt&fps=30&hour=16)
- [Volume control for 15 minutes](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?test=1&renderer=webgpu&rivera=volume&route=rivera&benchmark=1080&minutes=15&vehicle=gt&hour=16)
- [Showcase for 15 minutes](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?test=1&renderer=webgpu&rivera=showcase&route=rivera&benchmark=1080&minutes=15&vehicle=gt&hour=16)

Keep the tab visible and the window size unchanged. No driving input is needed. Escape cancels. Download the JSON after the run. Compare the first and last three minute windows, p95, p99, 1% lows, frames above 50 and 100 ms, sector bytes and errors. Record the machine, browser and power mode. Reversing the order on a second run helps distinguish heat from a profile difference.

The route repeats the same 520 simulation ticks with the cost of resets included. The target is at least 29.5 FPS and p95 at most 35 ms for each minute and overall, at a 30 FPS cap with 1920 × 1080 fixed. Test the long route on the intended device. This short loop can reveal deterioration under sustained load, but cannot establish citywide streaming behavior or cold-cache throughput.

## Assessment

The storefront views show local scale, secondary glass reflections, partly occluded shelves, layered trim and a clear material transition to the sidewalk. The changes are easier to see at walking distance than from a car moving across the junction. The tower base still reads as repeated dark panels. Tree silhouettes, the tiled sidewalk pattern and simple distant pedestrians also stand out in the wider view. The result does not establish visual parity with the reference game.

A decision about scaling should separate three questions.

1. Does the intersection look convincing from the ordinary driving camera and while walking, including during turns? These fixed views address only part of that question.
2. Does the physical-device run meet the frame budget without sustained memory growth? Review elapsed time, p95 and late-frame bursts alongside sector samples.
3. Can the next block reuse the process? Local survey coordinates, the printed atlas and manual details here are specific to this corner. A second street would need its own measurements and assets. The canopy, nearby rig selection and daylight changes are reusable.
