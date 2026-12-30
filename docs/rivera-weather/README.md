# Rivera and Rambla in regular Play

The base is `c5419adc` (including #561). The entrance and paving were captured on
`a2826f49`. The coastal pair and final GT route use the revised bank in
`5834dc9b`. Both builds use the same 16:00 lighting, Ultra population, WebGPU,
GT, automatic exposure and temporal AA. The review runs in a fresh session.

## Stills at 1920 × 1080

| View | Before | After |
| --- | --- | --- |
| Diamantis from across the walk | [Original](before/entry.jpg) | [New](after/entry.jpg) |
| Approaching the entrance | [Original](before/approach.jpg) | [New](after/approach.jpg) |
| Clear | [Original](before/tower.jpg) | [New](after/tower.jpg) |
| Rain after 0.8 s | [Original](before/half.jpg) | [New](after/half.jpg) |
| Rain after 1.6 s | [Original](before/wet.jpg) | [New](after/wet.jpg) |
| Donizetti mortar in rain | [Original](before/don.jpg) | [New](after/don.jpg) |
| Coastal bend | [Original](before/coast.jpg) | [New](after/coast.jpg) |

**Historical footage.** The uphill entrance shown here was inferred from the
grade and has since been removed. See the [corrected Rivera fronts](../diamantis-fronts/)
for all three towers and the separate covered stairs on Solano López.

The far headland is an extrapolation beyond the terrain survey. Only the procedural
perimeter uses the new crowns and support heights.

In the tower view, measure the sidewalk by the right green post, x [1428,1495),
y [975,1002), in the original JPEG. Pillow L values, nearest-rank percentiles.

| Weather | Median before | Median after | P90 − P10 before | P90 − P10 after |
| --- | ---: | ---: | ---: | ---: |
| Clear | 111 | 111 | 33 | 33 |
| 0.8 s | 185 | 133 | 37 | 34 |
| 1.6 s | 219 | 138 | 2 | 26 |

## Matched passes at 1280 × 720

[Walk](walk.mp4) · [Drive](drive.mp4) · [Capture metadata](review.json)

Each clip shows the base and candidate at full size, then the central crops
side by side at half speed. Fourteen images per pass, 5 Hz sampling, 30 fps
encoding. The comparison checks all 35 pairs for equal clocks, poses, hour,
weather and resolution. Use these clips for composition and material changes.

## Reproduce

From `web/`, install the project dependencies and build with
`npm ci && npm run build:babylon`. The capture tools need Python, Pillow,
Playwright Chromium and FFmpeg with x264, drawtext, WebP and ffprobe.
Set `CHROMIUM` to use a system Chromium executable. Run the capture script from
the candidate against each respective build, with separate output folders.

```sh
python tools/babylon/rivera_weather.py /tmp/rivera-before
# Switch the served build to the candidate before the next command.
python tools/babylon/rivera_weather.py /tmp/rivera-after
python tools/babylon/rivera_weather.py /tmp/rivera-review --compare /tmp/rivera-before /tmp/rivera-after
```

To repeat the live run on a physical GPU, serve `public/` on localhost, then
open [the test route](http://localhost:8000/play.html?test=1&route=weather&quality=ultra&hour=16&weather=clear&fps=30&vehicle=gt)
on port 8000 and click **Jugar**. Leave the tab visible. The throttle releases
when the return to clear starts. The route stops after the second transition.
The test flag isolates saves and enables automatic input. The visual changes
also apply to ordinary Play.

```sh
python tools/babylon/rivera_live.py /tmp/rivera-live /tmp/rivera-live.mp4 --native
```

## Continuous GT capture

[Uncut 720p MP4](live.mp4) · [Accelerated preview](fast.webp) · [Browser timestamps](stream.json)

This Chromium run used SwiftShader on two CPU cores. It took **27:59.158**
to present 50 frames. The HUD rounds to 0 fps. The game limits each simulation
step to 100 ms, so the automatic test completed 4.57 s of simulation during
that interval. Rain was selected at 01:59.89 and clearing at 14:11.73 of the
recording. GPU queueing delays the visible response. A native GPU pass is
still needed to judge frame pacing at the 30 fps target.

The MP4 uses the actual presentation intervals, including stalls. Each packet
timestamp matches the corresponding browser timestamp relative to the first
frame within 0.5 ms. The abbreviated WebP plays the frame sequence at 9 Hz,
without timestamp holds. It only illustrates the weather change.
