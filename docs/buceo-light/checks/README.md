# Art direction follow-up to #540

Supplemental evidence for the merged runtime at `bb64a961`. These captures use the regular Play lighting path on High, WebGPU, automatic exposure, the GT and native 1280 × 720. The test harness hides the HUD and steps actual driving input. Only the pole study uses a separate inspection camera. No gameplay changes are included in this follow-up.

## Matched checks

- [Rivera at noon](high.jpg) · The F0-119 paint and road boxes give 212.9 and 133.8 median Y′, a difference of **79.1** before rounding. This exceeds 60. DA previously recorded 72.0 on High with the HUD. The [Ultra pair](../README.md) compares the first and revised builds under matching conditions.
- [Rambla at 16:00](rambla.jpg) · GT at (130, −25.5), heading 0.547 radians, following the [coastal reference](../../art/direction/rivera/play-light/README.md). Near palms and paving remain distinct. The far buildings still merge with haze and isolated crowns appear near the waterline. Check distant terrain and tree support before changing exposure.
- [Signal shadow](pole.mp4) · Six camera positions across 1.1 m, with noon sun and scene time held still. Look from the mast foot to the overhead signal's shadow on the road. The remote edge looks softer. Six samples are insufficient to rule out shimmer.

## Continuous takes with accelerated controls

[Lighting sweep](clock.mp4) · [Weather switch](weather.mp4) · [Positions and settings](timeline.json)

The simulation advances by four 30 Hz steps between samples. Each video holds four samples per playback second for inspection without interpolation, cuts or resets within the take. The time in the corner is video time. The JSON seconds field records simulation time and luma gives mean full-frame grayscale. It includes the moving scenery.

| Take | Video time | What to check |
| --- | --- | --- |
| Clock · 38.0 m | 0.00 / 1.50 / 3.75 / 6.00 / 7.50 s | Noon, 18:30, 22:00, 18:30, noon. The clock advances faster outside twilight. |
| Dusk | 1.25–3.00 s | Shops brighten first. The lamp weight rises between the 19:15 and 20:00 samples. The next block is hard to see at 22:00. |
| Return | 7.00–7.25 s | A visible jump in brightness coincides with a two-hour slider step from 16:00 to 14:00 and the car leaving shade. A finer sweep would isolate those effects. |
| Weather · 18.3 m | 0.75 / 2.00 s | The menu switches to overcast, then clear. The crossing remains readable. Sky and shadows change immediately with the preset. |

The night read by two observers, short flashes between samples, temporal shadow stability and sustained performance on hardware are still open.

## Reproduction

From `web` on this evidence branch after building the Babylon runtime, use Chromium with Playwright, Pillow and FFmpeg with libx264 and drawtext.

```sh
CHROMIUM=/usr/bin/chromium python tools/babylon/light_transitions.py /tmp/rivera-check
python tools/babylon/light_transitions.py /tmp/rivera-check --encode /tmp/rivera-media
```
