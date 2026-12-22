# Montevideo territorial plan

Run **Montevideo territorial plan** with the default `plan` operation in Actions and open `index.html` in the
extracted `montevideo-territory` artifact. Use the selector to inspect a
land category or any of the 62 neighborhoods. Click a sector or enter a
grid ID such as `x-27_y2`. The offline map loads no external resources.
This mode uses no LAZ downloads. For reconstruction, see the
[expansion workflow](regional-expansion.md).

## Reviewed footprint

The department uses the union of all seven IM polygons, including islands.
A cell belongs to a scope whenever it has positive intersection area,
including small coastal fragments. Area is measured in EPSG 5382, clipped
to the department and the requested scope. Multiple categories and
neighborhoods can touch one cell. Adding cell counts across rows would
double count mixed cells.

| Scope | Area (km²) | Cells | Certified cells | Pending | Area in certified cells (km²) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Department | 528.705 | 8,520 | 300 | 8,220 | 19.643 |
| Urban | 175.648 | 3,221 | 300 | 2,921 | 19.495 |
| Suburban | 37.911 | 952 | 7 | 945 | 0.145 |
| Rural | 311.909 | 5,561 | 0 | 5,561 | 0 |
| Requires analysis | 1.486 | 62 | 0 | 62 | 0 |
| Conflicting categories | 1.279 | 163 | 0 | 163 | 0 |
| Unclassified | 0.472 | 1,044 | 3 | 1,041 | 0.003 |

The 300 full grid squares cover 19.6608 km². The figures above exclude
parts outside the boundary. Their certified footprint covers 3.72% of
departmental land and 11.10% of uncontested urban land. Certification
refers to the regional archive. It makes no claim about playable coverage
or streets and facades being visually complete.

## Reproduce offline

Use Python 3.12 with the GIS dependencies in
[the workflow](../../.github/workflows/regional-territory.yml). The pinned
run uses Shapely 2.2.0. Run from the repository root.

```sh
export PYTHONPATH=pipeline
python -m unittest discover -s pipeline/territory_tests
python pipeline/regional_territory.py \
  --survey pipeline/reference/territory/edge-survey.json --out data/territory
CHROMIUM_PATH=$(command -v google-chrome) python pipeline/territory_tests/check_plan.py data/territory
```

The generated files are

- `plan.json` with a content revision, area and workload summaries, street
  survey windows and all cells. `bounds` are 256 m grid rectangles.
  `processingBounds` include a 60 m halo. `zonesM2` and `neighborhoodsM2`
  report the clipped intersections. A missing neighborhood is left unassigned.
- `sectors.geojson` with complete cell footprints in longitude and latitude
  for GIS tools. The properties contain the clipped areas in square metres.
- `neighborhoods.csv` with per-neighborhood totals. Neighborhood geometry
  is an independent municipal overlay and can have gaps and overlaps.
- `index.html` with the interactive map and `checksums.json` with file digests.

### Work queue

The sample contains four municipal survey candidates from `x-27_y2` to
`x-24_y2`. Each has parcel area, street length and sidewalk area. Four
earlier repair exclusions remain on hold and nine sectors lack full
LiDAR envelope coverage. The remaining 8,203 unsurveyed sectors are
grouped into 52 non-overlapping windows of at most 256 cells. The rectangles
span 9,786 cells including padding, coast and known cells. Only listed
targets need a survey. A total of 842 distinct LiDAR sheets intersect
pending halos. Envelope coverage never guarantees actual returns, surface
quality, current URLs or the size of a download.

Queue order uses minimum four-neighbor distance from the certified cells,
then descending urban area and stable window coordinates. Paths through
untested cells are provisional. A null distance means a block or no
connected route. The four disconnected survey prospects remain visible.
The list estimates work in cells, survey calls and sheets. CPU time and
cost require benchmarks for the chosen workers and caches.

Pass the four integers in a job's `indices` to
[regional survey](../../pipeline/regional_survey.py). The east and north
limits are exclusive. For example, to refresh the four-sector control

```sh
python pipeline/lidar_catalog.py catalog
python pipeline/regional_survey.py --indices -27 2 -23 3 --out data/edge.json
python pipeline/regional_territory.py --survey data/edge.json --out data/updated
```

Supply one `--survey` per retained report on each rebuild. Overlapping
windows must agree. Stale sheet references and incomplete reports fail.
With no reports supplied, survey evidence is unknown. The selector in
[regional growth](regional-growth.md) still verifies the full archive,
connectivity, package constraints and current evidence. Review repair
exclusions before proposing a growth window. A candidate alone cannot
authorize changes to the archive.

## Sources and refresh

- Intendencia de Montevideo [WFS](https://montevideo.gub.uy/app/geoserver/ows?service=WFS&request=GetCapabilities)
  `mapstore-base:cb_v_sig_departamentos`, `citim:ot_citim_v_categorias_suelo`
  and `mapstore-tematicas:fa_sig_lidar2024_v4`. The December 21, 2026
  snapshot preserves geometry, category and 870 sheet envelopes with
  URL availability. It omits municipal staff fields and download URLs.
- The [neighborhood reference](regional-neighborhoods.md) supplies
  `mapstore-tematicas:zon_v_sig_barrios`. The four-sector survey retains
  aggregate counts and dimensions only.
- The sealed front index from [run 50851294792](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50851294792)
  pins the [certified world](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667).
  Its exact sector IDs are cross-checked against growth-300. To advance
  the baseline, pass a new certified front index with `--index` and its
  matching `--world-revision`. The caller must verify the new archive first.

The IM urban geometry includes a collapsed ring. The loader recovers
polygonal components and refuses repairs that change area by 0.01 m²
or more. Intersecting category pairs are unioned and counted once in
the conflict bucket. Land outside every category is unclassified.
Boundary cells with inconsistent block clipping are recalculated directly
from source polygons. Total area checks run independently for each scope.

To stage fresh public layers, run
`python pipeline/regional_territory_sources.py --out data/municipal.json.gz`,
then use `--sources data/municipal.json.gz`. Compare changes and refresh
affected surveys before replacing the reviewed snapshot. Default builds
are offline and reproducible from the checked-in inputs.
