# Campaign quality and integration · stage 11.3

A completed [territorial campaign](regional-expansion-campaign.md) starts a
separate quality job on a clean runner. The certified checkpoint remains
available even if the integration job fails. Intermediate checkpoints do
not trigger automatic exports.

To refresh an older world, choose **Territorial expansion campaign → quality**
and supply the checkpoint run ID and its certificate. This operation
uses the existing grid and does not reconstruct buildings with Roofer.
For the [350-sector checkpoint](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51459204033)
use run `51459204033` and certificate
`109d9bbeccc862475bf6476864e7566f82bab9063c29b3f08e07ec82c4ebf048`.
Preserve the upstream artifact before its scheduled expiry.

## Camera budget

New owners in a build automatically use street-front targeting. In the
quality job, `quality_owners` sets the maximum number of additional owners
across the restored map. It defaults to zero. A value of four and
`photo_limit=8` allow at most 32 additional selections on a successful
pass. A transfer error can trigger one retry. A limit below two leaves
the work queued. Only manual workflows with a positive survey budget
need camera credentials.

The queue sorts owners by previous targeted passes, missing share, then
missing count. Known walls and previously recorded image IDs are excluded.
The photo cap scales with the gap and never exceeds two per missing wall
or the per-owner limit. The selector looks for pairs of positions at
least two metres apart that see the requested segments. It subdivides
previously truncated inventories. A selected pair still has to pass the
existing measurement and geometry checks. Unconfirmed colors stay estimates.

New build observations travel with the campaign checkpoint. Extra quality
observations belong to the integration artifact. Repeating the standalone
job uses the latest retained successful evidence for this certificate.
See [territorial recovery](regional-recovery.md) for a targeted pass over
the added sectors or an offline audit of the original checkpoint.
The job does not replace the certified seed or publish photographs.

## Legacy navigation

For owners without navigation, project the archived sidewalk GLB triangles
to municipal XY and subtract the road surface. Join a halo from neighboring
sectors before eroding the walkable surface. Remove building footprints
and furniture clearance disks using the existing 1.20 m simulation profile.
Rebuild the portal and crossing graph across native and recovered meshes
and recheck obstacles across ownership boundaries.

Missing ground stays absent. Recovered sectors have no inferred ramp
inventory or invented junctions. Use the survey status in each sector
when evaluating accessibility. A portal represents a traversable boundary.
A connected map can still have disconnected pedestrian components.

## Reading the artifacts

`regional-quality-report` contains three JSON files for quick inspection.

- `quality.json` reports terrain sample and surface coverage, measured
  versus estimated tints, candidate and procedural openings, wall-plane
  residuals, usable navigation triangles and review reasons by sector.
  The measured fraction is null when there are no indexed fronts. A
  residual measures the wall fit to the reconstructed mesh. Independent
  photographic agreement requires additional reference measurements.
- `survey.json` lists priorities, budgets, visited owners and accepted
  segment counts from the optional quality pass.
- `integration.json` pins the source certificate and world and index
  revisions. Its hashes cover the full integration artifact. Use a
  trusted workflow's manifest digest for integrity verification.

Extract `regional-integration` into a single root. Both entry points use
paths relative to this root. They are integration inputs for review.
Nothing in the job switches the live renderer, simulation or Pages.

| Consumer | Entry | Contents |
| --- | --- | --- |
| PE | `pe.json` | Terrain, streets, owned buildings, props, asset digests, cross-sector dependencies and near/far facade GLBs with wall metadata |
| GE | `ge.json` | Terrain and street meshes, building footprints, obstacle positions and radii, navigation triangles, blocked faces and shared `network.json` |
| DE | `observations.json` | Updated wall evidence and image history for this export |

Load dependencies by owner and building ID. Terrain and facade GLBs use
local east, up, south axes. World XY positions and footprint rings are
in projected metres. Navigation vertices use local east and north
millimetres relative to each sector origin. Use the shared graph for
portal endpoints, skip blocked triangles and review inferred crossings.
Inferred crossings confer no right of way. Footprints and radii are
collision inputs, not baked vehicle physics.

## Local reproduction

Install the GIS and Node validation dependencies from the workflow and
set `NODE_PATH` to the directory containing `gltf-validator`. Use a fresh
output path. The default invocation does not request imagery.

```sh
python pipeline/regional_campaign_quality.py --checkpoint data/checkpoint \
  --certificate "$CERTIFICATE" --out data/integration
```

To inspect a downloaded bundle independently, run from the repository root
with the expected integration revision from the trusted quality report.

```sh
PYTHONPATH=pipeline python -c 'from pathlib import Path; import sys; from regional_campaign_quality import verify; verify(Path(sys.argv[1]), sys.argv[2])' data/integration "$INTEGRATION_REVISION"
```

## Continuing a survey

Quality runs serialize on the checkpoint certificate. Both quality and a new
extension (next) look up the latest successful manual territorial workflow
with a matching regional-evidence-<certificate> artifact. The first 350-sector
import uses the pinned integration from run 51501845825. Keep the two JSON
files in durable storage before Actions retention expires. If all artifacts
are deleted, discovery cannot distinguish that from a first survey. Pass the
saved directory with --history for a reproducible local replay.

Verify the certificate, world, manifest, observation hash, wall identities,
old measurements and camera IDs, then reproduce the index before selecting
any new views. New passes reserve even skipped frame IDs. Earlier exports only
recorded analyzed IDs. Owners with fewer attempts go first, then the largest
missing shares. A failed yield triggers finer inventory on revisit.
survey.json records before/after counts and a complementary source queue with
EPSG:5382 bounds. Obtaining external imagery still requires a suitable licensed
source. A new campaign carries observations through the existing frozen-owner
migration. Resume and repair keep their pinned state.

## Derived elevation

Only incomplete height fields enter the repair pass. Use one global grid for
adjacent holes, including shared vertices. Solve the four-neighbor discrete
Laplace equation with known perimeter heights, skipping open components,
components over 512 vertices or cells more than six grid steps from support.
This is an estimate and cannot establish shorelines or recover survey detail.
PE and GE reference the same derived GLB. The descriptor records the source
hash and interpolatedXY grid indices from the southwest corner at 2 m spacing.
quality.json separates terrainKnown, terrainInterpolated and terrainUnresolved.
Neither the certified world nor its street and navigation meshes are rewritten.
