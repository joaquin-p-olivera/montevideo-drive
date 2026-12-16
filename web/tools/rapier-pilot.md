# F5-01 · Desktop player physics

From web/, run `npm ci && npm run build` and `npm run serve`. Open the same route
on a desktop browser. The game defaults to Rapier there. Use `?physics=js`
to compare with the lightweight model or `?physics=rapier` to force the full
model on any device. Mobile keeps its previous default. Check
`document.documentElement.dataset.physics` for `rapier`, `js`, `loading` or
`fallback` (failed startup or a module download taking over 10 seconds). Block
`rapier-pilot.mjs*` in DevTools and reload to verify JS recovery. The compat
module embeds WASM; the separate module is relative to the Pages directory
and keyed by BUILD_ID. Rebuild it with `npm run build:pilot` after edits
during watch mode.

The player integrates at 120 Hz locally (east, north, up in metres and seconds).
Rapier handles rigid-body motion. JS samples road triangles or terrain under
four wheels, computes tyre and suspension forces and keeps map collisions
outside the integrator. The render mesh stays aligned by wheelPose. Reset
after teleportation or external position corrections. The simulation runs
on the main thread. This does not change traffic, NPCs or pedestrian physics.

Run `node --test tools/*.test.mjs` and `node tools/bench-rapier.mjs`.
The benchmark replays 5 warmups and 30 timed runs of a 5-second trace on
flat ground at 120 Hz. Per-step p50 and p95 include JS calls into WASM.
The JS reference has simpler dynamics. Sub-microsecond timings can be
close to timer overhead. These numbers do not measure frame rate.

For regression checks, repeat both modes on physical PC and Mac GPUs.
Use the same scene, viewport, weather, traffic, inputs and camera, with
several warm runs and a cold load. Record revision, browser, machine, load
time, memory, frame p50/p95, FPS and input latency separately. Compare
stopping distance, turning response, sliding, kerb recovery and idle drift.
Compare against the established dry-road baseline before retuning the car.
