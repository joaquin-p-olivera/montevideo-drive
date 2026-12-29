# Buceo · light in regular Play

## Second version · lighting revision in #540

Compare the first version (`b73a7ed5`, media in `64fe5e31`) with `45ae81bd`. The same GT approaches the intersection on Rivera. The sun and sky now have separate colors, the sunset horizon has a warmer gradient and the road retains more aggregate detail. Street lamps have localized halos. The shop display cases remain cooler than the lamplight. Wet sidewalks and roads show stronger reflections.

| View | First version | Revision | Paint contrast | Rear glass |
| --- | --- | --- | ---: | ---: |
| Clear · 12:00 | [First](after/noon.jpg) | [Revised](revision/after/noon.jpg) | 73.1 → 75.3 | 130.1 → 136.8 |
| Clear · 18:30 | [First](after/sunset.jpg) | [Revised](revision/after/sunset.jpg) | 145.7 → 147.3 | 122.0 → 129.5 |
| Clear · 22:00 | [First](after/night.jpg) | [Revised](revision/after/night.jpg) | 96.1 → 117.3 | 49.9 → 49.5 |
| Overcast · 16:00 | [First](after/cloudy.jpg) | [Revised](revision/after/cloudy.jpg) | 123.6 → 127.1 | 131.5 → 136.8 |
| After rain · 16:00 | [First](after/wet.jpg) | [Revised](revision/after/wet.jpg) | 146.7 → 146.6 | 123.9 → 130.3 |
| Walking · 12:00 | [First](after/walk.jpg) | [Revised](revision/after/walk.jpg) | — | — |
| Driving · 18:30 | [First](after/drive.jpg) | [Revised](revision/after/drive.jpg) | — | — |

[Walking at noon](revision/walk.mp4) · [Driving at sunset](revision/drive.mp4) · [All 47 matched poses and readings](revision/capture.json)

The 1080p stills are direct Play captures. The new 720p clips reuse frames 80–159 of the original MP4s as the first track, so those frames have a second compression pass. The second track comes from a new run. The replay validator checks the clock, camera, speed and preset against the published metadata. Use the stills for texture comparisons. Look for the distal buildings through the sunset haze, pavement joints in the pools of light and the shape of the jacket by the store. The distant block and the pedestrian at night need an independent visibility review.

This pass adds one extra scan lookup on detailed pavement and one shared lamp batch. It preserves the existing building and vegetation placement. SwiftShader cannot establish the performance cost on a Mac.

From `web` with the revised runtime built, use FFmpeg and ffprobe to reproduce the second comparison.

```sh
CHROMIUM=/usr/bin/chromium python tools/babylon/play_lighting.py /tmp/light-v2
python tools/babylon/compare_lighting.py ../docs/buceo-light /tmp/light-v2 /tmp/review-v2 --replay
```

## First version · reference comparison

Compare `39a553bf` (#541) with `b73a7ed5` (#540). The camera, GT model, handling and rear window treatment from #539 are common to both builds. The captures come from the playable district. The concepts in #533 are direction references only.

## Rivera at 1920 × 1080

| View | Before | After |
| --- | --- | --- |
| Clear · 12:00 | [Original](before/noon.jpg) | [Phase 1](after/noon.jpg) |
| Clear · 18:30 | [Original](before/sunset.jpg) | [Phase 1](after/sunset.jpg) |
| Clear · 22:00 | [Original](before/night.jpg) | [Phase 1](after/night.jpg) |
| Overcast · 16:00 | [Original](before/cloudy.jpg) | [Phase 1](after/cloudy.jpg) |
| After rain · 16:00 | [Original](before/wet.jpg) | [Phase 1](after/wet.jpg) |
| Walking · 12:00 | [Original](before/walk.jpg) | [Phase 1](after/walk.jpg) |
| GT · 18:30 | [Original](before/drive.jpg) | [Phase 1](after/drive.jpg) |

## Movement at 1280 × 720

[Crossing on foot](walk.mp4) · [Driving through the intersection](drive.mp4)

Each silent H.264 clip shows the two full frames in sequence, then both center crops together at half speed. Compare the shoe contact and the shadow of the signal on foot. In the GT, follow the rear window and the transition into the intersection.

The simulation runs in fixed 1/30 s steps. We captured every fourth step (7.5 distinct samples/s, 20 per build per route). The 30 fps encode holds the original samples without motion interpolation. The first and last samples are 4.18 m apart on foot and 23.51 m apart in the GT. These short sequences show lighting in motion. They cannot establish sustained frame rate or motion smoothness on hardware.

## Local contrast

Use the [F0-119 boxes](../art/direction/rivera/light-review/README.md) for the stop line and adjacent asphalt. Each entry is median encoded luma Y′ in the paint region minus the asphalt median, measured before rounding. The rear glass column measures the center of the GT window. The full values are in [capture.json](capture.json) in the order `[paint, asphalt, difference, rear glass]`. Poses contain x, y, z, heading and speed.

| View | Paint contrast before | Paint contrast after | Rear glass before | Rear glass after |
| --- | ---: | ---: | ---: | ---: |
| Clear · 12:00 | 44.4 | 73.1 | 142.7 | 130.1 |
| Clear · 18:30 | 134.2 | 145.7 | 131.3 | 122.0 |
| Clear · 22:00 | 112.9 | 96.1 | 56.6 | 49.9 |
| Overcast · 16:00 | 110.7 | 123.6 | 133.6 | 131.5 |
| After rain · 16:00 | 136.1 | 146.7 | 137.0 | 123.9 |

Noon exceeds the provisional target of 60. The stop line stays close to its earlier brightness while the asphalt darkens. At 22:00 the road is brighter in the pools of lamp light and the line contrast drops. This is a trade-off to review in the night pair.

F0-119 used High at 720p with the HUD visible. Here the original half-open boxes are scaled by 1.5 and rounded to the nearest pixel on the native Ultra captures. Only compare numbers within this pair of builds.

## Reproduction

Use the capture scripts from this branch for both builds. For each revision, install web dependencies and run `npm run build:babylon` from `web`. Serve that build with the capture helper before building the next one. The scripts use Playwright, Pillow, Chromium and FFmpeg with libx264, libwebp_anim and drawtext.

```sh
# From web, with the reference build served from public by the helper
CHROMIUM=/usr/bin/chromium python tools/babylon/play_lighting.py /tmp/light-reference
# Rebuild the candidate before running the second pass
CHROMIUM=/usr/bin/chromium python tools/babylon/play_lighting.py /tmp/light-candidate
python tools/babylon/compare_lighting.py /tmp/light-reference /tmp/light-candidate /tmp/light-review
```

Chromium uses WebGPU on SwiftShader. Play uses Ultra, the normal GT and walking cameras, automatic exposure and a hidden HUD. Test mode steps real input and waits for streaming. No Showcase switch is required. The validator checks render size, readiness, time, weather, player mode and pose across all 47 pairs. The weather images are discrete samples. The one-minute lighting sweep in the automated tests checks the numerical response across four weather presets. Continuous weather switching and the 30 fps target still need a hardware run.
