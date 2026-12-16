# Regional street context for growth-300

The [planning run](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49706405144)
surveyed 240 cells in the window -32 -8 -8 2. Of 143 eligible cells, the
first plan chose 100. The distributed reconstruction exposed a failed
prop placement and conflicting frozen building references at the edge.
Four cells moved north inside the same window. The reviewed selection
records the exclusions and evidence. The updated 300 cells occupy
19.6608 km² with 47 frozen regions and 15 fresh rectangles requiring
22 source sheets. The target, selection and workload in
pipeline/reference/growth-300 reflect this revision. Use the target with regional_orchestrator.py via --spec.
This is a separate review layer. A valid growth plan cannot certify LiDAR
reconstruction, building seams, render performance or playability.

Run **Regional street plan** in Actions. Supply the ID of a new
**Montevideo road directions** run when the archive expires. To switch
targets, supply a **Regional planning and facades** run and its target
name. Manual runs refresh tagged OSM nodes from the Uruguay extract.
Pull requests use the reviewed node subset and its source digest.
The two sources may have different dates, retained separately.

For a local build use Python 3.12, shapely 2, pyproj and osmium.
Extract city.json from the directions artifact. Then run

```bash
export PYTHONPATH=pipeline
python -m unittest discover -s pipeline/street_plan_tests
ref=pipeline/reference/growth-300
python pipeline/regional_street_plan.py --target "$ref/target.json" \
    --directions data/roads/city.json --signs "$ref/nodes.json" \
    --inputs data/wfs --fetch --out data/result
```

Omit --fetch to reuse the recorded municipal files. Replace --signs and its
argument with --pbf and the path to a fresh Geofabrik Uruguay file for new
targets. Use a new output directory. Keep streets.json alongside the tile
files for CRS, input hashes, attribution and output checksums.

The IM supplies sidewalk, Rambla sidewalk, block and green-space polygons.
Visible roads are an approximation around vehicle axes, following the regional
9 m envelope and 3.5 m inner corridor. Green areas exclude the outer envelope.
Both corridors exclude blocks and sidewalks. Curb candidates follow common
boundaries before clipping. They can include islands and still need elevation
and access checks. No sink margin, paint, traffic phase, collision shape or
physical pole position is asserted. Axes split at tile boundaries retain the
source direction. Unknown remains unknown. Coordinates are east/north metres
in EPSG:5382. Points use half-open sector ownership.

Sources are Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL via Geofabrik. Retain attribution and ODbL terms for the derived
database. The reviewed node extract (2026-12-15 UTC) contains 552 traffic
signal nodes, 259 crossings, 138 stop and 122 give-way nodes. Individual
nodes can refer to different approaches of the same junction.

## Inspecting the archive

Open **streets.html** in the extracted regional-street-plan artifact.
The overview switches between the expansion, missing directions and mapped
nodes. Pick a cell, then a line or node to read its source identifier.
The report simplifies polygons to 15 cm tolerance for display. Use the
original tile JSON for engineering. Build it with

```bash
python pipeline/regional_street_plan_report.py --folder data/result --target "$ref/target.json"
```

![Street review for the expansion](regional-street-plan.png)
