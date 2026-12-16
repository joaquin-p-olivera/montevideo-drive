# Distributed regional reconstruction

The independent GIS reconstruction batches now have a separate opt-in CI workflow, **Distributed regional generation**. It does not publish the game or change the existing serial orchestration workflow.

1. The planner uses the municipal catalog, explicit core grid and immutable certified baseline revisions. It creates a deterministic schedule with at most eight runners, balancing core counts and preferring local source reuse on ties.
2. Each matrix worker restores its own validated-package and LAZ caches, stages only its assigned missing sources, runs Roofer once at a time and validates every reconstructed package. Workers upload receipts, packages and diagnostics independently; a failure does not cancel siblings.
3. The assembler retrieves the exact prior portable archive and all worker artifacts. It revalidates fingerprints, inventory, LAZ checksums, package quality and matching source bytes across runners. It imports only pinned packages, composes once, checks all cross-batch seams, checks coverage and preserved geometry, tests cache-only resume and traverses the resulting world in Chromium. A failed or missing shard blocks certification; the assembler never silently rebuilds it.
4. Successful composition is archived, restored and byte-compared. This is a laboratory artifact, not a deployment.

The initial pilot targets 81 connected 256 m core cells: the existing 73 certified cells (23 regional packages) plus eight cells in four two-cell batches immediately north of the existing corridor. The first matrix used four runners; after a whole building extended beyond the western owner batch halo, the repair merges two eastern batches into one 4×1 rectangle while reusing the other two packages. The final pilot therefore schedules three jobs, of which only the merged rectangle needs reconstruction. The planner supports explicitly specified fresh rectangles that exactly cover the pending cores. Select 1–8 via workflow dispatch; the actual count cannot exceed pending batches. Each run requires a matching certified baseline backup run ID. The pilot references the PR #57 archive. Future targets should pin the next certified baseline revision and package revisions before extending the explicit core set.

Cache keys bind the shard's exact package fingerprints or source descriptors. A failed runner can be retried; valid cached packages are checked again and avoid recomputation. LAZ is deduplicated inside each runner; independent runner disks do not share a cache. The pilot needs three distinct sheets across six runner-sheet assignments, so distributed source staging can add network traffic. Cache restores and GitHub artifact retention are not permanent storage; keep portable certified archives separately.

The distributed result includes actual worker start/finish times, per-worker duration, built and reused counts, download count, overlapping build-phase peak, execution window and composition time. Sum of worker durations is not a controlled serial benchmark; this measures concurrency, not an assumed linear speedup. GitHub runner availability, caching, source downloads, memory and final validation all limit throughput.

The initial run 49636608261 passed all four workers (315.69 seconds overlapping wall time, 732.85 summed worker seconds), but correctly rejected global composition due to one long footprint extending beyond its owner context. The retry imports exact matching worker fingerprints and receipts from that run or their caches, and rebuilds the shared 4×1 context. No validation threshold has been loosened.

## Shared LAZ pool and 120-core corridor expansion

The 120-core milestone target is `corridor-120`, based on the complete 81-core archive from run 49638501306 (revision `82b1b6901799fabdf534a0cc9244694f44d12fab1bb337912bc403311ecb1b57`). The explicit 39 additional cores form eight small inland rectangles beside the existing corridor. All have municipal LAZ, cadastral, street and sidewalk evidence. The frozen baseline includes every source package; no production web or hand-modeled Buceo assets are touched.

The planner estimates relative work from the recorded survey parcel, street, sidewalk, tree and lamp counts (fixed terrain cost plus weighted feature counts). The largest estimated batches are assigned first; when multiple batches share a runner, source affinity can trade at most 15% extra projected work for fewer source assignments. This is an estimate, not a measured runtime prediction. The pilot has 12 unique LAZ sheets across 26 worker-sheet assignments.

A source matrix stages one sheet per job, at most four simultaneous municipal downloads. The cache is scoped to the exact sheet descriptor and snapshot epoch. Each source job produces a hash/size receipt and an ephemeral raw LAZ artifact (two-day retention, no recompression). Workers request only the artifacts needed by unbuilt batches, check the authoritative receipt, file size, SHA-256, and LAS header, and do not contact the municipality. An exact package cache hit avoids raw artifact transfer entirely. The assembler checks every worker package's raw source hashes against the authoritative receipt inventory, including recovered packages; it needs only the small receipts, never the raw LAZ files. Missing, stale or corrupt inputs block certification.

The source matrix adds a stage barrier and internal GitHub artifact transfers; it reduces municipal traffic, not necessarily total network bytes or wall time. Actual downloads, cache hits, transfers and unique bytes are reported. Source artifacts expire quickly to limit retention storage; a later run can rebuild the pool from its cache. To retry a partially successful run, pass its ID as `prior_run` via workflow dispatch (the previous certified baseline run remains independently pinned). The prior small pilot is still available by selecting `parallel-pilot` and manually supplying its corresponding baseline run 49632333872.

### Recovering certified packages after a recipe change

The corridor-120 retry pins the exact receipt fingerprint and world revision
of the five completed packages from distributed run 49643324046 (21 cores).
The scheduler still assigns each recovered package to an isolated worker,
which retrieves the prior worker artifact, verifies its inventory, matching
result row, source sheet hashes and revision, and installs a
`certified-recovery` receipt retaining `recoveredFingerprint`. It never
relabels these packages as built with the new recipe. Missing, conflicting or
changed recovery inputs fail closed instead of triggering a rebuild.
The three remaining batches (18 cores) use the optimized props recipe.
The assembler validates recovered and newly generated packages together
against the same authoritative LAZ receipts and the exact 81-core baseline.
The next expansion should freeze all 120 packages from the certified combined
archive, rather than carrying these temporary recovery pins forward.

## Inland expansion to 200 connected cores

The new default target, `inland-200`, extends the certified 120-core world
from run 49650720414, revision
`140a698703f0c5c65df67422eb91096edcd89c0abe6499bef896b6b09112cac4`.
All 34 existing regional package revisions are frozen, including the
previously recovered packages. No temporary recovery pins are carried forward.
The target is an explicit connected set of 200 cores (13,107,200 m²), with 80
new cores initially in ten 4×2 reconstruction rectangles. The northern expansion is
selected from the municipal survey windows west/east inland (run 49656578139)
and earlier corridor evidence. Each new core has planned LiDAR sources and
positive cadastral area, street length and sidewalk area. These are urban
source candidates, not proof of successful geometry.

The schedule uses eight workers and twenty unique LAZ sheets across 34
worker-sheet assignments. The source matrix can additionally retrieve a
receipt and the original raw artifact from the certified baseline run
when the exact sheet descriptor and snapshot key match. It validates the
prior receipt and the raw file's SHA-256, length and LAS header before
reissuing a receipt bound to the new plan and schedule. If the raw artifact
has expired, the source may be fetched again only if its hash and length
match the prior receipt; a new snapshot requires an explicit epoch.
Five reused sheets in this run account for 801,886,403 bytes of avoided
municipal transfer. This does not eliminate GitHub-internal transfer.

The game remains unchanged. The laboratory workflow certifies geometry and
streaming coverage independently of hand-authored production detail.

The first 200-core run (49657175481) produced all ten packages and all 643
cross-package surface/corner checks passed, but strict composition rejected
three building-reference disagreements. The repair keeps the exact same
200-cell coverage, preserves all 120 frozen cores, and reuses six matching
worker packages (48 newly reconstructed cores). Only four affected rectangles
are repartitioned into seven smaller/shared-context rectangles (32 cores);
the same twenty LAZ source sheets can be recovered from the previous run.
No footprint, ownership or surface threshold is relaxed. The repair is
subject to the same full composition, Chromium and archive certification.

## Growth to 300 cores

The growth-300 default uses the [200-sector backup](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49661494621)
and the [municipal selection](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49706405144)
from 240 surveyed cells. The reviewed input window is -32 -8 -8 2.
The target and workload in architecture/growth-300 preserve 47 existing
package revisions and allocate 100 fresh cores from 143 eligible cells.
The [first run](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49708031514)
used 13 new rectangles and 21 distinct LAZ sources. No street props
could be placed in x-27_y-4. The adjacent x-25_y-4 also conflicted with
frozen references in x-25_y-5. The revised boundary replaces x-27_y-3
and x-27 through x-25 at y=-4 with x-28 and x-27 at y=0,1. All four
replacements passed the municipal survey. Repartitioning the remaining
conflicts at x-14, x-15, x-17 and x-22 puts both sides of those boundaries in
the same reconstruction context. The revised plan uses 14 new rectangles
and 22 LAZ sources. Six unchanged rectangles can reuse validated
worker artifacts. To reproduce this recovery manually, set prior_run
to 49708031514 while its artifacts are available. The
combined footprint is 19.6608 km². Source receipts, publication, seam
validation and restoration use the same distributed pipeline as inland-200.
For older targets supply the matching baseline and source run explicitly.

The GIS and facade review layers have their own revision checks. Do not
relabel measurements from a 200-sector world as a 300-sector survey.
Refresh the front index and verify ownership and wall identities first.
Lighting, navigation, collisions and hand-built Buceo assets are unchanged.
