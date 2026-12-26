# Automated territorial expansion · stage 11.20

## Choose a target

In **Territorial expansion campaign**, choose **campaign**, **next**, a previous checkpoint run and its complete certificate. Enter `auto-400` in **area** for a world of 400 total sectors. The suffix is an absolute size. It overrides the additive **count** field. A named neighborhood or four grid coordinates still use the original count.

The example starts from [the 354-sector pilot](regional-assembly.md) with the most recent successful imagery evidence available for that certificate. The same ID can have later evidence as surveys accumulate.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=campaign -f campaign_source=next \
  -f checkpoint_run=51907853040 \
  -f certificate=000d4223444ecb27b601def30206c1916aa2c244f1f12ae5ceae89dece3e6c76 \
  -f area=auto-400 -f batch_size=12 -f photo_limit=12 -f quality_owners=12
```

The operator chooses the total, photo ceilings and launch. A successful run delivers inspection artifacts. Game publishing and visual decisions remain independent.

## Selection and reconstruction

1. Subtract the certified count and require 2–256 new sectors. Grow the search through shared edges in the departmental inventory. Include the first two complete rings and widen to cover three times the requested count when necessary and available. Exclude previously rejected cells and missing LiDAR envelopes.
2. Query municipal vectors in disjoint windows of at most 6 × 6 cells and keep measured candidates with streets, parcels and sidewalks. The plan retains the exact survey reports and digests so a seam repair can use the same evidence.
3. Prefer large connected rectangles. For equal sizes, sum the cell priorities. Each distinct requested building ID contributes 100 points. Urban area and the neighborhood area still outside coverage each contribute up to 100 points per full cell. The latter weights each neighborhood intersection by its remaining area fraction. Compactness, sheet reuse and stable coordinates break ties. These weights are planning heuristics.
4. For a 12-sector limit and a larger campaign, favor rectangles of at most six sectors. This allows two per full batch. Actual batch sizes depend on eligibility and any repairs. Each new batch restores the last certificate, protects the archived world, runs the browser traversal and verifies its own backup. Never skip a failed batch. For automatic runs, the seam audit traces a disputed footprint or urban object to its owner before the planner can exclude it. A conflict between two new cells defers both, while a conflict against the frozen map defers only the new cell. A failure between two frozen cells, a missing owner trace or an unknown error halts the build. The planner may displace other unbuilt cells to form valid rectangles, records those separately and never changes a certified prefix. The pilot allows up to five repair attempts per batch. The two reconstruction workers share a per-batch cache. Each attempt revalidates matching packages before reuse and repeats the combined seam checks.
5. The final receipt must reach the requested size exactly. A partial run with a positive **max_batches** stops after that many new batches. Use **resume** with its run and certificate to process the remainder. The stored target and first-pass budget carry over. Use the intended **quality_owners** and **photo_limit** again for the final pass. If integration alone fails, use **quality** on the completed checkpoint.

## Camera allocation

The per-owner ceiling applies to each pass. Under two frames disables that pass. Give each owner with missing fronts one pair, then distribute additional pairs to the highest ratio of missing fronts to the next allocation. Cap each owner at one pair per missing segment and at the requested ceiling. The first-pass pool per eligible owner is the larger of one pair and the ceiling divided by three, rounded down in pairs. With 46 additions and a limit of 12 this gives at most 368 selections. Selected frames may fail transfer or calibration. Count analyzed frames separately.

The automatic quality pass considers the new campaign and the preceding checkpoint's last campaign. It ranks owners by remaining fronts plus three points per previously unfunded pair and two per single sample. The selected owners receive a refined search using the separate follow-up ceiling. The example allows 12 owners and up to 144 additional frames. A budget of zero additional owners leaves this pass offline. Explicit **recover** restricts the retry to owners in the current campaign. The metadata-only search for remaining new-owner gaps is independent of the Mapillary budget.

## Audit and retention

- `territorial-campaign-plan` holds the selected groups, eligibility, priority scores, repair history, diagnostics and latest certificate. `progress.json` summarizes cumulative owners, first-pass allocations, selected and analyzed images, streaming peaks and outstanding sectors. The same summary can be rebuilt from verified `plan.json` and `certificate.json` with `regional_campaign_scale.progress`.
- `territorial-checkpoint` is the input to the next expansion. Keep the trusted certificate separately. Retain the matching `regional-evidence-<certificate>` artifact so later surveys preserve the image history.
- `regional-quality-report` contains the separate recovery survey and unresolved frontage reasons. [Visual assembly](regional-assembly.md) describes approved and held assets. The render and simulation files live in `regional-integration`.
- Archive the checkpoint, evidence and reports before Actions retention expires. A summary cannot restore the world by itself.

## Failed initial runs

If the first batch failed **before any checkpoint was issued**, choose the same parent, photo limit and batch size, then use `auto-400-retry-51914190650` with the failed run ID in the suffix. This requires the failed run's retained `territorial-campaign-plan` artifact. The runner validates the source revisions, previous plan, repair chain, build fingerprint and the exact pending cells. It never imports unverified geometry. With a successful checkpoint, use **resume** or **repair** instead.

When a fresh package fails in the urban, props or world stage, the automatic planner can defer the complete affected rectangle. Missing source data, unrecognized failures or any failure in an existing package still stop the run. Diagnostics retain bounded stage log tails. If a region is deferred, it remains unbuilt and eligible for a later independent investigation. A replacement only counts after its own full validation.

## Independent verification

Use **verify-checkpoint** with the resulting checkpoint run and certificate to restore all archived files on a clean runner without new photographs. For an absolute target, the compact `verified-campaign-report` also includes the restored world manifest, plan, observation history, front index, new sector indexes and reconstructed progress. Compare the world revision and plan against the certificate, the per-file hashes against its inventory and the progress revision against the campaign report. This audit omits meshes and processing caches. Keep the original checkpoint for expansion.
