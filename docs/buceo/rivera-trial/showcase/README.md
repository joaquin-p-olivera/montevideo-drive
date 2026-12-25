# Rivera and Solano López

## Architecture study on Rivera

Use `play.html?rivera=showcase&quality=ultra&vehicle=gt&fps=30&hour=16&temporal=1`.
Append `&architecture=0` to isolate the previous facades on the same build.
The default district, survey footprints, collisions and traffic are unchanged.
Look up at the projecting Diamantis corner from Solano López, then face the
four windows over the mural. Walk sideways past Grido and Ta-Ta to check
parallax through the storefronts. Repeat after dark.

### What is modeled

- Two street-facing walls of building 725 share a four-storey Blender module
  repeated four times. The slabs turn the corner. Rails, glazing, mullions,
  blinds and folded curtains occupy different planes.
- Four recessed openings, sills, guards, brick reveals and the curved
  parapet above Grido follow the existing ground-floor artwork. The city
  survey anchors the walls. Heights, depths and finishes are estimates.
- The [glass sample and window backing](../../../../web/public/textures/rivera/CREDITS.md#architectural-glazing)
  are licensed photographic adaptations. The small glass swatch controls
  color. The street reflection depends on the view. The rooms are illustrative.
- The render uses scanned material maps and shares the district's brick and
  plaster uploads when available. A common roughness texture breaks up the
  opaque surfaces. A second UV channel carries 657 light charts in a 1024²
  atlas. Each texel samples 32 hemisphere directions up to 4.8 m away for
  diffuse visibility and an approximate colored return. Vertical runoff is
  baked into this modulation. Sun shadows still change with the time of day.
- Deep shop bays use vertex shading for the aisle, counter and ceiling
  lighting. Two narrow corner returns stay shallow to avoid intersecting
  the adjoining windows. The shops are sets seen through glass.
- Fine geometry enters at 52 m. The two main shells enter at 85 m for
  the mural and 122 m for Diamantis. Each exit threshold adds 9 m. Hiding
  the layers reduces draw work while keeping the assets resident. Survey
  walls remain available at long range and if the GLB fails to load.

### Reproduce the comparison

The control is `f4eebf8`, the preceding Showcase build on this branch.
The candidate renderer is `1751579`. Use separate clean checkouts with
dependencies installed. Run from `web` with Chromium, Playwright, Pillow
and FFmpeg available. Use the same version of the capture script from this
revision on both checkouts. The GLB and atlas are checked in. To rebuild
them with Blender 4.3.2, run the following command on the candidate only.

```sh
blender --factory-startup -b -t 1 --python-exit-code 1 -P tools/babylon/build_frontages.py
```

```sh
# Control checkout with the capture script copied into tools/babylon
npm run build
PYTHONPATH=tools CHROMIUM=/usr/bin/chromium python tools/babylon/architecture_review.py /tmp/arch/before

# Candidate checkout
npm run build
PYTHONPATH=tools CHROMIUM=/usr/bin/chromium python tools/babylon/architecture_review.py /tmp/arch/after
PYTHONPATH=tools python tools/babylon/architecture_pairs.py /tmp/arch /tmp/media
```

Each pass uses WebGPU on SwiftShader with 100 vehicles and 200 people in
the simulation. The motion samples are eight simulation ticks apart at
60 Hz. The H.264 output holds each of the 18 samples for four frames at
30 Hz, with no interpolation. Each pass lasts 2.4 s. The comparison plays
both passes and then a synchronized split. Use the sustained driving test
below to evaluate frame pacing on hardware.

### Reading the results

Start with the [720p turn](architecture/compare.mp4). At driving distance
the changes are subtle. Compare the [original](architecture/before/terraces.jpg)
and [new](architecture/after/terraces.jpg) deck shadows and the
[mural windows](architecture/after/mural.jpg) from the sidewalk. The warmer
corner still stands apart from the adjacent tower. The night shop view
changes less than the upper windows.

The [capture audit](architecture/audit.json) records the camera, simulation
tick, checksums, quality and renderer counters for each pair. In this run
the 16 active architectural layers represented 19,914 triangles. The
median relative increase in scene active indices across the 18 driving
pairs was 2.25%. This counter cannot predict frame time. Initial GLB setup
took 117 ms on this local server, excluding asynchronous texture completion.
Six additional texture objects were reported. The new maps cover 7,382,016
base pixels, approximately 37.55 MiB assuming RGBA8 with full mip chains.
The district supplied both brick and plaster. These are estimates for the
facade maps alone, excluding shared uploads, geometry and render targets.

## Lighting, reflections and sampling

Use `play.html?rivera=showcase&quality=ultra&vehicle=gt&fps=30&hour=16&temporal=1` on WebGPU.
For the sustained hardware check add `&test=1&renderer=webgpu&route=rivera&benchmark=1080&minutes=15`.
Save the results JSON. Keep the same display, window size and power settings for each pass.
Use one switch at a time to isolate a cost.

| Control | Scope |
| --- | --- |
| Omit `temporal=1` | Skip the experimental clamped temporal pass. Camera movement disables history accumulation. The spatial AA setting is independent. |
| `scans=2k` | Restore the earlier asphalt color and normal maps. The 4K pair adds about 128 MiB at RGBA8 with complete mip chains, before any driver overhead. Roughness, cracks and water masks keep their own resolutions. |
| `shadow=pcf` | Revert from two 2048 contact-hardening cascades to two 1536 PCF cascades in the Ultra WebGPU study. This changes both filtering and resolution. |
| `filmOff=bounce` | Disable the indirect lighting group, including the enhanced contact shading settings. |

The two reflection probes approximate static surfaces from the local height grid. They cannot show moving traffic.
The Diamantis ground floor traces the viewing ray into an estimated shallow room behind the existing glazing.
The second light bounce and backlit foliage are approximations. No interior survey or real-time path tracing is involved.

### Recreate the comparison

From `web`, save the two capture scripts outside the working tree. Use a clean build of 5a8db1c for the first pass and a clean build of the updated branch for the second. Each build needs its own matching public assets. Copy the capture driver into the baseline's `tools/babylon` directory before running it there so it serves that build. Use the same Chromium version and an absolute output folder shared by both builds.

```sh
# On 5a8db1c with the capture driver from this branch
npm run build:babylon
PYTHONPATH=tools python tools/babylon/rivera_peak.py /tmp/rivera-peak/before

# On the updated branch
npm run build:babylon
PYTHONPATH=tools python tools/babylon/rivera_peak.py /tmp/rivera-peak/after
PYTHONPATH=tools python tools/babylon/rivera_pairs.py /tmp/rivera-peak /tmp/rivera-media
```

The driver uses Playwright and software WebGPU. Publishing requires Pillow, FFmpeg with drawtext and libx264, and ffprobe.
The stills share tick 108. Each three-second pass contains 18 game renders sampled at 6 Hz and held for four frames each in a 24 Hz stream.
The final split preserves the original horizontal coordinates on both halves. Use the clips to inspect the turn and the lighting. Use a hardware run to evaluate temporal stability and frame times.

## Daylight and material study

Start with the [previous chase shot](models/after/drive.jpg) and the [new chase shot](daylight/after/drive.jpg).
The [six-camera audit](daylight/audit.json) compares the same street models and workload in both builds.
This pass adds one shared 1024 × 1024 texture (810,742 bytes on disk, about 5.33 MiB as RGBA8 with mipmaps).
Affected materials sample it twice per fragment. There is no extra geometry or scene pass.

- The road, paving and walls use separate world-space scales for broad weathering and small surface slopes. Normals and reflectance feed the PBR lighting calculation. Existing cracks, paving joints and masonry UVs stay in place.
- The dry road has a broader highlight than wet paving. The planar reflection path skips the added normal perturbation. The ground receives more directional light under clear skies. The sun position and the two cascade settings are unchanged.
- The chase view shows exposed aggregate and a stronger transition from open light into tower shade. The tiles still have regular joints. The base of Diamantis remains dark and uniform from the chase camera. Its ground-floor glass spans the width of the frontage behind the frames, and local reflections fade with distance.
- Use `filmOff=materials` or `filmOff=color` to inspect the full material or grading group. Each switch disables earlier changes in that group too. Reproduce the exact comparison using the two revisions below.

Run the first capture on 3a0c4d0 and the second on the updated branch, rebuilding the game for each. Use the same absolute output directory for both commands.

```sh
# From web, with the same Python and Chromium environment as above
npm run build:babylon
PYTHONPATH=tools python tools/babylon/volume_review.py /tmp/rivera-light/control showcase --corner

# On the updated branch
npm run build:babylon
PYTHONPATH=tools python tools/babylon/volume_review.py /tmp/rivera-light/after showcase --corner
python tools/babylon/showcase_review.py /tmp/rivera-light /tmp/rivera-light/verified --materials
```

The comparison script checks scene readiness, camera, player state, time, active geometry counts, model selection, sector activity and shadow submissions. Static frames leave motion, temporal stability and sustained hardware cost untested.

## Earlier model comparison

The earlier trial replaced nearby trees and dressed the corner at street level. Both columns use Showcase. The control uses commit `7c49ec4`, which had the new lighting and facades but still used the district trees. The four original control images below are also used in the earlier study. Open the files for the full 1920 × 1080 images.

| View | Earlier Showcase | New models |
| --- | --- | --- |
| Trees across the intersection | [Before](models/control/understory.jpg) | [After](models/after/understory.jpg) |
| Driving across Rivera | [Before](showcase/drive.jpg) | [After](models/after/drive.jpg) |
| Grido sidewalk | [Before](models/control/grido.jpg) | [After](models/after/grido.jpg) |
| Shopfronts | [Before](showcase/passing.jpg) | [After](models/after/passing.jpg) |
| Corner glazing | [Before](showcase/counter.jpg) | [After](models/after/counter.jpg) |
| Solano López | [Before](showcase/solanoSide.jpg) | [After](models/after/solanoSide.jpg) |

### Assets and cost

- The [asset notes](../../../../web/public/models/buceo/RIVERA.md) identify each model and explain how the [Single Tree Photogrammetry Dataset by Matthew Guertin, 2020](https://github.com/Matt1Up/tree-photogrammetry-dataset) was adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We use images of the reconstruction to guide spray coverage and supply close foliage detail. The trunk and branch geometry come from a separate Poly Haven model.
- Up to eight sites are selected from the pruned survey. Trunks and crowns switch together at 30 m on approach and 34 m on departure. The 4 m margin avoids flipping between the two models on every small movement. The switch can still be visible. The tables, chairs and plants are decorative, without collision or pedestrian routing changes. They enter at 68 m and leave at 78 m.
- The new pack adds about 5.3 MiB of transfer to Showcase. It stays resident after loading. Distance selection limits rendering, not memory. The asset load is skipped on regular play. A failed load keeps the district trees and disqualifies the sustained Showcase measurement.
- At driving tick 108 the first import enabled eight detailed trees and recorded 11,175,267 active indices. The tighter range enabled four and measured 9,386,967, down 16.0% from that import but still up 38.8% over 6,764,673 in the earlier Showcase. These are Babylon scene counters across passes. They cannot predict a frame rate. The streamed sector byte counter omits the new pack, GPU textures and other allocations.

### Reading the result

The most useful comparison is the tree view. Look at the gaps between the branches, light on the underside of the crown and the roots at the curb. At Grido the terrace breaks up the long glass frontage. The change is less prominent from the usual driving camera. Across the intersection the podium still repeats the same panels, several side walls lack depth, and the transition from flat paving to trunks lacks tree pits. At this point the block does not establish visual parity with the requested reference.

The current shots were taken before the byte-identical GLB moved from the vehicle directory into its own street directory. The new path avoids parsing street furniture as paintable cars in the vehicle benchmark. See the asset checks and [preparation script](../../../../web/tools/babylon/prepare_rivera.py).

### Reproduce the comparisons

Use the current review scripts with the earlier and current builds in turn. From web, build the first client at `7c49ec4` in a separate checkout. Pass the earlier bundle to the first capture using `--client`. The terrain, traffic backend, sky and base models are shared.

```sh
# Earlier client
python tools/babylon/volume_review.py ../samples/control showcase --corner --client /path/to/earlier/web/public/babylon/civilian-game.js
# Current client
python tools/babylon/volume_review.py ../samples/after showcase --corner
python tools/babylon/showcase_review.py ../samples ../samples/verified --models
```

The [audit](models/audit.json) checks matched cameras, simulation state, traffic, lighting, resolution, loaded models and streaming. These are software WebGPU captures, with no physical-device performance claim. Only the driving shot uses the normal chase camera. The five other views are static inspection cameras.

## Original study at 7c49ec4

The control is the Volume profile on main after #350. Both profiles use the same GT geometry, city, time, traffic, player path and camera inputs. The first view is a driving frame at simulation tick 108. Three fixed eye-level cameras then inspect the same scene. Only the first image represents the normal chase camera. All pairs are game renders, captured at 1920 × 1080 with the HUD hidden.

| View | Volume | Showcase |
| --- | --- | --- |
| Crossing, looking along Rivera | [Open](volume/drive.jpg) | [Open](showcase/drive.jpg) |
| Shopfronts from the street | [Open](volume/passing.jpg) | [Open](showcase/passing.jpg) |
| Along the storefront glazing | [Open](volume/counter.jpg) | [Open](showcase/counter.jpg) |
| Looking down Solano López | [Open](volume/solanoSide.jpg) | [Open](showcase/solanoSide.jpg) |

## Original source and scope

- The [March 2026 Mapillary frame by sirgabouy](https://www.mapillary.com/app/?pKey=1632134304603562) shows the projecting canopy, dark vertical parapet, cooler, fascia, narrow side sign and red curb. Compare the pedestrian-level glazing view with it. The rendered camera is an approximation. [Photo and sky credits](../../../../web/public/textures/rivera/CREDITS.md).
- The Grido and Ta-Ta bay dimensions follow the existing surveyed openings. Printed offers, roller shades, road wear and pier finishes are art direction. The red curb and faded markings are visual only. There are no new collision bodies.
- The [GT mesh](../../../../web/public/models/CREDITS.md), [civilian rigs](../../../../web/public/models/buceo/PEOPLE.md), [mineral and bark scans](../../../../web/public/textures/CREDITS.md) already ship with Volume. The original revision reused the same fleet, tree models and motion library.

## Original reproduction

At commit 7c49ec4, from web, build the site and install the existing review dependencies (Python, Pillow, Playwright and Chromium). Set CHROMIUM to the local Chromium executable if needed. Run these commands from the same checkout.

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
