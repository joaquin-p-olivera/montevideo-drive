# Solano López · building 879

[Walk along the window](walk/compare.mp4) · [Turn from Rivera in the GT](drive/compare.mp4)

| View | Prior facade | El Ceibo | La Orilla |
| --- | --- | --- | --- |
| Front at 16:00 | [Control](before/front.jpg) | [Café](after/front.jpg) | [Bookshop](books/front.jpg) |
| Front at 21:30 | [Control](before/night.jpg) | [Café](after/night.jpg) | [Bookshop](books/night.jpg) |
| Threshold at 45° | [Control](before/threshold.jpg) | [Café](after/threshold.jpg) | [Bookshop](books/threshold.jpg) |

## Try the scene

Build in `web` using `npm ci` and `npm run build`, then serve `public` on localhost.
Open `play.html?rivera=showcase&quality=ultra&renderer=webgpu&vehicle=gt&weather=clear&hour=16&fps=30&temporal=1&storefront=coffee`.
Replace `coffee` with `books` for the alternate tenant or `off` for the original frontage. The tenants share a single bay on the return beyond the corner. The normal game keeps the existing facade.

## What to inspect

- The camera moves 5.4 m parallel to the storefront, 3 m out at a nominal eye height of 1.65 m. Check the foreground mullions against the shelves and the street reflection. The entrance is on the left at El Ceibo and the right at La Orilla. The walk is a scripted eye-level pass, without a player animation or return leg.
- The GT follows real vehicle inputs for the right turn. The early sightlines at ticks 34 and 108 cannot establish door or sill quality. At 166 and 170 the approach is oblique and trees obscure the frontage. Look left as the GT clears the junction. The mirror selects the new shop for ticks 180–222, 22 of 60 frames. The glass uses a local probe outside that selection. A single planar capture serves the display and the recessed door with a depth offset.
- The active kit uses three levels with a shared material pair. The sidewalk, physics and navigation are unchanged. The doors are visual only.
- The supplemental low oblique camera is 1.20 m high. It checks the final stone return below the pavement. The walk, GT and head-on frames document the preceding fit. The final adjustment extends only the bottom row of vertices down 25 cm. It leaves the walking surface and top of the step unchanged.

## Reproduce the evidence

Use Chromium with SwiftShader, Playwright for Python, Pillow, FFmpeg with libx264 and ffprobe. Run these commands from `web` after building. Keep the same browser and revision for each pair.

```bash
export CHROMIUM=/usr/bin/chromium
work=$(mktemp -d)
out="$work/result"
for shot in drive walk stills sightlines contact; do
  python tools/babylon/solano_capture.py "$work/before" off --mode "$shot"
  python tools/babylon/solano_capture.py "$work/after" coffee --mode "$shot"
done
for shot in stills contact; do
  python tools/babylon/solano_capture.py "$work/books" books --mode "$shot"
done
for shot in walk drive stills; do
  python tools/babylon/solano_pairs.py "$work" "$out" "$shot"
done
```

## Capture record

The GT control used the original street with the recorder from `e940a04`. The candidate and pedestrian comparisons used the recorder with the streaming fix from `529004d`. The contact series uses the combined build with the pedestrian hooks from #439 and the footing change in `3b5417a`. A rerun on a newer revision can differ in moving actors. The audit files record the actual paired camera, clock, rendering settings, source digests and mirror selection.

The source frames are native 1280 × 720 for motion and 1920 × 1080 for stills. Exposure is fixed at 1.20 for these comparisons. Both sides run with temporal filtering, a clear sky, 100 cars and 200 pedestrians. Each one-way H.264 pass contains distinct frames at 30 Hz, with two simulation ticks between samples. Each comparison plays both passes and then their synchronized halves. The smaller GIFs are previews. This offline test does not establish sustained frame rate or thermals on a Mac.
