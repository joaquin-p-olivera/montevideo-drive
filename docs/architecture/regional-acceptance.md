# Automatic fallback acceptance · stage 11.18

See [stage 11.19](regional-assembly.md) for automatic inclusion in derived visual exports and the new all-owner audit scope.

[Territorial recovery](regional-recovery.md) now emits two distinct products.
The full review directory keeps every proposal and its evidence. Only
`approved/manifest.json` and the GLBs listed in that manifest are eligible
for use in a derived visual catalog. The game does not load them automatically.
The parent world, surveyed objects, collisions and pedestrian graph stay unchanged.

## Reproduction

Use the original certificate and checkpoint retained from #388. Run the
full audit without a camera token or additional photo requests.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=verify-recovery -f checkpoint_run=51875118574 \
  -f certificate=3d7993d1c6a92e1e82ecc952d356097a042ebf397e0228027dddb0eddfb4788e
```

Download `verified-campaign-report`. The job summary prints the approved
revision. Retain this trusted value separately. Verify the extracted
catalog before using it in another export.

```python
from pathlib import Path
from regional_recovery_acceptance import verify

manifest = verify(Path("recovery/approved"), approved_revision, certificate, world_revision)
```

Run from a shell with `PYTHONPATH=pipeline` and the workflow dependencies.
Verify checks the revision, certificate, world and every file digest.
Compare the three local asset hashes with the intended scene before using
the decisions. Each tile in the manifest contains only approved records.
Tile origins are in EPSG:5382. GLB positions use east, up and negative north.
Draw a supplement once under its owner, even when the support spans tiles.
Apply visibility changes by prop ID. Never combine the approved GLB with
the owner's review supplement. To undo a pass, detach the derived catalog.

## Rules

- **Geometry.** Start with the original single-sector pass. If the building
  extends across a boundary, read every intersected sector and check the
  neighboring footprint packages and street triangles. Keep the owner's
  original frame. Sample ring vertices at intervals up to 2 m, including
  courtyards. Shared samples must agree within 5 mm. Missing neighboring
  coverage remains a dependency. The terrain-following base requires
  relief at most 4 m and at most the measured median building height.
  The flat roof must clear all sampled ground by at least 2 m and half
  the median height. Edge trims may remove up to 2% of the area to a
  depth of 25 cm, preserving the polygon and hole count. Trimmed outlines
  always require review.
- **Building approval.** Only closed, area-checked solids from rejected
  height estimates can qualify. Require an unchanged footprint, complete
  boundary support, at most 50 cm of relief, minimum 2 m wall clearance
  and no competing local roof interior. The resulting volumes are
  simplified estimates. They provide no evidence of actual roof detail.
- **Props.** The only automatic change hides an inferred LiDAR canopy
  trunk when the owner road encroaches by more than half the placement
  radius. Keep the original inventory record. Stop marker substitutions,
  tree resizing and lesser overlaps remain in the review layer.
- **Colors.** Use only new measurements from the current evidence pass.
  Require the same wall, endpoints, building, material and color, the
  original high-confidence classification, at least three calibrated
  views, distinct source IDs analyzed in that sector, normalized color
  spread at most 0.03 and valid sRGB channels. Preserve limited-confidence
  observations for subsequent review.

## Targeted follow-up

Use `operation=recover` with the same checkpoint and certificate, plus
`quality_owners` and `photo_limit`. This refreshes only the owners added by
the checkpoint for the recovery product. The integration export retains
the whole world. The campaign resumes the latest verified evidence.
An unchanged certificate can therefore produce a new photo revision.

When a query saturates, rank clusters of remaining wall midpoints offset
16 m toward the street. Query at most four additional windows, each up
to 56 m across. These are metadata queries. Keep the image budget, frame
exclusions and original measurement gates. Probe each half of the wall,
favor stronger paired views and use spare slots for another position at
least 2 m from views already selected for that wall.

Read `survey.json` in `regional-quality-report`. The `recoveryViews` entry
gives a reason for each unresolved attempted wall.

| Reason | Follow-up |
| --- | --- |
| `no-fresh-pair` | Seek a different capture sequence or a licensed complementary source |
| `pair-outside-budget` | Revisit the owner with remaining camera capacity |
| `no-usable-sample` | Check pose, transfer, occlusion and usable wall pixels |
| `single-sample` | Seek another independent measurement |
| `failed-consensus` | Recheck separation, calibration and color agreement |

## Restored checkpoint results

The [offline audit](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51883365778)
covers 352 sectors and preserves the 48,327 original accepted buildings.
All 214 earlier fallback meshes retained their vertices and indices.

| Previous deferral | Cases | Additional previews | Remaining |
| --- | ---: | ---: | ---: |
| Neighbor terrain | 29 | 24 | 3 missing sectors and 2 conflicts |
| Ground support | 18 | 13 | 5 insufficient clearances |
| Footprint conflicts | 10 | 4 | 6 conflicts |
| Total | 57 | 41 | 16 |

Of 255 preview buildings, 125 qualify for the derived catalog, including
10 newly recovered buildings. Of the remaining 130, 125 need ground
review, four need outline review and one intersects a local roof. The
catalog also accepts 683 of 1,330 prop preview changes. The offline
run has no new photos. The [live follow-up](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51882410973)
uses a separate budget of up to 48 images per eastern Rivera sector.

Attribution follows [the Rivera handoff](regional-rivera.md#sources).
The fallback catalog contains derived geometry and decisions only.

## Retained catalog

[The compressed offline catalog](../../pipeline/reference/recovery-approved.zip)
contains the approved manifest at its root and only its referenced GLBs.
Use the extracted directory as the argument to `verify`. The expected
revision is `e1b6f4daa2e3fba9176b6862d8a0a6aa841183784199e126f9690f68a3b37d77`.
The archived manifest covers the frozen world before additional photo passes.
