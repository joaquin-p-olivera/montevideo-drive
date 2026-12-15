# Independent regional terrain preparation

This is the first geometry-producing stage after [LiDAR ingestion](lidar-ingestion.md). It is **not** the production web exporter and does not modify the current Buceo assets.

## Coordinate and boundary contract

- Canonical horizontal positions: EPSG:5382. Coordinates are read from each LAZ using its own scale/offset and, if necessary, reprojected horizontally. The optional `--assume-missing-crs` flag explicitly assumes the municipal CRS only for source files without CRS metadata; this is recorded per sheet.
- Vertical origin is **0 in native municipal LiDAR Z coordinates**, not an estimated sea level per area. The surveyed vertical datum is not independently verified; do not mix these heights with legacy local-Z terrain before calibrating the latter.
- Every sector's processing bounds include the 60 m halo. A shared scan reads each selected source once and feeds only sectors that reference it. Raw points are selected using half-open processing bounds. Optional contextual LAZ keeps per-point attributes and writes normalized point scales/offsets for later Roofer processing; it is not the entire municipality.
- Terrain is a 0.5 m lattice of minimum class-2 ground samples, interpolated by normalized finite-support Gaussian kernels (6 m / 32 m radius as a sparse fallback). The core output is a 2 m grid of **129 × 129 vertices** including both borders, with a common geospatial sampling lattice. Missing ground remains NaN and triangles through missing vertices are omitted. No per-sector water level, fabricated ground or extrapolation beyond kernel support. This is a prototype; large uncovered ground areas and water require dedicated treatment.
- Class-6 LiDAR samples are exported on the core lattice to support later footprints; they are **not reconstructed buildings**. Overlap can provide extra source data, not proof of ground coverage.
- Adjacent pairs compare the shared vertices and availability. A seam passes only if at least one sample can be compared, availability agrees and the maximum difference is at most 5 mm. A pass is not proof of full coverage: inspect missingBoth and core vertex coverage as well.

## Reproduce

From the root, with Python 3.12:

```sh
python -m pip install 'numpy>=1.26' 'scipy>=1.14' 'laspy[lazrs]>=2.5' 'pyproj>=3.6'
python pipeline/lidar_catalog.py catalog
python pipeline/lidar_catalog.py download --tile 0 -9 --tile 1 -9 --out data/catalog/staged-buceo.json
python pipeline/regional_area.py --plan data/catalog/staged-buceo.json \
  --out data/regional/buceo-adjacent --write-cloud --require-seams
```

The command refuses to overwrite an existing output batch. Use another run directory to regenerate. If the municipal data has no embedded CRS and its CRS is known from the data contract, explicitly pass `--assume-missing-crs`. The live CI job uses this option and records actual source metadata.

Per sector:

- `area.json`: versioned processing metadata, origin, source sheet counts, mesh coverage, vertical-reference warning.
- `area.npz`: core height grid (south-to-north rows, metres, NaN for missing) and class-6 surface samples.
- `terrain.glb`: actual lightweight heightfield geometry, in east/up/-north axes relative to the tile's southwest XY origin and the common native-Z reference. Normals and indices; no textures/materials/roads/objects.
- `context.laz`: optional clipped contextual point cloud for reconstruction; may contain duplicate context across adjacent sectors intentionally.
- Parent `report.json`: seam checks and core coverage.

CI runs synthetic regression tests, including LAZ files with differing coordinate offsets. It also requests the live municipal index, downloads only the unique referenced sheets for two Buceo sectors, builds real terrain, compares their seam, and uploads the independent outputs. Large LAZ inputs stay out of Git (cached by the Actions job); contextual LAZ are separate short-retention artifacts.

## Remaining stages

1. Fetch and clip municipal vector layers into independent processing directories.
2. Generate stable footprint ownership and reconstruct buildings with Roofer from each context LAZ; preserve whole buildings spanning a border rather than blindly cutting them.
3. Produce roads and sidewalks from contextual data without artificial curb walls at sector edges; derive collision/navigable surfaces and handle missing terrain/water explicitly.
4. Export versioned production assets (LOD, textures, props, collision, etc.) and integrate into experimental browser streaming. Calibrate the legacy sea/origin independently.
