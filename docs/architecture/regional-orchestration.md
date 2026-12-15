# Resumable regional generation

A named target in `architecture/regional-targets.json` defines a
half-open rectangle of canonical sector indices and already-established
regional packages to keep. The initial Centro rectangle is 4×4 cores,
1,024×1,024 m (1,048,576 m²). It covers the six previously certified
Centro cores plus ten missing cores, partitioned automatically into
two 2×2 batches and one 1×2 strip. The two Buceo cores are included in the
final catalog at their original location, outside the Centro rectangle.

## Commands

    python pipeline/lidar_catalog.py catalog
    python pipeline/regional_orchestrator.py plan --target centro-square --out data/catalog/run.json
    python pipeline/regional_orchestrator.py seed --plan data/catalog/run.json --state data/orchestration --combined data/seed52
    python pipeline/regional_orchestrator.py run --plan data/catalog/run.json --state data/orchestration --workers 2 --roofer-jobs 1 --roofer /path/to/roofer --out data/city

The seed is optional: use the exact PR52 combined world artifact (not a
live scene). The approved catalog/revisions are pinned in the target.
The importer extracts the archived **original** catalogs and verifies
all descriptors, digests, sizes, sectors and validation reports. No
bundled scripts or unverified assets are imported. If the artifact is
unavailable, build named regions through the same normal pipeline.
Existing validated packages take precedence over imports. Model output
is isolated from the production game.

A stable batch fingerprint includes its grid indices, source sheet
records, the reconstruction recipe/configuration/reference digests,
source epoch and the approved seed revision if applicable. Raw LAZ
downloads are deduplicated once for all pending batches and cached
under the independent 2024 cache directory. A source sidecar pins the
record and actual bytes; legacy cache files are adopted only after
normal input checks. Build concurrency is bounded, independent batches
can complete even when another source or batch fails.

The stage inventory under `state/work/<batch>/<fingerprint>` includes
file hashes/sizes, the upstream-input key, and validation-gated receipts
for terrain, urban, props and package stages. Corrupted, incomplete or
invalid output is quarantined and rebuilt; prior valid stage output is
reused. Logs and failed reports stay available. A whole validated package
is copied atomically into `state/packages/<batch>/<fingerprint>` and rehashed
on reuse. State persists locally; CI restores/saves the package and LAZ
caches (which may expire). CI does not cache bulky intermediate LAZ
contexts; a rerun on a new runner can reuse complete packages, but not
partially completed stages. The optional GitHub artifact is also retained
temporarily, not a permanent archive.

Re-run with the same plan and a fresh output directory to resume. A
new source epoch is an explicit data freshness decision: live WFS is not
versioned by the municipality, so a source label is not a claim that an
historical snapshot can be fetched again. To selectively refresh from
the pilot default epoch, use `plan --epoch <new-label> --refresh-batch <id>`.
A recipe change invalidates the applicable batch fingerprints; a pinned
seed stays immutable unless explicitly refreshed. Packages without a
verified seed can be generated from the currently available sources.

A missing sheet or singleton core that cannot pass the present internal
seam contract is blocked rather than treated as valid. Once every batch
passes, the existing composer verifies all inter-batch terrain, street,
sidewalk, footprint and object boundaries. Any disagreement prevents
publication of a combined catalog and keeps the independent outputs
for diagnosis. No automatic lowering of geometry tolerances. The
coordinator emits `result.json` and a cross-batch audit; the workflow
reruns without downloading/rebuilding, verifies identical catalog bytes,
and traverses the catalog in the isolated browser laboratory.

This is a small, raster-backed build coordinator, not yet an orchestration
service or a production map deployment. Very large target rectangles may
contain water, no LiDAR coverage or isolated cores needing a different
contract. Expand in bounded targets with explicit validation. The game
and its high-detail Buceo artwork are unchanged.

### Multi-batch boundary discoveries

The first 18-core pilot generated every package but correctly rejected
composition: nine over-threshold footprint intersections, a large
building clipped by a neighbor's processing halo, and a near-identical
external footprint whose hash differed by centimeter quantization.
Terrain/road/sidewalk seams and corner heights already matched.

The composer now keeps the raw area of every cross-owner overlap and
classifies a rounding sliver **only** when its entire intersection is
inside the existing 1 cm quantization band of both original footprint
boundaries. Interior overlap retains the previous 0.01 m² pair and
0.1 m² aggregate limits. An external reference is repaired only from a
unique, same-parcel/same-owner polygon with Hausdorff distance at most
one centimeter and its symmetric difference confined to both boundary
bands, or an authoritative whole-owner polygon demonstrably extending
outside the receiving batch's 60 m processing halo. Unexpected
references or real overlap still fail closed. The report records raw
slivers and exact repairs; no source mesh, source catalog, ID,
coordinate or placement is rewritten. This is geometry-evidence
reconciliation, not collision-mesh correction or a claim of zero raw
footprint overlap.

## Centro–Ciudad Vieja expansion (50 world cores)

`centro-ciudad-vieja` retains the exact six original PR53 regional packages
(18 world cores), then adds 32 selected urban cores over nine rectangular
batches. The contiguous Centro/Ciudad Vieja coverage is 48 cores (3.145728 km²);
the two Buceo cores remain geographically separate. Selection is a sparse
edge-connected set of grid indices, not a filled rectangular envelope. The
municipal vector/LiDAR survey (workflow `regional-survey.yml`) checks every
candidate's source availability, parcels, streets, sidewalks, trees and lamps.
The selected cores have evidence in every category; this does not prove final
LiDAR/mesh coverage. Missing port/water cores are deliberately not filled with
synthetic urban geometry. The survey can be repeated for other neighborhoods.

The prior combined artifact from run 49614319965 is revision-pinned and its
six original catalogs/objects are verified by the importer. The expansion
requires these exact seeds, rather than silently rebuilding the old geometry
from today's WFS. The workflow downloads the prior artifact; retain a backup
before it expires. New evidence and outputs use up to 90-day artifact
retention (subject to repository policy), not permanent independent storage.

The isolated browser test traverses all 50 cores, samples the actual
uncovered Buceo gap, and follows a connected west-to-east route using the
normal 80 m radius and directional prefetch. The expansion gate compares the
original and new catalogs' immutable descriptors, IDs, origins and coverage,
checks every core's browser load within the existing 32 MiB encoded-GLB and
nine-active-core limits, and reports decoded geometry counts, triangle/draw
calls and settle times. These counters are not total browser RAM or a GPU FPS
benchmark. No deployment, collision or road drivability is certified.

The first expansion attempt (49617916416) validated seven of the nine new
batches (24 cores). Two reached the furniture stage and failed because a
clipped road contained mixed-dimensional GEOS geometry: its collection
boundary was undefined. Furniture now measures curb depth against the
polygonal road surface, excluding zero-area fragments just as the urban
triangle exporter does. The 3 m container depth rule remains unchanged.
The seven already-passing packages are separately revision/fingerprint
pinned in `recoveryPackages`; the recover command verifies the original
receipt and all package data and records `certified-recovery` provenance.
Only the two failed batches are rebuilt using the corrected recipe.
