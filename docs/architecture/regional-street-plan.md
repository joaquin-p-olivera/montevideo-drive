# Regional street context for growth-300

The [planning run](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49706405144)
surveyed 240 cells in the window -32 -8 -8 2. Of 143 eligible cells, the
first plan chose 100. The distributed reconstruction exposed a failed
prop placement and conflicting frozen building references at the edge.
Four cells moved north inside the same window. The reviewed selection
records the exclusions and evidence. The updated 300 cells occupy
19.6608 km² with 47 frozen regions and 14 fresh rectangles requiring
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

## Road infrastructure survey

**Regional street plan** also produces a separate `regional-road-survey`
artifact. It works with any target accepted by the street planner.
The report is for inspection only. It never changes the certified world,
pedestrian routes, traffic rules or the game.

- Use a recent **Montevideo road directions** run for the direction and
  lane snapshots. Old runs without lane evidence produce unknown counts.
  The original growth-300 run has a pinned [lane subset](road-directions.md#lane-evidence).
- For a visual batch set `cloud_start` to a zero-based offset in numeric
  (x, y) sector order and `cloud_count` to 1–12. The workflow stages the
  required municipal sheets once, builds per-sector RGB contexts and
  checks terrain seams. A count of zero uses only the available Buceo
  reference orthophoto. Every run reports the full street target. Unobserved
  sectors in one batch do not invalidate observations from another.
- Enable `survey_signs` for Mapillary traffic sign vector features over
  the target. This requires the repository's Mapillary credential. Only
  derived observations enter the artifact. No access tokens, camera photos
  or signed URLs are needed for replay.
- To probe stage 9 routes, supply a run with `certified-world-backup` and
  the exact `world_revision` carrying a pedestrian network. The overlay
  records the network digest, sectors outside the street plan and skipped
  crossing count. Held routes are never promoted.

Local replay with Python 3.12, NumPy, Shapely 2, Pillow, pyproj, SciPy and
laspy with lazrs uses the same inputs. Each optional argument can be omitted.
Repeat `--cloud` for additional EPSG:5382 area or urban contexts.

```sh
python pipeline/regional_road_survey.py --streets data/result --out data/survey \
  --lanes data/roads/lanes.json --buceo --cloud data/urban/centro/context.laz \
  --world data/world --revision "$REVISION" --signs signs-mapillary.json
```

### Using the observations

Check `survey.json` for source revisions, totals and checksums. Within
each sector, `axes[].part` is the zero-based index in the original street
tile. Preserve its point order when interpreting forward and reverse.
`controls` are OSM nodes, including individual approaches. Mapillary
features carry their own positions. Same-class OSM nodes within 12 m are
context only. Neither source establishes exact pole pose. The existing
Buceo light detections use the original scene center in EPSG:5382.
`crossings[].edgeId` references the exact network revision. A nearby OSM
crossing within 4 m is additional context. An unmarked tag that disagrees
with a paint candidate is flagged. Never sum observations of one crossing
from these separate collections as distinct sites.

The RGB surface uses the highest non-noise return per 25 cm cell with
holes filled only within 1.5 pixels. Samples outside coverage stay unknown.
Probe axes with competing headings are rejected. The detector measures
white and yellow contrast relative to nearby pavement. It checks repeated
bands, paired transverse lines and possible stop lines near control points.
Candidates must recur at one or both of the ±3° heading offsets or remain
unstable. Longitudinal probes use nearly straight windows up to 12 m inside
a 0.5 m road margin. Line segments represent measurement windows, not full
lane dividers. A bright vehicle, glare or a shadow may mislead the detector.
A missing detection is never proof of absent paint.

Inspection example with the 300-sector plan and the local 304-sector
candidate from #304: 14 sectors intersected imagery, including the eight
rebuilt navigation sectors. Of 152 crossing probes, 15 showed stable
paired lines, one showed a zebra pattern, six were unstable, 37 had
unspecific transverse paint and 93 were inconclusive. Both reviewed Buceo
zebras conflicted with the road footprint. These are candidate counts,
not precision estimates. Check the orthophoto and independent street-level
views before using paint or sign geometry in production.

For resumable city-scale collection and geometry exports, see the
[cumulative road inspection workflow](regional-road-campaign.md).
