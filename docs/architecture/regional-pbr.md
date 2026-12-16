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
