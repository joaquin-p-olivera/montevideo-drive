# Regional vegetation and street furniture

Generates georeferenced object instances, reusable illustrative GLB proxies and an inspection queue for regional batches across Montevideo. It does not change the current viewer, rich existing prop models, photos, traffic simulation or Codex's visual overrides.

## Inputs and placements

- Municipal WFS layers: trees, palms, luminaires, bus stops, domestic containers and bicycle racks (exact layer names in `regional_wfs.py`). Municipal crossings are acquired for a future road/network stage; they are not automatically physical signals. Optional expanded layers can be explicitly unavailable (HTTP/network failure), not falsely zero-confirmed. If and only if the live container catalog is unavailable, use the pinned legacy Buceo municipal-derived container snapshot with original global XY, source revision and review flag. Do not claim it is current municipal inventory.
- Shared contextual LAZ from regional urban processing, classified vegetation (3/4/5) and class-2 ground. A 0.5 m canopy-height raster uses nearby measured ground with a bounded 32 m radius; crowns are sampled within a small circle at the municipal tree/palm position, with estimated radius. Municipal-only plants are retained with a clearly indicated height estimate or supplied inventory height and flagged for review if LiDAR cannot corroborate them. The 2024 cloud and municipal inventory may have different dates. Additional canopy-only maxima are inferred candidates, not surveyed trunks or species. Suppress near municipal vegetation (including palms) and other inferred peaks.
- Whole footprint geometry and municipal road/sidewalk polygons from the same regional batch. Positions inside buildings and canopy peaks inferred on roads are not drawn. Confirmed point sources can be snapped onto an actual sidewalk within a small per-type limit; both original position and shift are recorded. Containers may sit near the roadway edge, not in the interior of a carriageway. Never place a prop over an undefined terrain height. Surface-aware Z adds the same road/sidewalk offsets as the earlier meshes.
- Assign each point to exactly one sector after placement using the canonical half-open grid. Halo objects can suppress duplicate vegetation across the shared edge. No duplicate source IDs or coalescing same-type points after placement. Stable IDs are hashes of layer plus source feature ID; for transient GeoServer IDs the source coordinate is hashed instead. These are **not official permanent municipal asset IDs**; changed datasets may require migration.

## Spatial conflict resolution

The regional builder and municipal refresh use the same placement policy.
Run the command below on a validated urban batch. The regional recipe
fingerprint includes `regional_props_spatial.py`, so changing the policy
invalidates stale build caches. Certified packages remain immutable.

1. Reserve the valid inventory, including obstacles in the processing halo.
   Municipal vegetation gets priority over movable furniture. Within a
   group, stable IDs break ties. Consider inferred canopy peaks last.
2. Check ground footprints using conservative circles around the preview
   models, independent of yaw. A container needs a 0.98 m radius, a shelter
   1.58 m, a rack 0.39 m, a stop sign 0.16 m and a lamp post 0.10 m.
   Trees and palms reserve the scaled trunk radius with a 0.15 m minimum.
   The existing 0.95 m trunk spacing, 0.35 m same-kind spacing and 0.15 m
   building clearance still apply as minima. Overhead arms and foliage
   are outside this ground-level check.
3. For municipal furniture colliding with a building, another object or
   the road, search the nearby sidewalk polygons. Inset by at least 0.20 m
   or the footprint radius, whichever is larger. Subtract buffered buildings,
   roads and reserved positions. Evaluate the closest point on each remaining
   component. A move may leave its initial obstacle but cannot cross another
   building or roadway, change sector, exceed 2.5 m (3.5 m for a stop), or
   land on missing terrain. Existing curbside container positions are allowed
   up to 3 m inside the road. Deep road placements remain excluded.
4. Reject possible duplicates and unsupported moves. Distinct viable
   components within 0.10 m of the shortest shift are ambiguous. If a shelter
   cannot fit, try the smaller stop marker and preserve the reported shelter
   with `shelterWithheld` and a review flag. No new furniture is inferred from
   canopy peaks or the legacy container fallback.
5. Validate the final placement and recompute the shift independently.
   Composition also checks ground clearance against neighboring packages,
   including frozen neighbors. Pairs of legacy packages retain their original
   duplicate checks.

Inspect `report.json` for correction and failure counts. In `review.json`,
`spatialCorrections` lists inferred adjustments, `unplaced` gives the original
conflict and any repair failure, and `placedRequiringReview` includes adjusted
containers and withheld shelters. `sourcePosition` and historical `positionXY`
hold the inventory coordinates. Use `worldPosition` for the rendered point
and `sourceShiftM` for its displacement. Refresh comparisons use rendered XY,
so a height-only change is excluded from the moved count.

These radii and limits are preview assumptions. A geometric fit does not
establish the surveyed location, pedestrian clearance, accessibility, or
vehicle clearance. Review the candidate before promotion.

## Pedestrian clearance and navigation

Every regional prop build also generates a planar sidewalk mesh. This
includes both regional generation and isolated municipal refreshes. The
geometry represents possible **pedestrian center positions** for a 1.20 m
wide simulation profile. It excludes roads, buildings, ungrounded terrain
cells and ground-level prop footprints. The solver uses a 0.605 m inset
and rounds obstacle buffers outward to cover chord error and millimetre
quantization. A second check reconstructs triangles in world space and
rejects insufficient clearance against sidewalk edges, buildings and props.

### Placement decisions

Reserve halo obstacles and fixed evidence first, then consider surveyed
furniture before previously adjusted estimates. Within a local window
extending 5.75 m each way, check whether an exclusion disk splits a
connected region into multiple pieces reaching the window boundary. This
detects a blocked stretch even when a detour exists around the block.
Also protect the ends of reviewed zebra crossings.

Try nearby sidewalk margins in order of distance to the original source,
respecting the existing movement limits, sector ownership, clearance,
height sampling and intervening barriers. A successful correction updates
both the preview and manifest. If no sampled alternative works, withhold
an estimated furniture placement. Keep fixed obstacles and unadjusted
surveyed positions in the model and carve them out of the mesh. The
greedy local test can miss dead ends and does not optimize a citywide
route. Previously unplaced records are never treated as measured obstacles.

Inspect `report.json` under `pedestrian` for counts and `review.json` under
`pedestrianDecisions` for the object, previous position, reason, action
and any replacement XY. Withheld records retain their original coordinates
in `unplaced`. The 1.20 m threshold is a simulation assumption. The
mesh does not establish regulatory accessibility, surface quality, grade,
step-free access or the safety of a real-world route.

### Reading the data

Read `pedestrianNavigation` in a sector's existing `props.json` metadata.
Treat older manifests without the field as unknown. All indices are zero-based.

- `verticesLocalMm` stores east/north pairs in millimetres relative to the
  sector origin. Divide by 1,000 before adding the origin in EPSG:5382.
  `triangles` stores vertex indices. Connect faces across shared edges only.
  Sample heights from terrain separately.
- `borderEdges` stores [side, triangle, vertex A, vertex B].
  `portals` stores [side, local triangle, neighboring sector, neighboring
  triangle, start, end]. The interval runs along the shared side in local
  millimetres, increasing east or north. Links are reciprocal and limited
  to positive-length overlaps within the same rebuilt package. An isolated
  border edge is never permission to enter an unverified neighbor.
- `rampSegments` stores clipped municipal survey lines in world metres.
  `reportedRamps` applies to the **entire** source segment. Deduplicate
  by `sourceId` across tiles. Null means unknown. `surveyStatus` distinguishes
  an unavailable layer from a successful query without local observations.
  The survey supplies no exact curb-cut points.
- `junctions` contains street intersections and inferred corner locations
  on nearby sidewalk polygons. `reviewedCrossings` references orthophoto
  evidence in `evidenceSites`. Neither implies a traversable road link.
  Navigation data is for later gameplay integration. No NPC behavior or
  published asset is switched by generating it.

### Combined pedestrian network

After seam and ownership validation, `regional_compose.py` writes a
content-addressed `world.json → pedestrianNetwork` descriptor if any sector
has navigation. The revision and archive cover that JSON file. Independent
packages keep their original hashes. An entirely legacy world keeps its
previous format. Rebuild sectors in `missingSectors` to extend coverage.

Read the overlay for the **same world revision** as the sector meshes.
For schema 1, use this routing order.

1. In each covered sector, remove the zero-based face IDs listed under its
   entry in `blockedTriangles`. Recomposition checks the 0.60 m center
   clearance against all supplied building footprints and prop radii,
   including those across package boundaries. A conflict excludes the
   entire face. Join remaining triangles only along a shared indexed edge.
2. Use the combined `portals` in place of local portal lists. Each row is
   bidirectional. Both `a` and `b` are [sector ID, triangle index]. The
   `side` is east or north on A. `intervalMm` is the shared run along that
   side in local millimetres. Route through its midpoint or use the interval
   for path smoothing. The meshes already account for body width. A point
   contact or a missing sector cannot form a portal.
3. Treat `crossings` as conditional edges. The two ends of `pathXY` lie
   in A and B respectively, in EPSG:5382 metres. Hold at the departure
   point until gameplay grants a traffic gap. A `pedestrian-signal` also
   requires a live walk phase for `signalId`. An `unknown` control needs a
   runtime policy. Nearby junction signals only provide context. No row
   supplies right of way, signal timing or an accessible route.
4. Enable `inferred-corners` only by explicit simulation policy. These are
   proposed routes, with municipal `junctionIds` for review. A
   `reviewed-zebra` references the orthophoto site by ID. Neither basis
   certifies legal status or safety. Never route through `review` entries.

The inference pairs angular neighbors 4–20 m apart at 45–135 degrees,
avoids diagonals near the junction center and offsets each chord 2.5 m
outwards. Reverse municipal records share a proposal. Both kinds of
crossing need one continuous road span through the center, a usable
landing on each bank within the 4 m search allowance and a clear 1.20 m
corridor on the emitted road and sidewalk GLBs. Surface unions allow
2 mm for numerical seams. Median gaps and overlapping alternatives are
held for review. The checks are horizontal. Grades and curb heights
need separate validation.

A crossing signal must match one route uniquely within 3 m of its center.
The two `rampEvidence` lists reference survey segments within 3 m of each
landing. Counts apply to the full segment, including when clipped into
several sectors. Empty evidence may reflect missing survey coverage.
`accessibility` remains unknown.

The `stats` component counts are cumulative. Start with separate tiles,
join sidewalk portals, add reviewed crossings, then include simulations.
These are undirected connectivity estimates with each class of crossing
assumed open. They do not predict live NPC movement.

## Evidence vs geometry

- `signals.json` and `crosswalks.json` already contain globally georeferenced, reviewed references. The new sector manifest includes matching real sites, with their known OSM/Mapillary or orthophoto provenance. A confirmed *site* does not establish exact pole coordinates, hardware count or orientation: these are deliberately non-renderable until the reviewed geometry/paint stage is migrated. No heuristic traffic lights, signs, parked cars, benches or invented objects are generated.
- Lamp height, prop dimensions and orientation can be generic estimates. Bus-shelter preview is used only where the WFS field reports a shelter; otherwise a marked pole proxy is shown and evidence status retained. Preview GLBs share one prototype mesh per variant, use lightweight generic geometry, and are not material/appearance validation. The existing Three.js models can be reused later via the `prototype`/kind and instance descriptor rather than embedding bespoke meshes in every sector.

## CLI

Run after the regional area and urban generation (with `--write-cloud` and the current WFS layer list). The generator uses the existing contextual point cloud and WFS cache, not the four original LAZ again.

```sh
python pipeline/regional_props.py --area data/regional/buceo-adjacent \
  --urban data/urban/buceo-adjacent --out data/props/buceo-adjacent --require-validation
```

Each sector gets:
- `props.json`: versioned instances, world EPSG:5382 coordinates, local east/north/native-Z, one owner, origin, evidence and source position, dimensions/height, directional estimate and prototype key.
- `props.glb`: geometry-only preview; nodes reuse shared prototype meshes. GLB coordinates east/up/-north as elsewhere.

Batch `report.json` contains source and placement counts, evidence categories, rejected/suppressed objects, maximum source displacement, duplicate IDs and grounding validation. `review.json` records the cases requiring verification and the known non-renderable sites. Validation checks owner, finite coordinates, native terrain/surface height, bounded source shifts, placement conflicts and unique identities; it is not proof of exact individual furniture or canopy appearance. Full town-scale cross-batch deduplication needs additional persistent identity handling.

The live regional urban workflow generates the preceding terrain and urban batch, runs the new stage, uploads the instance manifests, generic GLB proxies, selected municipal WFS snapshots and reports. The production deploy is unchanged.

Next: regional photo-based attributes (facades, street-sign placements, markings), curbs/traffic network and runtime streaming with shared high-quality instanced models, rather than per-object bespoke GLB assets.

### Batch geometry performance

Placement and validation share a single geometry context per reconstruction
batch. The 15 cm building clearance is buffered once, road and sidewalk
surfaces use prepared GEOS predicates, and the 20 cm sidewalk inset / 20 cm
building clearance / 10 cm road clearance intersection is constructed lazily
only when a candidate needs to move. Curb boundary geometry is also lazy.
The local repair pass also uses a spatial index of reserved positions.

The regression test in `pipeline/urban_tests/test_regional_props.py` uses the
previous per-candidate geometry queries as a reference, comparing exact
positions, reasons, ownership, and all allocated instance records on a
deterministic synthetic dense block. It prints `PROPS_PLACEMENT_BENCHMARK`
for comparison in CI; timings are informative, not a correctness threshold
or a claim about complete regional reconstruction speed. The existing
regional workflow still regenerates and validates real regions separately.

Existing certified regional packages are not regenerated in place by this
change. Because the code is part of the regional recipe fingerprint, new
packages use the new recipe; freeze certified packages explicitly when
expanding a target rather than changing their provenance.
