# Regional vegetation and street furniture

Generates georeferenced object instances, reusable illustrative GLB proxies and an inspection queue for the same two validated Buceo sectors. It does not change the current viewer, rich existing prop models, photos, traffic simulation or Codex's visual overrides.

## Inputs and placements

- Municipal WFS layers: trees, palms, luminaires, bus stops, domestic containers and bicycle racks (exact layer names in `regional_wfs.py`). Municipal crossings are acquired for a future road/network stage; they are not automatically physical signals. Optional expanded layers can be explicitly unavailable (HTTP/network failure), not falsely zero-confirmed. If and only if the live container catalog is unavailable, use the pinned legacy Buceo municipal-derived container snapshot with original global XY, source revision and review flag. Do not claim it is current municipal inventory.
- Shared contextual LAZ from regional urban processing, classified vegetation (3/4/5) and class-2 ground. A 0.5 m canopy-height raster uses nearby measured ground with a bounded 32 m radius; crowns are sampled within a small circle at the municipal tree/palm position, with estimated radius. Municipal-only plants are retained with a clearly indicated height estimate or supplied inventory height and flagged for review if LiDAR cannot corroborate them. The 2024 cloud and municipal inventory may have different dates. Additional canopy-only maxima are inferred candidates, not surveyed trunks or species. Suppress near municipal vegetation (including palms) and other inferred peaks.
- Whole footprint geometry and municipal road/sidewalk polygons from the same regional batch. Positions inside buildings and canopy peaks inferred on roads are not drawn. Confirmed point sources can be snapped onto an actual sidewalk within a small per-type limit; both original position and shift are recorded. Containers may sit near the roadway edge, not in the interior of a carriageway. Never place a prop over an undefined terrain height. Surface-aware Z adds the same road/sidewalk offsets as the earlier meshes.
- Assign each point to exactly one sector after placement using the canonical half-open grid. Halo objects can suppress duplicate vegetation across the shared edge. No duplicate source IDs or coalescing same-type points after placement. Stable IDs are hashes of layer plus source feature ID; for transient GeoServer IDs the source coordinate is hashed instead. These are **not official permanent municipal asset IDs**; changed datasets may require migration.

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
No source position, snapping threshold, duplicate rule, terrain sample,
heading, or preview mesh policy is intentionally changed.

The regression test in `pipeline/urban_tests/test_regional_props.py` uses the
previous per-candidate placement algorithm as a reference, comparing exact
positions, reasons, ownership, and all allocated instance records on a
deterministic synthetic dense block. It prints `PROPS_PLACEMENT_BENCHMARK`
for comparison in CI; timings are informative, not a correctness threshold
or a claim about complete regional reconstruction speed. The existing
regional workflow still regenerates and validates real regions separately.

Existing certified regional packages are not regenerated in place by this
change. Because the code is part of the regional recipe fingerprint, new
packages use the new recipe; freeze certified packages explicitly when
expanding a target rather than changing their provenance.
