# F4-01 · Montevideo road directions

Use **Montevideo road directions** in Actions or run from the repository root
with Python 3.12. Actions also refreshes the audit monthly. It never replaces
the checked-in pilot or runtime assets automatically.

```bash
python -m pip install numpy 'shapely>=2' pyproj osmium
export PYTHONPATH=pipeline
python -m unittest discover -s pipeline/road_tests
python pipeline/road_directions.py --fetch --sources data/input --out data/directions
python pipeline/road_directions.py --sources data/input --out data/replay
diff -qr data/directions data/replay
```

Use fresh directories for acquisition and output. Retain the inputs to reproduce
a snapshot. SHA-256 checksums, retrieval dates and source URLs are in each
output. Source links are also in pipeline/reference/buceo_directions.json.
Municipal inputs come from Intendencia de Montevideo WFS in EPSG:5382.
OSM via [Geofabrik](https://download.geofabrik.de/south-america/uruguay.html).
Direction data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL. Retain attribution and ODbL terms when redistributing the derived database.

## Contract for Gameplay and graphics

- city.json contains every municipal axis with geometry. IDs use the municipal
  gid. Inventory references use arco_id because different arcs can share a gid.
  The inventory contributes its survey date and raw doble_via value. It cannot
  establish permitted travel relative to point order. Neither that value nor
  the old two_way heuristic establishes a legal direction.
- buceo.json uses the actual network in props.json. The reviewed snapshot is
  pipeline/reference/buceo_directions.json. Check the ordered pts before
  joining by networkIndex. The ID hashes absolute XY in canonical orientation
  and survives reordering or reversal. Reversing points swaps forward/reverse.
  Geometry edits require a fresh export. Add the BBOX center to local XY
  and ignore elevation when comparing. Never apply a city axis directly to
  the snapped network. previous is for comparison only.
- forward follows pts, reverse runs against them, both permits either direction,
  unknown gives no permission. previewArrow is an optional center and bearing
  clockwise from grid north for visualization. Painted markings require separate
  confirmation. The osm array records way IDs, edit dates, explicit oneway and
  selected access and vehicle restrictions. Turn relations, lane rules, node
  barriers and complete legal routing are outside this direction audit.
- Sample at intervals up to 5 m. Require the same normalized name, tangent
  agreement of at least 0.85 in absolute value and proximity within 5 m
  (7 m for inventory context). Check all OSM edges within 1 m of the closest
  candidate for agreement. On snapped Buceo lines only, one missing end
  sample among seven or more may be tolerated. No interior gaps, ambiguous
  transitions, restricted travel, unsupported junctions or missing oneway
  tags qualify. Inspect reason and matchedSamples before adopting a result.

## Initial audit, 2026-12-16 UTC

The 33,502 municipal records include 28 without geometry listed in summary.json.
Of 33,474 axes, 23,789 have an inventory match and 9,166 have explicit direction
evidence (3,117 forward, 3,191 reverse and 2,858 both). Among 24,308 unknowns,
2,989 fall outside the selected road classes, including pedestrian and planned axes.

In Buceo 101 of 154 have evidence. Ten previously unknown segments gain a
direction. Three previous labels need review at zero-based indices 62 (Solano
López), 83 (Rivera) and 134 (Espinosa). The new audit returns unknown for all
three. Rambla indices 0 and 38 illustrate opposite orientations. Rivera index
8 illustrates two-way travel. The game network is unchanged.

## Reviewing the ten additions with GE

Run `python pipeline/road_directions_patch.py --out data/network-review.json`.
This creates a separate array for routing tests. It rejects stale geometry,
point order or previous labels. It keeps the existing 94 labels, including
the three disputed cases, so it cannot certify them. Review those separately
before shipping. No write to props.json occurs.

With the router in #126 at 9c1a1d9, the four car origins in
navigation-places.test.mjs each reach 15 of 17 pins with these additions,
up from 14. The west promenade becomes reachable. The Parador and Verdi
bus stop remain unresolved. Applying the entire strict audit instead leaves
8, 8, 4 and 4 destinations respectively. Rambla 33 and 34 follow their own
point order, 37 and 38 run against it. Verdi 45 follows point order.
Arrascaeta 57 and 82 still lack explicit directions.

## Lane evidence

The directions artifact includes `lanes.json` alongside `city.json`.
The extractor verifies the original Uruguay PBF checksum and uses the
OSM way IDs matched by the direction audit. Require complete probe coverage
and the same explicit integer total on every matched way. Preserve missing,
conditional, conflicting and unresolved cases as unknown. Total lanes do
not establish directional splits, arrows, access rules or physical markings.

The reviewed growth-300 subset uses [directions run 49705520913](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49705520913)
and the matching Geofabrik Uruguay snapshot of 2026-12-15. Rebuild with
the exact source bytes and the street plan for the target.

```sh
python pipeline/regional_road_lanes.py --directions data/roads/city.json \
  --pbf data/input/uy.osm.pbf --streets data/result --out data/lanes.json
```

Omit `--streets` for the citywide audit. Keep the source digests and
attribution to Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL. See [road infrastructure survey](regional-street-plan.md#road-infrastructure-survey)
for the inspection workflow.
