# Regional world catalog and browser streaming laboratory

This stage consumes **validated** terrain, urban and prop batches, without editing
the established game or requiring a server GPU. The regional urban workflow runs
all generation stages from staged source sheets through the catalog and browser
smoke test, and publishes an isolated static laboratory artifact.

## Reproduce from previous regional outputs

```sh
python pipeline/regional_world.py --area data/regional/buceo-adjacent \
  --urban data/urban/buceo-adjacent --props data/props/buceo-adjacent \
  --out data/world/buceo-adjacent
cd web
npm ci
./node_modules/.bin/esbuild src/world/regional-lab.mjs --bundle --format=esm \
  --target=es2022 --outfile=../data/world/buceo-adjacent/lab.js
cp lab/index.html ../data/world/buceo-adjacent/index.html
cd ..
python -m http.server 8765 --directory data/world/buceo-adjacent
```

Open http://localhost:8765/ (HTTP localhost or HTTPS is required for browser
SHA-256). The same output is a static directory: download the
`buceo-regional-world-lab` Actions artifact and serve it, or host it at a
separate experimental path. No production deploy is changed by this PR.
The lab lets you fly with WASD (Q/E changes altitude, arrows rotate), select a
sector or leave the dataset. `?radius=0` is a diagnostic mode where only the
current sector and its building dependencies are loaded.

## Catalog contract

`world.json` schema v1 lists only generated sectors. It includes the canonical
grid, unverified native vertical reference, core bounds, origins, four GLB
layers (terrain, roads/sidewalks, buildings and vegetation/furniture), feature
coverage and evidence metadata. Files are named by SHA-256 and record exact
byte counts. The catalog revision is a hash of its canonical JSON before adding
the revision field. Identical inputs yield identical package outputs; no
timestamps or paths from the source machine are included in the catalog itself.
The exporter rejects failed validations, frame mismatch, duplicate IDs,
inconsistent internal building references, mismatched named models, malformed
GLB headers and external GLB resources. It stages output atomically and will
not intentionally overwrite an existing package. The original JSON manifests
and reports are kept in content-addressed metadata files.

Whole-building ownership is still per regional batch. If an active tile
references a neighbor's building, load **only** that owner's building GLB and
show only the referenced nodes if its owner is not active. Mutual references
do not recursively pin full tiles. Cross-batch reconciliation, features whose
owners are outside the batch, incomplete height coverage (e.g. coast) and
quality review are explicit gaps, not fabricated geometry.

## Runtime

The pure planner indexes the catalog by integer tile ID and inspects nearby
grid cells rather than scanning all Montevideo every frame. A bounded radius,
max active tiles (9), max concurrent requests (2), and a provisional 32 MiB
budget of *uncompressed GLB file bytes* govern admission. It admits the full
required layer set, including owner dependencies, or reports the skipped sector.
The budget counts in-flight reservations as well as resident file sizes, not
actual GPU/JS memory; decoding, textures and GPU allocation will need separate
budgets before a production rollout.

The manager deduplicates requests by tile/layer, aborts obsolete requests,
discards and disposes results that finish decoding after cancellation, and
immediately unloads unwanted geometry. Errors stop automatic retries until
explicit retry or leaving and revisiting the sector. Because the browser may
cache hashed downloads, repeated trips need not always transfer bytes again;
there is no claim of a decoded LRU cache yet. The separate Three.js adapter checks
byte size and SHA-256 before GLTFLoader parsing, attaches local coordinates
with the canonical east/up/-north transform, recenters when far from the
origin, and disposes geometry/material/texture resources. The existing game
uses a different origin/height contract and is deliberately untouched.

## Verification

```sh
PYTHONPATH=pipeline python -m unittest discover -s pipeline/urban_tests -p test_regional_world.py
REGIONAL_CATALOG=data/world/buceo-adjacent/world.json node --test web/tools/test-regional-streaming.mjs
python -m pip install playwright==1.57.0
python -m playwright install chromium
python web/tools/smoke-regional-lab.py --world data/world/buceo-adjacent --screenshots data/world-smoke
```

CI exercises real data using headless Chromium/SwiftShader: load both cores
in turn, inspect visible building IDs including neighbor dependencies,
leave all sectors and check resource/scene counts return to zero, corrupt a
download to check checksum rejection and retry. Screenshots and numeric
diagnostic reports are artifacts. This is a functional smoke test, never a
hardware FPS benchmark. The synthetic tests also cover cancellation, stale
results, dependency admission, retry and deterministic package generation.

Remaining: test a different newly generated region; reconcile ownership across
separate batches; real high-quality facades, props, materials, LOD/instancing,
lane connectivity, collisions/physics, camera-driven production rendering,
terrain query support, water, decoded-cache/GPU budgets and real-device
performance. The existing legacy scene and custom visual assets remain intact.

## Optional Rivera south inspection

Use a scratch copy of the unpacked southern `rivera40` directory containing
`world.json` and `selection/selection.json`. The lab checks both files against
their pinned SHA-256 values before using the upgrade. From `web/`, with
`RIVERA40` set to that directory, run:

```sh
./node_modules/.bin/esbuild src/world/regional-lab.mjs --bundle --format=esm \
  --target=es2022 --outfile="$RIVERA40/lab.js"
cp lab/index.html "$RIVERA40/index.html"
REGIONAL_CATALOG="$RIVERA40/world.json" node --test tools/test-regional-{near,streaming}.mjs
python -m http.server 8765 --bind 127.0.0.1 --directory "$RIVERA40"
```

Open http://127.0.0.1:8765/?test=1&rivera40=1 and toggle **Variante PE de
Rivera**. The fixed base has 14 GLBs (11,139,584 bytes). Both prop replacements
and the building supplement share one additional reservation (179,016 bytes).
The lab retains the originals for rollback. The peak reservation of 11,318,600
bytes counts source GLBs only. Decoded arrays and GPU allocations are separate.

In `regionalLab.snapshot()`, a committed upgrade adds one logical task and
three transforms, hides two original props roots and adds two unique buildings.
Block the supplement request before enabling the variant to check that the
base stays visible. Unblock it and select **Reintentar**. Moving the camera
with `regionalLab.move(580256, 6138151.6, [0, 10])` requests a wider plan,
so the lab drops the upgrade and keeps the fixed base. **Cruce de Rivera**
returns to the starting position. This package covers only the southern pair.
The inspection does not change Play, vehicle physics or seam calibration.

### Play staging probe (no mounting)

With the same local southern fixture, from `web/` after `npm run build:runtime`
and with Playwright Chromium installed, run:

```sh
node tools/babylon/rivera-audit.mjs "$RIVERA40"
python tools/babylon/rivera-stage.py "$RIVERA40" /tmp/rivera-stage.json
```

The Python harness injects a temporary bundle only in its own local
`play.html?test=1&renderer=webgl&riveraStage=1` session. The flag alone does
nothing in the shipped game. The probe runs a separate Babylon NullEngine
on the browser thread and never attaches the decoded GLBs to Play. The
catalog and group manifests are verified before the timed samples.
Control, valid group and damaged supplement share a stationary test view.
The existing road calibration and the historical three-second test are unchanged.

Each frame pair records milliseconds through submission and through the next
animation callback. Four draws per case are a functional smoke test. Thread
CPU time covers the whole case including Play. Heap deltas can include GC.
Geometry bytes count distinct typed-array backing stores per GLB. The 179,016
byte reservation covers encoded GLBs, excluding the harness, decoder, heap
and GPU. Local intercepted responses cannot characterize network throughput.

**Mount decision.** No anchor among the 486 props lies on the calibrated
segment (X −94, Y 188.5–212). The closest is 5.245 m away. Both supplemental
building bounds end south of Y 157. The following candidates fall within
40 m horizontally of the segment and within its Y range. The position
comparison uses the fitted Play inventory and same-type obstacle centers.

| Regional ID prefix | Existing Play constraint |
| --- | --- |
| `624ee831` | The bin already has the authored marked kit and an on-foot obstacle. |
| `cbce7613` | The ash is tree-297 with a tailored crown and collision trunk. |
| `80c19c3e` | The lamp is 6 mm from a surveyed pole. Its head, pole and baked night lighting are coupled. |
| `901df4aa` | The nearest tree trunk is 0.354 m away. |
| `66f690f6` | The nearest tree trunk is 12.371 m away. |

Before a visual trial, require an approved one-to-one mapping pinned to
the world revision, GLB hash and Play core. Include the target survey ID,
an independently measured Play contact height, orientation, footprint and
clearance. GE must check the actual obstacle, door and road masks at the
target. Reject authored kits, ambiguous matches and missing anchors.
Never extend the seam correction to these sites.

A future adapter would stage only approved nodes, keep the current root
visible, then recheck the generation at the start of a render frame. A
site-level callback must suppress the original in every LOD, shadow and
reflection pass and return an undo handle before revealing the replacement.
Abort, eviction or attach failure must release staged nodes and restore
the original through that handle. QA should count visible instances in
every transition frame and compare contact, entry access, lighting and
driving traces under identical inputs. The current probe has no such handle.

One local Chromium 160 WebGL 2 SwiftShader run at 800×450 took 17 warm-up
draws to reach drained queues and three stable samples. The paused GT at
3.5 s retained 1,113 meshes, 178 textures, 2,435,334 triangles and four
contacts throughout. All cases ended with zero probe reservations, meshes
and geometries. The following short samples include normal Play work.

| Case | GLB decode ms | Stage including release ms | Thread CPU ms | Submit median ms | Next callback max ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Control | 0 | 0.5 | 95.9 | 18.25 | 44.3 |
| Valid | 85.0 + 61.3 + 3.0 | 397.9 | 680.4 | 19.85 | 14260.9 |
| Corrupt third member | 50.7 + 24.2 | 159.6 | 216.2 | 24.85 | 3158.9 |

A callback stall of 14.26 s extended far beyond the 398 ms staging interval.
The software run does not isolate GPU queueing, GC or browser scheduling.
No inference about hardware FPS or the cause of the stall is warranted.
Even the first 85 ms decode merits a split-packet or off-thread feasibility
check before any live render trial.
