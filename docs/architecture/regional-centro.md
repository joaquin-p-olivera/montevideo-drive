# Centro — first new region outside Buceo

The first independent Centro batch is a 2×2 rectangle on the permanent
EPSG:5382 grid, not a local model re-centered next to Buceo. See
`architecture/regional-batches.json` for the versioned selection. The
approximate WGS84 reference for Plaza de Cagancha (public landmark, source
in the spec) is projected with pyproj in CI and checked against the fixed
bounds. The landmark is a selection aid; actual LAZ and WFS geometry uses
its native geospatial coordinates.

| Region | Core IDs | EPSG:5382 extent (west, south, east, north) |
|---|---|---|
| Buceo | x0_y-9, x1_y-9 | 580000, 6137696, 580512, 6137952 |
| Centro | x-25_y-12, x-24_y-12, x-25_y-11, x-24_y-11 | 573600, 6136928, 574112, 6137440 |

The Centro core is 512 × 512 m (26.2144 hectares). The two batch centers
are roughly 6.43 km apart in projected metres. This is a straight-line
distance between the selected rectangles, not a travel distance. The
native LiDAR vertical datum remains unverified as in the previous PRs.

## Workflow

The regional-urban workflow now runs both named regions using the same
pipelines and the indexed 2024 municipal data. Source staging and cache
paths are independent, with no changes to the legacy viewer or its assets.

```sh
python pipeline/lidar_catalog.py catalog
python pipeline/regional_batch.py plan --region centro --out data/catalog/centro-plan.json
python pipeline/regional_batch.py download --region centro --out data/catalog/centro-staged.json
python pipeline/regional_area.py --plan data/catalog/centro-staged.json --out data/regional/centro --write-cloud --require-seams
python pipeline/regional_urban.py --area data/regional/centro --out data/urban/centro --roofer /path/to/roofer --jobs 2 --require-validation
python pipeline/regional_props.py --area data/regional/centro --urban data/urban/centro --out data/props/centro --require-validation
python pipeline/regional_world.py --area data/regional/centro --urban data/urban/centro --props data/props/centro --out data/world/centro
```

Build and serve the lab as described in `regional-streaming.md`. CI also
combines the two independent validated packages:

```sh
python pipeline/regional_compose.py --region buceo data/world/buceo --region centro data/world/centro --out data/city
```

The composer verifies source package revision/hash/size, canonical frames,
unique tile/building/prop ownership, and original stage validation reports.
It copies content-addressed GLBs and metadata without rewriting any sector
coordinate, records each source catalog, and adds region extents and
center distances. Input order does not affect the combined revision.
The first version deliberately rejected batches sharing an edge or corner.
See [the contiguous expansion](regional-continuity.md) for the subsequent
geometry and ownership certification. Non-generated tiles remain absent.
This is NOT a connected navigable Centro–Buceo map.

## Validation

CI generates/confronts real data independently for both batches; each
standalone lab and the combined lab visit every generated tile in the
browser. The combined smoke test checks the midpoint of the distant
regions has no terrain or resources, confirms all tile-local transforms
relative to the actual recentered render origin, and checks normal
80-metre prefetch at the Centro 2×2 common corner. The initial and
revisited regions retain their fixed absolute positions.

The original photoreferenced Buceo production assets are not imported
into this prototype; no visual-accuracy claim is made for the new generic
models. No gameplay, collisions, cross-batch lane graph or real-device
performance has been certified. The next stage should build a contiguous
expansion and validate neighboring independent batches before production use.

During the first live Centro reconstruction, Roofer returned at least one
zero-height mesh. The exporter now tests supported LoDs in descending
order and uses a lower LoD only if it meets the unchanged geometric
tolerances and Roofer reports success. Features with no admissible LoD
are retained as rejected owner records and listed with reasons in the
urban report; missing Roofer outputs are also explicit. Invalid geometry
is not emitted and no height is invented. The original minimum batch
coverage (80%), positive model counts per core and zero seam-conflict
requirements continue to apply.
