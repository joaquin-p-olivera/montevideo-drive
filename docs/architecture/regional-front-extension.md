# Extending a frozen facade survey

Run **Extend regional front coverage** with the old and new certified
archive run IDs, both approved world revisions and the last successful
measurement run for the old world. Defaults apply to the jump from 200
to 300 sectors after #129 and #133. Archive the inputs before expiry.

The migration requires a strict geographic superset. It verifies both
archives, the old regions and sector assets, the content digest
of the observations, every measured owner, parcel, centroid and wall
segment, including walls that did not qualify as street-facing. An
incompatible owner, changed prior building or missing measurement stops
the migration. No extra owner is marked surveyed. Because new neighbors
can change visibility, recompute frontage before counting usable tints.
An observation is evidence for a wall, not proof that the wall is visible
from a street.

The workflow emits the existing regional-wall-measurements and
regional-street-fronts formats. Inspect extension.json and campaign.json.
Each batch contains up to twelve sectors. Only pending entries are queued
for initial photography. Retained owners with gaps are available to the
separate targeted revisit workflow. A selection limit is an upper bound
per pending owner. It does not predict how many walls will have usable color.

Run **Regional photo campaign** on main using the expanded archive run and
world revision, with both index_run and prior_run set to the successful
extension run printed in its summary. Leave resume_run empty initially.
Keep those inputs and the same limit when resuming, setting resume_run
to the interrupted photo run. Checkpoint hashes depend on the queue,
budget, detector and observations. Reuse the final campaign outputs for
the next revisit or territorial extension. The migration itself needs no
Mapillary credential and publishes no photographs.

```bash
gh workflow run regional-campaign.yml --ref main \
  -f baseline_run="$EXPANDED_RUN" -f revision="$EXPANDED_REVISION" \
  -f index_run="$EXTENSION_RUN" -f prior_run="$EXTENSION_RUN" -f limit=24
```
