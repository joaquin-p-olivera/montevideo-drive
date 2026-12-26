# Rivera and Solano López regional handoff

The [pilot](https://github.com/joaquin-p-olivera/montevideo-drive/issues/359)
uses a 300 m square centered at the shared node of roads 79, 81, 83 and 85.
In EPSG:5382 the center is (580252.08, 6138151.60). The bounds are
(580102.08, 6138001.60) to (580402.08, 6138301.60). The western sectors
account for 46,176 m². The two eastern sectors supply the remaining
43,824 m². Each sector is stored at its full 256 m size.

## Certified run

The [campaign](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51875118574)
retained all 350 original sectors and 69 source packages. The restored
world covers 23,068,672 m² in 352 sectors with 48,327 buildings and
79,226 props. The following counts cover **whole sectors**.

| Sector | Pilot area (m²) | Owned buildings | Props | Photo tints / street fronts |
| --- | ---: | ---: | ---: | ---: |
| x0_y-8 | 31,769.09 | 147 | 235 | 3 / 33 |
| x0_y-7 | 14,406.91 | 160 | 232 | 10 / 68 |
| x1_y-8 | 30,150.91 | 169 | 253 | 4 / 31 |
| x1_y-7 | 13,673.09 | 153 | 240 | 1 / 26 |

The eastern package accepted 322 of 325 candidate buildings and all
33,282 terrain samples. Its 493 props include 392 trees, two palms,
81 lamps, 11 containers and seven bus stops. Eight photographs supported
five measured wall colors. The other 52 new street fronts retain estimated
colors. Three rejected reconstructions and 289 props flagged for review
remain visible in the build diagnostics.

The first composition found a missing reference to
`mvd-2823b767b5d1a3e8539d84e8`. Its verified western footprint lies 1.41 m
from the receiving batch's processing edge. The urban extractor rejects
footprints within 1.50 m of that edge. The combined catalog now loads
the mesh from x0_y-7 into x1_y-7 by dependency. The rerun recorded one
such repair and zero residual owner overlap. No sector was substituted.

The [independent restore](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51876995699)
verified all 12 internal surface comparisons and both diagonal terrain
checks. All 18 unresolved exterior references belong to x1_y-6, x2_y-7
or x2_y-8. Their recorded footprints have zero area inside the square.
The browser certification visited every sector and sampled the regional
route 77 times. The route peak of 15,754,960 resident and reserved asset
bytes is below 32 MiB. This measures the regional lab's streaming budget.
The local A/B comparison, cold drive, GPU frame rate and memory remain
separate tests.

## Rebuild from the certified parent

Use [Territorial expansion campaign](../../.github/workflows/regional-territorial-campaign.yml).
The bounds are half-open grid indices. A new campaign queries live municipal
services again. Use the saved checkpoint for an exact replay.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=campaign -f campaign_source=next \
  -f checkpoint_run=51459204033 \
  -f certificate=109d9bbeccc862475bf6476864e7566f82bab9063c29b3f08e07ec82c4ebf048 \
  -f area="1 -8 2 -6" -f count=2 -f batch_size=2 \
  -f photo_limit=4 -f quality_owners=0
```

The history replay rebuilds all front data with the current detector. Its
recipe digest covers the whole PBR module, including rendering functions.
If that digest changes, the verifier recomputes the historical index seal
with the certified parent's recipe label. Every other field must still
match, including each sector hash, observations and survey jobs. The new
index retains the current recipe. Changed content stops the extension.

To restore the two-sector result, while the archived checkpoint is retained,
run the following command. The `verified-campaign-report` artifact contains
`summary.json`, `certificate.json` and the `rivera/` folder used here.

```sh
gh workflow run regional-territorial-campaign.yml \
  -f operation=verify-rivera -f checkpoint_run=51875118574 \
  -f certificate=3d7993d1c6a92e1e82ecc952d356097a042ebf397e0228027dddb0eddfb4788e
```

## Inspect the data

The review pack in `pipeline/reference/rivera/` contains the complete
catalog and a subset of its geometry. Unpack it into a new directory.

```sh
pack=pipeline/reference/rivera
out=data/rivera
mkdir -p "$out/assets"
gzip -dc "$pack/world.json.gz" > "$out/world.json"
for src in "$pack"/assets/*.glb.gz; do
  gzip -dc "$src" > "$out/assets/$(basename "$src" .gz)"
done
node web/tools/s18-coverage.mjs "$out/world.json"
REGIONAL_CATALOG="$out/world.json" node --test web/tools/test-regional-streaming.mjs
PYTHONPATH=pipeline python -m unittest discover -s pipeline/territory_tests -p test_rivera.py
```

- `rivera.json` records the independent GE audit, asset inventory, facade
  evidence counts, boundary comparisons and storefront candidates.
- Each core has terrain, streets, buildings and props. When a core refers
  to buildings across its boundary, load the owning sector's building GLB
  and select just the dependency IDs. The other layers of those neighbors
  are outside the pack. Donizetti is a catalog coverage check. Use the
  full archive for driving outside these four cores.
- The checkpoint's `world.zip` retains the complete source catalog,
  metadata and assets. The [integration](regional-campaign-quality.md)
  contains the separate PE and GE inputs. Neither operation changes
  the live Babylon scene or the published corridor.

## Ownership at the storefront

The local origin is (580350, 6137950). The design pivot at local
(−74.879, 191.038) is in x1_y-8. The Babylon pilot applies
(x + 116, h − 15, 188 − y) once. PE sets the ground contact.

The report compares the union of the projected roof triangles of local
building 879 with owned regional footprints in the same metric frame.
A unique interior overlap with intersection over union of at least 0.80
nominates a candidate for review. A 2 cm band accommodates the combined
half-step XY errors of the local 16-bit roof and regional centimeter grid.
All overlaps are reported. Two neighbors touch only the band (0.037 and
0.001 m²). The remaining candidate is `mvd-a983bda30308f1382e2ebade` in
x1_y-8, with 174.024 m² of overlap and 0.988051 IoU. The regional mesh
minimum is 14.00 m and the local base is 13.40 m. These are different
geometric references. Do not translate the scene by their difference. A roof projection can
differ from a ground footprint. Keep local 879 visible until PE verifies
the owner and the cutover in both directions. No automatic suppression
or assumption of a cadastral identity is made.

## Sources

Intendencia de Montevideo, 2024 LiDAR and municipal WFS.
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
ODbL. Mapillary contributors, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
The pack contains derived geometry and evidence counts. It excludes raw
point clouds and photographs.
