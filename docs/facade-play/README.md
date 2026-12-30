# Buceo facade and street review

Regular Play, Ultra, Chromium WebGPU with SwiftShader. The base is `652696a0` and the candidate uses the runtime from `47a55547`. The later launch-menu fix only changes how weather is applied before starting a session. The test hook fixes input and hides the interface. The game uses its normal exposure, streaming and temporal antialiasing. The apartment interiors and blind positions are procedural and do not represent particular residents.

| View | Before | After |
| --- | --- | --- |
| Diamantis balconies at 16:00 | [1080p](before/terraces.jpg) | [1080p](after/terraces.jpg) |
| Three towers from Rivera at 16:00 | [1080p](before/tower.jpg) | [1080p](after/tower.jpg) |
| Street at 22:00 | [1080p](before/night.jpg) | [1080p](after/night.jpg) |
| Coastal tree line at 16:00 | [1080p](before/coast.jpg) | [1080p](after/coast.jpg) |
| Walking at noon | [1080p](before/walk.jpg) | [1080p](after/walk.jpg) |
| Driving at 18:30 | [1080p](before/drive.jpg) | [1080p](after/drive.jpg) |

Each JPEG is a native 1920 × 1080 frame. The night view shows the contrast between the next block and the foreground. The median 8-bit grayscale value in the distant road region [894, 422, 1010, 440) rises from 13 to 24. The nearby sidewalk region [1216, 536, 1352, 628) changes from 99 to 100. Regions use pixel coordinates from the top left and Pillow's L conversion. These are display values for this camera only.

## Rain transition

Same tower camera on the candidate build at 16:00. Compare [clear](after/tower.jpg), [0.8 seconds](after/cloudburst.jpg) and [1.6 seconds](after/rain.jpg) after selecting rain. Lighting, wet surface response and rain ease over simulation time. The weather setting, traction and selection of the packed wet pavement map remain discrete. The camera stays fixed while the simulation advances.

## Routes

- [Walking MP4](walk.mp4) · [animated comparison](walk.webp)
- [Driving MP4](drive.mp4) · [animated comparison](drive.webp)

The player exits the car with F and walks forward with W. The second pass starts in the GT and accelerates with W. Measured travel between the first and last samples is 4.95 m on foot and 31.60 m in the GT. Each route has 16 native 1280 × 720 samples per revision, six 1/30 s simulation steps apart. Both full frames play first, followed by synchronized center crops at half speed. The silent H.264 files hold the 5 Hz samples in a 30 fps stream. No motion interpolation is used. Use these clips for visual review only. Measuring performance on a Mac requires a live run.

## Reproduction

Run from `web` with the project's normal build prerequisites, Chromium, Playwright, Pillow, FFmpeg and ffprobe. Set `CHROMIUM` to the browser executable if needed. Use the same capture tools on both builds. In a separate baseline checkout, copy the candidate's `tools/babylon/facade_play.py` and `tools/babylon/compare_lighting.py` into the corresponding tools folder.

```sh
# Baseline checkout
npm ci
npm run build:babylon
python tools/babylon/facade_play.py /tmp/buceo-before

# Candidate checkout
npm ci
npm run build:babylon
python tools/babylon/facade_play.py /tmp/buceo-after --weather-check
python tools/babylon/facade_play.py /tmp/buceo-review --compare /tmp/buceo-before /tmp/buceo-after
```

The capture rejects pending resources and missing tower geometry. The comparison verifies the camera or observer pose, player mode, clock, weather, travel, sampling interval and image dimensions. [Capture metadata](capture.json) lists each matched input once. The hour field uses local minutes after midnight.
