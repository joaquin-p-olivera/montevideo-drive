# Buceo desktop game

Open the site root with a fine pointer and WebGPU. The launcher redirects to
`play.html`. A missing GPU API keeps WebGL at the root. A failed game import,
device initialization or first presentation returns to `?renderer=three`
without retrying WebGPU. This covers startup only. Device loss during play
is a separate recovery problem.

- `?renderer=babylon` explicitly requests the game on a WebGPU browser.
- `?renderer=three` requests the previous WebGL game.
- `babylon.html?renderer=integral` is the independent measurement lab.
- Legacy diagnostics, unrecognized query keys, coarse pointers and root
  test URLs stay on WebGL. The desktop harness uses `play.html?test=1`
  for deterministic frame stepping with game saves disabled.

## Playing

Click Jugar or Continuar to start and unlock sound. Use the arrow keys or WASD,
Space to brake, H for the horn, F to leave or enter the vehicle, C for drone,
Q/E for altitude, M for the map, T for taxi, K to cancel, N for day/night
and V to hide the HUD. Esc opens settings and pauses driving. The map and a
hidden tab also suspend simulation and audio.

The initial budget is 30 FPS and at most 1920 × 1080 with 60 traffic vehicles
and 100 pedestrians. The menu controls resolution, pacing, density, effects,
time and weather independently. These are targets, not measured throughput.
The Babylon game stores checkpoints under `montevideo.babylon.game.v1` in
local storage. It keeps the previous game and benchmark saves intact. Resume
restores a validated stationary pose, exploration mode, destination or taxi
progress and environment. Traffic is regenerated. Starting over clears the
checkpoint and keeps graphics preferences.

## Verification

From web/ after installing dependencies and building the application, run

```sh
node --test tools/babylon.test.mjs tools/babylon/*.test.mjs
python tools/babylon/desktop.py /tmp/desktop
for engine in three babylon
do
  python tools/babylon/migration.py /tmp/paired "$engine"
  python tools/babylon/migration.py /tmp/paired "$engine" --motion
done
python tools/babylon/migration_films.py /tmp/paired /tmp/films
```

Use an empty output directory for each revision. The capture scripts require
Playwright Chromium, Pillow and FFmpeg. They compare six 1080p views and two
720p paths at fixed camera poses. The WebGL Ultra and WebGPU High presets use
different effects. Compare coverage, materials and geometry visually.
Software rendering and the edited camera sequences cannot measure hardware FPS.
Babylon owns drawing. Several shared CPU-side gameplay and geometry modules
still depend on Three.js.
