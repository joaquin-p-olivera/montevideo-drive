# F1-12 · Regional facade lab

This export contains detached street-facing modules for review. Keep the
certified shells, handmade Buceo fronts, collision meshes and renderer
unchanged. Overlaying the modules on an intact shell would occlude the
recessed panels. PE needs to decide how to replace corresponding shell
faces and which manual assets take precedence before production use.

## Reproduce

Use the regional Python dependencies, a restored #66 world (see
regional-growth.md), and observations.json from the Regional Mapillary
wall measurements workflow. The lab workflow reads run 49678657894 by
default. Preserve inputs before Actions retention expires. Supply a fresh
run ID on dispatch if the observations have expired. After world archive
expiry use the local commands with the verified backup.

```sh
PYTHONPATH=pipeline python -m unittest discover -s pipeline/pbr_tests -v
python pipeline/regional_pbr.py --world data/world --revision "$REVISION" \
  --observations data/evidence/observations.json --out data/lab
npm install --prefix data/check --ignore-scripts --no-audit --no-fund gltf-validator@2.0.0-dev.3.10
NODE_PATH=data/check/node_modules node pipeline/pbr_tests/validate.cjs data/lab
```

## Contract

* facades.json records schema, world, observation and export revisions.
  Recompute SHA-256 on regional_world.encoded without revision to verify
  the manifest. Each nonempty owner sector supplies two self-contained
  glTF 2.0 binaries with byte lengths, hashes, primitive and triangle counts.
  Empty sectors remain explicit with no binary. Each primitive batches one
  material. A wall's ranges per LOD use zero-based primitive and firstTriangle
  with count in triangles in that primitive's index buffer.
* Origin is [east, north, elevation] in EPSG:5382 and native municipal
  LiDAR height (datum unverified). Bounds are the owner tile bounds.
  Buildings can extend beyond them. Add local X to east, subtract Z from
  north, add Y to elevation. Both meshes use the same frame. baseLocal
  is the bottom left facing the wall from outside. right is the local
  unit vector along the facade. Size uses owner footprint length and
  estimated building height above the mesh minimum. Slopes, roof cuts
  and changes in height within one footprint are approximate.
* Only likely-street segments with matching owner geometry qualify.
  Review exclusions are keyed by wall ID. Candidate rectM values use
  [along, sill, width, height] in metres from the lexicographically first
  endpoint. For reverseAlong, the left edge in local facade coordinates
  is widthOfWall - along - widthOfOpening. Retain fitting candidates first.
  Fill free bays with procedural windows and at most one synthetic entry
  per building. A missing or rejected candidate can lead to a synthetic
  bay. Neither status implies verified geometry or navigability.
* Near modules cut openings, recess panels by 13 cm and add frames, sills,
  mullions, door hardware, garage ribs and cornices. Far modules keep flat
  panels in the same positions. Glass is opaque tinted PBR for this pilot.
* Embedded 256-square PNGs repeat once per metre along both UV axes.
  V decreases upwards. Base color uses sRGB and multiplies linear vertex
  tints. Tangent-space normals and ORM (R occlusion, G roughness, B metallic)
  are linear. All patterns are procedural. Wall tint and material estimates
  trace to the Mapillary observation by wall ID. See the source IDs for
  visual review and attribution before any publication.

## F1-13 · Architectural details

![Inspection render of three detached facade modules](regional-pbr-details.jpg)

The Blender inspection render shows the lower floors of three modules side
by side, reoriented for comparison. From left to right these are Ciudad
Vieja (b39c3f995dc51a54eaca1945), Centro (e288429da31811f10f7675f6) and
Buceo (8eb9c85e754eafa9e2487235). This is a lab setup with neutral light.
The game still uses its existing buildings.

### Reproduce the pilot

The second pass reads the #82 facades.json, so it also works offline
without the world archive after exporting the base lab. Keep the
regional-facade-lab and regional-facade-details artifacts separate.

```sh
python pipeline/regional_pbr_details.py --lab data/lab/facades.json \
  --context pipeline/reference/regional_facade_context.json --out data/details
PYTHONPATH=pipeline python pipeline/pbr_tests/check_details.py data/lab data/details
NODE_PATH=data/check/node_modules node pipeline/pbr_tests/validate.cjs data/details
```

For other sectors or a new survey, refresh the context first and give
the new file to --context. Context checks bind it to the world and observation
revisions and the set of reviewed wall IDs. The source views can change.

```sh
python pipeline/regional_pbr_context.py --lab data/lab/facades.json \
  --observations data/evidence/observations.json --out data/context.json
```

### Provenance and limits

The pilot snapshot was derived on 2026-12-15 (Montevideo) from the
[Intendencia de Montevideo WFS](https://montevideo.gub.uy/app/geoserver),
layers mapstore-base:cb_v_mdg_accesos_puerta and
mapstore-tematicas:ic_v_ce_permisos_construccion_geom in EPSG:5382.
Only placement offsets and permit flags keyed to the lab survive.
The permit view has repeated GIDs. The reader rejects incomplete batches
and requires a smaller query area when a page is saturated.

* Match on parcel among surveyed buildings. Reject shared parcels, points
  over 3 m away and corner ties within 0.5 m. Select one access per building.
  Preserve camera candidates. Try projecting directly, then use a free bay
  within 1.5 m. Record both perpendicular distanceM and along-wall offsetM.
  Of 48 matching access hints, 24 used the projected position, 23 used
  a nearby bay and one kept its procedural placement. The measured
  coordinate represents an address point, not a surveyed door outline.
* A commercial destination in any permit on that parcel allows one
  shop module, preferring a front with a door. This gives 27 display
  windows across 18 modules. No business name or current use is inferred.
* The three district profiles are art direction for known pilot sectors.
  Other sectors use neutral defaults. Base tint and estimated material
  trace to Mapillary. Rail types, ornament, roller shutters, balcony
  stacks, grilles, canopies and cornices are deterministic design choices.
  No extra objects are labeled photo detections.
* The detailRevision 1 extension records architecture.cutLocal in sector
  coordinates, lower left first, counterclockwise facing the facade.
  Use nearRectM for the lowered display or balcony threshold when present,
  otherwise rectM. The far proxy keeps the original window sills. Both
  LODs share the updated entrance placement and cut outline. Validate
  real shell contours, roof edges, adjacent projections and streaming
  before integration. PE retains manual overrides and shell ownership.
* The detailed pass packs linear vertex colors as normalized RGBA8
  and uses 16-bit indices where possible. In this pilot both LODs have
  fewer bytes than their baseline. Near triangle count rises about 9.5%.
  File sizes cannot predict frame time or GPU memory.

## F1-14 · Surface wear, service equipment and photographic cues

![Near modules with procedural wear and utilities](regional-pbr-finish.jpg)

This Blender comparison uses the same three modules, lighting and camera
as F1-13, with the offline procedural pass. The online pilot additionally
checks original Mapillary views in memory. The game and its collision meshes
are unchanged.

### Reproduction

Install the regional dependencies, SciPy, Pillow, Playwright, Chromium
and the locked web dependencies. See the regional-pbr workflow for
the hosted pilot. The first command requires MAPILLARY_ACCESS_TOKEN
in the environment, the restored world and matching evidence.

```sh
python pipeline/regional_pbr_survey.py --world data/world --details data/details/facades.json \
  --observations data/evidence/observations.json --out data/survey.json
python pipeline/regional_pbr_finish.py --details data/details/facades.json \
  --survey data/survey.json --out data/finish
PYTHONPATH=pipeline python pipeline/pbr_tests/check_details.py data/details data/finish
NODE_PATH=data/check/node_modules node pipeline/pbr_tests/validate.cjs data/finish
CHROMIUM_PATH=$(command -v chromium) python pipeline/pbr_tests/check_lod.py data/finish
```

To work offline skip the first command and omit --survey. Save survey.json
with the input detail manifest for reproducibility. The hosted artifact
regional-facade-finish includes the survey and the finish directory.
Byte-exact far regeneration requires the same generator and image encoder
as the input lab. Generate both passes in the same environment.

### Evidence and placement

* Reuse source IDs from eligible walls. Require solved camera rotation,
  terrain support and unobstructed plan-view rays. Rectify luminance
  at 24 samples/m below 12 m, rejecting undersampled patches. Normalized
  template matching looks for a pale case with a dark fan or a narrow
  vertical run. A separate test compares base brightness with the band
  above it. Shadows, traffic, architectural trim and unknown occluders
  can all produce false positives. A dark base cannot establish moisture.
* Keep at most one pair per cue and wall, with separate image IDs,
  positions at least 2 m apart and dates no more than 90 days apart.
  Condenser centers must agree within 28 cm. Vertical runs must agree
  within 14 cm horizontally and 1.2 m vertically. Base ratios may differ
  by at most 0.12. The survey contains candidate positions and image IDs.
  No photo, signed URL or token is written. Use Mapillary to review
  imagery with attribution. This pilot does not measure precision or recall.
* Coordinates in finish.fixtures[].rectM and survey centerM are measured
  rightward from baseLocal facing the wall, in metres. This differs from
  the sorted-endpoint coordinates of opening.rectM. Block the detailed
  rectangles plus room for balconies, awnings, sills and other fixtures.
  Photo candidates can guide the location of a procedural object. A
  vertical run is only a hint for a downpipe. The source field preserves
  the distinction. Meters, cables, roof coping and scuppers use procedural
  rules. Roof details stop at the edge because these panels have no surveyed
  roof surface. Check roof and neighboring shell fit before integration.
* Near masonry uses periodic chips and streaks in the base, normal and
  ORM maps. Vertex colors modulate staining at the foot, below the roof
  and along drains. The far GLB must remain byte-identical to F1-13.
* The Chromium lab uses Three.js GLTFLoader and a 40 m test LOD threshold.
  It checks indexed corner positions, lowered thresholds and coincident
  endpoints of the same building. The 9/60/9 m camera sequence verifies
  visibility and submitted triangle counts. It does not benchmark frame
  time, inspect all sight lines or test the production streaming system.
