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

The default target is now `corridor-120`, based on the complete 81-core archive from run 49638501306 (revision `82b1b6901799fabdf534a0cc9244694f44d12fab1bb337912bc403311ecb1b57`). The explicit 39 additional cores form eight small inland rectangles beside the existing corridor. All have municipal LAZ, cadastral, street and sidewalk evidence. The frozen baseline includes every source package; no production web or hand-modeled Buceo assets are touched.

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
