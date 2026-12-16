# Retry planning after a failed expansion

Run **Regional conflict repair** with the failed distributed run ID, its
certified backup run ID and the original planning run containing survey.json.
Keep those three archives before their retention periods expire. Download
regional-retry-plan. This job only produces a proposal. It never replaces
the approved selection, publishes geometry or changes any validation limit.

The planner verifies the old seed, worker fingerprints and successful
package inventories. It composes the available geometry to recover ownership
conflicts even if another shard failed during prop placement. It removes
only new cells with unplaceable candidates or a conflict against a frozen
owner or recipient. Both ends of each remaining disputed pair must share
one rectangle, including chains of disputes. First try retaining every
unaffected rectangle, then allow repartition. The search is deterministic,
bounded to 5000 states and restricted to 2–16 cells within 4×4 rectangles.
It does not guarantee a minimum rebuild. Unsupported failures, disconnected
solutions, missing reports or insufficient evidence stop the run.

Review repair.json for the original audit, moved cells and new revision.
For a retry of growth-300, use target.json and workload.json together under
architecture/growth-300 on a new branch. For other targets use the same
--spec and --survey options as the distributed workflow. Keep the selection
and any derived street references synchronized. Set prior_run to the failed
run for exact-fingerprint reuse. Run normal reconstruction, authoritative
source checks, assembly, browser traversal and backup restoration again.

For offline use, extract each worker and diagnostics archive into its own
named subdirectory of data/attempt. Supply the restored baseline and
distributed plan. Repeat --survey for additional contiguous candidates.

```bash
python pipeline/regional_repair.py --world data/seed --plan data/plan/plan.json \
  --artifacts data/attempt --survey data/growth/survey.json --out data/retry
```

The PR replay uses the failed first attempt of #133. The later certified
300-cell world remains authoritative regardless of the proposed retry.
