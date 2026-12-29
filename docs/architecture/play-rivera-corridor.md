# Rivera and Solano in Play

The [certified Rivera crop](regional-rivera.md) overlaps Play. This experiment
uses that overlap to test a regional boundary and automatic facade selection
before moving the playable perimeter. The source is the pinned 352-sector
reference. The live expansion can advance independently.

## Try the two paths

From `web` with Node 22 or newer and the project dependencies installed, run

```sh
npm run build
node --test tools/babylon/rivera-corridor.test.mjs
node tools/babylon/verify-sectors.mjs
PYTHONPATH=tools python tools/babylon/rivera-corridor.py
npm run serve
```

The Python check uses Playwright Chromium. Set `CHROMIUM` to a local executable
if needed. Open the following paths on localhost or on Pages after deployment.

- Control at `play.html?test=1&renderer=webgl`
- Pilot at `play.html?test=1&renderer=webgl&corridor=rivera`

Inspect `study.stats().facades` and the request for `sectors/rivera-<sha256>.json`.
Removing the corridor option restores ordinary Play. The patch requires
stable Play, the sector core, a secure context for Web Crypto and test mode.
It stays out of Showcase and the separate Solano and paired studies. An HTTP
error, timeout, digest mismatch or incompatible core leaves both layers off.

## Contract for GE

The sector builder uses the regional planner and validates the source grid,
world revision, local mesh digest and bytes of each consumed GLB. A new city
export needs a matching regional reference. The builder fails on a stale
pair. The sector index points to a single content-addressed patch. Version 1
carries the Play core identifier, grid, GLB axes, vertical reference, regional
revision, square center and half width, sector bounds, origins and building
dependencies. Five outside owners supply 27 distinct building references.
Only the certified 300 m square has complete ownership. The eastern tiles
still report 18 missing references outside the crop.

Subtract (580350, 6137950) from EPSG:5382 east and north for Play. Decode
GLB east, up, negative north before this subtraction. The existing renderer
applies its own camera origin once. Building rows contain the first wall
vertex, local building ID, regional building ID and owner sector.

The concrete crossing at easting 580256 spans northings 6138138.5 to
6138162. The regional road sits 0.601 to 0.715 m above Play. Linear
interpolation between 25 controls gives a 3.35 mm RMS difference and
9.63 mm maximum on 23 withheld half-metre samples. These measure agreement
with Play. The municipal vertical datum remains unverified.

Reject a gap over 1 mm between the two regional roads or a withheld error
over 10 mm. Only insert a shared edge point when its calibrated height is
within 5 mm of the original face. Replace 86 crossing faces using 82 added
vertices, with 164 net triangles. Existing materials, tyre sampling, marks
and collisions retain their original sources. Terrain, traffic and streaming
beyond Buceo remain separate GE integration work.

## Visual review for PE and TA

Match both ends of each complete street-facing wall strip to one regional
vertical wall within 15 cm in plan. Discard ambiguous building assignments,
towers and authored elevations including Solano 980. Panel cuts, special
walls and access geometry retain priority at runtime. The existing procedural
rules supply the details. The match establishes wall location and ownership,
without asserting photographic evidence for individual fixtures.

In the WebGL check, 82 matches on 51 buildings yielded 81 eligible strips,
155 sliding frames, 88 layered bays, 107 canopies, 22 Juliet rails and
15 parapets. The control and the pilot retained 79 mapped panels, 2,416
openings and 919 entrances. The patch was 16,989 bytes in the local build.

The scripted three-second crossing finished at the same XYZ in the control,
pilot and corrupted-patch runs. Scene triangles rose from 2,449,870 to
2,455,618. Before wider use, check oblique views, lighting, reverse travel,
contact and memory on the target Mac at 1080p. These counts do not predict
GPU performance.
