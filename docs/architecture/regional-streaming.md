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
