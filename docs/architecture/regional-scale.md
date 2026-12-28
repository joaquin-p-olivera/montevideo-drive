# Automated territorial expansion · stage 11.20

For opt-in chaining from the 500-sector backup through 1,000, see [Continuous urban expansion](regional-continuous.md).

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

## Urban priority

New `auto-N` plans record `selectionPolicy=urban-first-v1`. The target is still the total number of certified sectors. A sector counts toward urban coverage once if it contains a positive area of uncontested municipal urban land. A mixed sector contributes only its urban portion to the area figure. The count therefore differs from the land percentage.

The planner first tries to fill the requested count with connected urban rectangles. If the bounded search cannot find an exact layout, it allows other eligible sectors for connectivity or capacity. Those IDs are listed in `plan.json` under `urbanSelection.otherSectors`. Inspect them with `campaign-plan` before reconstruction. `progress.json` reports urban sectors actually certified separately from the overall count, including after a repair or resume.

Named areas, explicit bounds, the reviewed `planned-500` selection and existing checkpoints retain their original rules. The historical pilot below predates urban priority.

## Selection and reconstruction

1. Subtract the certified count and require 2–256 new sectors. Grow the search through shared edges in the departmental inventory. Include the first two complete rings and widen to cover three times the requested count when necessary and available. Exclude previously rejected cells and missing LiDAR envelopes. Urban-first plans can survey one additional ring when the initial pool contains fewer than three urban alternatives per requested sector and more are reachable.
2. Query municipal vectors in disjoint windows of at most 6 × 6 cells and keep measured candidates with streets, parcels and sidewalks. The plan retains the exact survey reports and digests so a seam repair can use the same evidence.
3. In urban-first plans, prefer rectangles with a higher fraction of urban sectors, then larger blocks and more urban area rounded to square metres. For legacy plans, prefer larger rectangles first. Break remaining ties using the sum of cell priorities. Each distinct requested building ID contributes 100 points. Urban area and the neighborhood area still outside coverage each contribute up to 100 points per full cell. The latter weights each neighborhood intersection by its remaining area fraction. Compactness, sheet reuse and stable coordinates break ties. These weights are planning heuristics.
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

## Certified pilot

![Grid location, sector count and certified buildings for each of the four expansion batches](regional-scale.png)

[The campaign](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51916432638) started from the 354-sector parent and certified 366, 378, 390 and 400 sectors. The 46 new cells cover 3.014656 km² of grid area. They include 7,031 buildings, 9,269 trees, 1,748 lamps, 62 palms, 50 bus stops and two bicycle racks. All 765,486 new terrain samples were present. The highest base-world route measurement across batches was 16,682,984 resident and reserved bytes against a 33,554,432-byte budget. The measurement excludes full game RAM and FPS.

The municipal neighborhood polygons intersect the additions in Pocitos, Unión, Parque Batlle–Villa Dolores, Buceo, Mercado Modelo y Bolívar, Villa Española, Malvín, Jacinto Vera, Larrañaga and Malvín Norte. Some intersections are partial. The map shows grid cells, not neighborhood completion.

The first two launches stopped before certification. The [first](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51912194298) exposed untraced prop conflicts. The [second](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51914190650) exposed a package failure in props generation. Its original stage log was unavailable. After improving diagnostics, the successful run used `area=auto-400-retry-51914190650`. The final history records five replans and eleven distinct deferred sectors. Other cells replaced them. No failed geometry was promoted.

[The independent restore](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51924739319) checked 2,245 files. The [offline reference](../../pipeline/reference/scale-400.zip) retains its certificate, plan, progress, summary, world manifest, overall front index and 46 new owner indexes. It omits the full observation history and mesh cache. These counts describe the certified checkpoint before quality-pass photography and supplemental visual layers. Source attribution follows [the regional handoff](regional-rivera.md#sources).

- Checkpoint run `51916432638`
- Certificate `1fe7ea260bcc9c83fc21ba730056ebc3ee79ff1d55dc72b68f65c887bde31e3f`
- World revision `21a8d927ba147c793cc213adab80e41d10a28dffc18d3d8dfdd97b95d6bf8875`

The first pass analyzed 353 distinct frames and measured 140 of 3,495 indexed fronts on the 46 added owners. Refreshing context also added a net 35 indexed fronts on 14 existing owners, with no loss of earlier measured tints. The complete checkpoint therefore contains 53,563 indexed fronts, up from 50,033. The independent comparison preserved all 12,557 previous observation records, including non-street walls that do not contribute to the indexed count.
