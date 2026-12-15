# Regional urban reconstruction

Builds on the validated regional terrain and contextual LAZ files. This experimental pipeline does not modify the existing Buceo web assets or enable streaming.

## Batch & provenance

Use a small contiguous rectangular set of sectors (maximum 16). The shared halo makes it possible to see whole buildings and actual street connections. WFS requests are in EPSG:5382, scoped to the batch context, paginated and checked against the server count when known. The archived layer responses include parcels, road centerlines, sidewalks, blocks, parks and selected other city layers. Some layers are acquired for future detail rather than meshed here.

The context LAZ for reconstruction combines the already-clipped per-sector inputs. Geometric overlap is assigned to the first context in stable sector order, avoiding repeated points from the same source selection. This assumes the validated contextual inputs include all their selected sheet data in their overlapping bounds. The raw native vertical Z and per-sector southwest XY origins are retained.

## Buildings

LiDAR class 6 is rasterized at 0.5 m, morphologically cleaned, intersected with municipal parcels, and small gaps are closed. The boundary of a processing context is not accepted as a real footprint edge. Candidate overlaps are resolved in deterministic largest-first order. Each resulting footprint has a normalized, centimetre-precision geometry hash, a cadastral reference and a single game sector owner defined by its representative point. These IDs are deterministic for identical complete geometry, **not an immutable official building identifier**: a source edit or a changed inferred footprint can require migration. Buildings spanning both cores are reconstructed whole by Roofer once; adjacent sector manifests refer to their owner rather than copying geometry. Footprints whose owner falls outside the batch are listed explicitly, not silently duplicated.

The pinned official Roofer 1.0.0 CLI generates LoD 1.2 and 2.2 CityJSONSeq. All sequence files are read, IDs and plausible heights checked and the highest produced LoD selected per building. Missing and empty models are recorded. Per-model Roofer success, extrusion mode, fallback/unusable flags and fit RMSE are retained; fit error above the provisional 2 m threshold is explicitly flagged for review. The report summarizes median, p95 and worst fit. Numerical pipeline validation is separate from approval of visual fidelity. The resulting GLBs have named nodes, whole building geometry and simple materials. They are not final photorealistic facades; quality/topology of individual roof reconstructions still needs visual/solid validation.

## Streets and sidewalks

This uses the same geometric model as the original demo: actual IM sidewalks/rambla, road centerline buffers trimmed by block/sidewalk/public-space polygons, rather than a surveyed road-width mesh everywhere. Road widths are therefore approximations. Core-only terrain-draped surfaces are cut using the globally aligned 2 m lattice, with separate offsets for roadway and raised sidewalk. Triangles with missing elevation support are omitted; area coverage and omitted triangles are reported. No walls are manufactured at sector boundaries. Raised walk surfaces are implemented; separate curb faces, markings, lane graph, materials and collisions remain future work.

The shared emitted mesh edges are compared as intervals and height functions, allowing matching T-junctions. A pass requires at most 1 cm of unmatched edge length and 5 mm of height difference, nontrivial connected road and sidewalk edges, unique building IDs, no material footprint overlap, and nonempty models/surfaces in both sectors. The prototype threshold is at least 80% of owned footprints with a model, with missing models explicitly listed.

## Reproduce

Install the existing GIS pipeline dependencies, plus Roofer **v1.0.0** from its official GitHub release. Generate the prior stage's context clouds and then:

```sh
python pipeline/regional_urban.py --area data/regional/buceo-adjacent \
  --out data/urban/buceo-adjacent --roofer /path/to/roofer --jobs 2 --require-validation
```

The run refuses to overwrite an output batch. Each sector gets `buildings.glb`, `streets.glb` and `urban.json`; the shared output contains `report.json`, `footprints.geojson`, full WFS context, a merged LAZ, and Roofer CityJSONSeq. The live workflow uploads the small urban/terrain artifacts and report. No files are committed to the production web assets.

Future: tile-local WFS/point extraction with sufficient whole-object context independently of batch boundaries, textual/visual evidence validation, persistent feature IDs and cross-batch ownership, calibrated vertical datum, normals/texture/material continuity and browser streaming. Visual inspection of real assets is distinct from the numerical validations.
