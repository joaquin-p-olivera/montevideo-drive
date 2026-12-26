# Territorial expansion and visual assembly · stage 11.19

The territorial campaign now builds a self-contained inspection package after certification. A new checkpoint remains a valid seed even if the subsequent quality job fails. Restart that job with `operation=quality` and the **new** run and certificate. Only a human merge updates the repository. These workflows never publish the result to the game.

## Run one expansion

This is the two-sector pilot from the last [Rivera checkpoint](regional-rivera.md). The grid bounds are half-open in both axes. When continuing from a later checkpoint, select cells outside its certified area.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=campaign -f campaign_source=next -f checkpoint_run=51875118574 \
  -f certificate=3d7993d1c6a92e1e82ecc952d356097a042ebf397e0228027dddb0eddfb4788e \
  -f area="-7 3 -5 4" -f count=2 -f batch_size=2 -f photo_limit=16 -f quality_owners=0
```

1. The planner counts distinct building IDs requested by certified neighbors. For equal-sized connected rectangles, it prefers those with greater demand before optimizing the border and source count. `plan.json` exposes `neighborDemand`. Municipal eligibility, user bounds, size and connectivity still apply. Resuming preserves the original plan.
2. Each new owner receives a bounded survey using paired views and backup positions. The example permits at most 32 first-pass frames and no extra quality-pass cameras. The history and existing measurements remain protected. Setting `photo_limit=0` disables Mapillary downloads. Metadata queries below are independent.
3. The integration job rechecks [approval gates](regional-acceptance.md) against the restored world. A new neighbor may supply terrain or demonstrate a conflict. The derived catalog therefore covers **every** owner on each run. In `recover` mode only the campaign's added owners are eligible for new Mapillary requests. The recovery report now includes the global review population. For a scoped count, filter its sectors by `assembly.added`.
4. The compact `regional-quality-report` contains the decision records. The larger `regional-integration` includes all referenced files. Pin the printed integration revision separately and verify the downloaded directory with `regional_campaign_quality.verify`. The approved manifest can also be verified independently.

## Consumer contract

- Read `pe.json` from the integration root. Preserve the ordinary base mesh and its dependencies. Render each optional `assets.fallbackBuildings` once in its owner's frame. For `fallbackDependencies`, resolve the listed IDs in that owner's supplement directly. Do not recursively traverse neighbors or instantiate duplicate meshes. Missing owner and held asset records remain in `assembly.json`. Its `incomingLinks` list traces native building references from the previous map to newly added owners. Its `resolved` list tracks supplemental references separately.
- Use the referenced props file in place of the original visual proxies. A suppressed inferred canopy remains in the certified inventory. The geometry in `ge.json`, collision inputs and navigation are independent of these display decisions.
- `approvedWallIds` tracks newly approved quality-pass color deltas. The facade bake already uses indexed measurements. `sources/frontages.json` distinguishes measured colors, confidence and per-wall holds across the entire addition, including the first survey. Passing a color check alone does not certify architecture.
- Each frontage links to a building ID in `simulation/<sector>.json` for the reconstructed footprint and estimated height. Bearings follow the segment from its first endpoint to its second, clockwise from grid north in EPSG:5382. They are not outward normals. Missing segments retain available survey reasons.
- `sources/gaps.json` groups remaining unmeasured fronts by owner. Search Wikimedia Commons and Panoramax once per owner with a 45 m margin, retrying unavailable probes once. See `catalog.json`, `summary.json` and `review.csv` for provider status and metadata. Candidate counts can span multiple sectors. No imagery is imported from these listings. Confirm location, view, rights and attribution before use. After three consecutive errors from one provider in a pass, defer its remaining queries and continue with the other provider. An outage supplies no evidence about coverage. Use `verify-recovery` for an offline review of the archived evidence.

## Rivera art reference

The [frozen frontage sample](../../pipeline/reference/rivera-frontages.json) joins four proposed local matches to the 352-sector parent and its subsequent survey. It includes complete footprints and only the indexed fronts intersecting the pilot square. Local IDs 977 and 1320 have limited color evidence. ID 597 includes two stronger observations. ID 879 illustrates a match without an indexed frontage in the square. A missing observation does not imply a blank wall. The sample establishes neither residential use nor opening counts, floor counts or architectural style. See [source attribution](regional-rivera.md#sources).

## Unión and Villa Española pilot

![Coverage map showing the location of the 354-sector pilot and all 245 new frontage segments](regional-assembly.png)

The [campaign](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51907853040) produced checkpoint `000d4223444ecb27b601def30206c1916aa2c244f1f12ae5ceae89dece3e6c76`. Keep the checkpoint and survey artifacts before Actions retention expires. The [frontage snapshot](../../pipeline/reference/union-frontages.json) comes from the local replay of that checkpoint. Geometry paths are relative to the full integration archive.

| Metric | Parent | Expanded |
| --- | ---: | ---: |
| Connected sectors | 352 | 354 |
| Certified buildings | 48,327 | 48,704 |
| Urban objects | 79,226 | 79,685 |
| Approved estimated buildings, separate from certified counts | 125 | 127 |
| Approved visual withdrawals | 683 | 686 |
| Outstanding building references after visual assembly | 711 | 741 |

The operator chose the bounds and budget, then dispatched one batch. It required zero manual geometry edits, restarts or replans. The replay checked all 1,795 checkpoint entries, preserved the original building IDs and asset hashes, and retained 12,543 earlier wall measurements. The restored world supplied all 33,282 new terrain samples. The browser route peaked at 15,754,960 resident and reserved bytes against a 32 MiB budget. This measures base-world streaming only.

Nine previous missing references resolved to native buildings. One of two additional approved volumes is an old building whose foundation needed the new terrain. That supplement resolved one of the 40 missing links on the new edge. Of the 741 remaining world-wide links, 723 point beyond coverage and 18 await owner review.

The 32 analyzed Mapillary images measured 14 of 245 new segments. Six met the stricter color criteria. These measurements precede the quality pass, which had zero extra camera budget. Both external providers responded for both sectors and returned no candidates. Of the 231 remaining segments, 123 lacked a new pair, 68 had pairs outside the budget, 24 had one sample, nine had no usable sample and seven failed consensus. A follow-up can target the same owners using `operation=recover` and a new camera budget.
