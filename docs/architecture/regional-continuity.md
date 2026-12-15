# Contiguous Centro expansion and streaming

Centro-east adds two 256 m cores at indices (-23,-12) and (-23,-11).
They form a 256 × 512 m strip immediately east of the existing Centro
rectangle. The total Centro core then spans 768 × 512 m. Buceo stays at
its original EPSG:5382 coordinates and the intervening gap remains absent.

The standalone build of each region now includes full quantized footprint
evidence (owned and external). At composition time shared boundaries are
checked on emitted GLBs, not merely the separate validation reports:
terrain vertices, actual triangle intervals, road and sidewalk coverage
and heights; corner elevations; ownership, footprint identity, spatial
overlap, references, and same-kind prop proximity. Only verified external
references become building-layer dependencies. Original GLBs, source
catalogs and manifests stay unchanged; a rejected owner stays explicit.
The audit is content addressed and an invalid composition fails closed.
The existing 5 mm height and 1 cm surface-length tolerances are retained.
No claims about visual seam normals, drivable physics or lane connectivity
are made; those require additional tests.

A combined catalog is generated via:

    python pipeline/regional_compose.py --region buceo data/packages/buceo --region centro data/packages/centro --region centro-east data/packages/centro-east --out data/city --audit data/cross-batch-audit.json

The separate audit remains available on failure. Conflicting footprints
or objects require a shared-context regeneration rather than shifting
or duplicating assets or relaxing tolerances.

The streamer accepts an east/north velocity in m/s, predicts a bounded
three-second trajectory (maximum 192 m), and considers sectors within
the normal load radius of that path. Current core and local neighborhood
have priority over speculative loads; existing tile, byte and concurrent
request limits still apply. Radius-zero diagnostic mode disables prediction.
Reversal/stopping removes obsolete requests. The laboratory drives this
from camera motion, not yet vehicle physics.

CI builds both old regions plus the two new cores independently, verifies
their joint catalog and visits each sector in Chromium. It starts 128 m
west of the new seam, with 80 m regular radius, then tests directional
prefetch and camera positions 1 m before, on and 1 m after the global seam.
The geographic gap is still empty. The production game is unchanged;
all assets are provisional automatic meshes and the source datum is
still unverified.

The subsequent [orchestration pilot](regional-orchestration.md) documents tightly bounded reconciliation of proven 1 cm quantization slivers and external references omitted by a neighboring processing halo. Source catalogs and whole-owner GLBs remain immutable.
