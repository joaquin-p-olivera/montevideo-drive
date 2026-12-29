# Solano López · Play frontage 980

Survey ID 980 identifies one apartment building. The B model was staged in #509 and shipped in Rivera Showcase in #512. Regular WebGPU Play now uses the same west elevation by default. The original boundary wall, gate, neighboring yard and party wall remain in place.

## Regular Play

Open `play.html` and visit Solano López. WebGPU Play uses the fitted facade automatically. WebGL 2 and compatibility startup retain the procedural elevation. The player spawn stays unchanged.

| [Before · procedural](play/before/views.json) | [After · default WebGPU Play](play/after/views.json) |
| --- | --- |
| ![Previous street elevation](play/before/control.jpg) | ![Single fitted elevation](play/after/play.jpg) |

[720p wipe of the two Play captures](play.mp4)

The previous procedural facade already had the same balcony layout and center grille. The visible changes are concentrated in the glazing, plaster, balcony edges and lighting. The six files total 3,594,954 bytes on disk and the engine texture count changes from 149 to 152. Both runs loaded 23 sectors with zero errors or pending sectors. File sizes do not measure GPU memory or transfer time.

The camera looks from across the road toward the building. Play loads only the three `apartments/front-plaster` meshes and the shared paint, normal and surface PNGs from the Solano model directory. These are additional resources in Play, where the atlas was previously unused. The nearer mesh uses 1,584 triangles in one batch. The three tiers total 2,842 resident triangles. The existing distance bands are 32, 78 and 260 m with 5 m of hysteresis on exit.

## Showcase reference

The following pairs document the earlier **#512** asset change in context. The reference is 15e31897, before the three GLBs were replaced. The candidate uses #512's GLBs. Both use the same PNG atlas, fixed exposure, clear weather, 16:00 and the same camera coordinates.

| [Original model](before/views.json) | [Shared-atlas model](after/views.json) |
| --- | --- |
| ![Original street view](before/street.jpg) | ![B from the street](after/street.jpg) |
| ![Original approach](before/approach.jpg) | ![B on approach](after/approach.jpg) |
| ![Original sill](before/threshold.jpg) | ![B from inside the gate](after/threshold.jpg) |
| ![Original balconies](before/balconies.jpg) | ![B balconies](after/balconies.jpg) |

The gate obscures the doorway from the sidewalk. A separate camera inside the courtyard shows the contact with the ground. The geometry test samples the two jambs and the center at both depths of the sill after terrain correction.

[Facade orbit](facade.mp4) · [Entrance traverse](entrance.mp4)

Each 1280 × 720 comparison opens with a matched WebGPU still. The moving part uses the actual GLBs in an isolated Babylon WebGL 2 scene with the same surveyed transform, neutral backing and floor. It uses 120 rendered frames per side at 24 fps. These clips show model shape and depth. For street lighting and occlusion use the 1920 × 1080 in-game images.

## Reproduce

Use Chromium and Python Playwright. Run the following from the repository root after installing the web dependencies. Set `BASE_WEB` to the built web directory from revision 15e31897 for the Showcase control. Set `PLAY_BASE` to a build of main at 53c528c1 for the previous Play facade. Omit `--web` on the Play command to capture only the current build.

```sh
(cd web && npm run build:babylon)
export CHROMIUM=/usr/bin/chromium
out=$(mktemp -d)
python -m art.technical.rivera.integration.capture980 "$out/play" --play --web "$PLAY_BASE"
python -m art.technical.rivera.integration.capture980 "$out/before" --hd --web "$BASE_WEB"
python -m art.technical.rivera.integration.capture980 "$out/after" --hd
python -m art.technical.rivera.integration.capture980 "$out" --hd --compare
```

The Play test starts a fresh browser for each side and checks the exact set of Solano model requests. The Showcase comparison checks camera placement, dimensions, network status, material and texture counts, batches, tier selection and triangle deltas. The capture harness uses SwiftShader. A native M2 run is still needed to measure startup, memory, stalls and p95 frame time on physical hardware.
