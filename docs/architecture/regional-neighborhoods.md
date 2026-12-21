# Neighborhood architecture for Montevideo

This opt-in inspection layer follows [facade completion](regional-facade-completion.md).
It varies the near geometry of synthetic details. The world archive, evidence
queue, measured tints and materials, candidate openings, shell heights and
far meshes remain unchanged. The browser game does not load these previews.

See [photographic architecture review](regional-architecture-photos.md) for the optional image classifier, object localization and paired-view inspection.

## Geography and provenance

© Intendencia de Montevideo, open municipal data, retrieved 2026-12-21
from the [municipal WFS](https://montevideo.gub.uy/app/geoserver/mapstore-tematicas/ows?service=WFS&version=2.0.0&request=GetCapabilities).

| Layer in mapstore-tematicas | Identifier | Coverage |
|---|---|---:|
| zon_v_sig_barrios | nrobarrio | 62 neighborhoods |
| ot_v_pat_lim_areas | planesp | 12 heritage areas |

The derived file in `pipeline/reference/regional_neighborhoods.json` keeps
normalized rings in EPSG:5382, quantized to centimeters, codes and names.
It omits unstable GeoServer IDs. To review a new snapshot run
`python pipeline/regional_neighborhood_map.py --out /tmp/neighborhoods.json`
and compare against the reference. Check municipal IDs, geometry, attribution
and the area and neighborhood group mappings before updating the pinned file.
Regular builds use the pinned data offline.

The survey splits walls at 8 m. The classifier joins touching, collinear
segments of the same building with 5 mm lateral tolerance, stopping at a
gap, bend or branch. The midpoint of the longest supported run anchors the
whole building, with endpoint order breaking length ties. This permits two
neighbors in the same sector to have different styles and keeps corner
buildings consistent. Only indexed street fronts contribute. The resulting
width may underestimate a partially occluded frontage.

A single neighborhood hit selects a base mix. Outside or ambiguous points
use a generic mix. A single heritage area can refine the mix for an assigned
building. Multiple hits remain visible in the report and retain the base
mix. An area designation says nothing about the legal status of an individual
building. Boundaries and photo observations are data. Architectural families,
their probabilities, accent palettes and decorative fittings are design
assumptions for visual review.

## Design rules

Height class takes precedence for towers. Elsewhere a stable building seed,
the supported frontage and the context select among compatible alternatives.
A typology describes only the street elevation. It does not establish the
interior layout, construction date, current occupancy or commercial use.

| Context examples | Typical details |
|---|---|
| Ciudad Vieja, Barrio Sur and Palermo | Patio-house and historic block fronts, cornice courses, radiating fanlights and iron rails |
| Reus Norte and Reus Sur | Low, narrow rows with coordinated enamel colors and paneled window heads |
| Centro, Cordón, 18 de Julio | Stepped Art Deco heads, apartment transoms and restrained stone finishes |
| Prado and Parque Batlle | Garden-house profiles, divided panes and roller shutters |
| Aguada and Capurro | Steel grids on broad low fronts, interspersed with terraces and apartments |
| Buceo and Pocitos | Coastal balconies, concrete fins, pale metalwork and taller balcony stacks |

The two tower families can appear citywide. Separate options for attached
houses, apartments and older blocks avoid uniform districts. The full mix
and coefficients are in `regional_neighborhoods.py`. The old trim labels
in `architecture.profile` control string courses and canopy stripes only.
Use `architecture.neighborhood` and the report's lookup for geography.
The seven inset patterns apply only to eligible procedural windows below
12 m. Shutters and shop displays take precedence. Shopfronts still require
an unambiguous parcel permit via `--municipal`, which makes live requests.
The deterministic comparison omits these requests.

## Replay and inspection

Use the same certified world, survey index and estimates as the
[completion workflow](regional-facade-completion.md). The **Regional facade
completion** workflow publishes a separate `regional-neighborhood-architecture`
artifact with the building assignments, GLBs, manifest and comparison.

```sh
export PYTHONPATH=pipeline
python pipeline/regional_neighborhoods.py --index data/seed/index --out data/neighborhoods.json
python pipeline/regional_neighborhood_check.py --world data/world --revision "$REVISION" \
  --index data/seed/index --estimates data/completion --architecture data/neighborhoods.json --out data/local
python pipeline/regional_fronts_preview.py --world data/world --revision "$REVISION" \
  --index data/seed/index --estimates data/completion --architecture data/neighborhoods.json \
  --tile x-31_y-13 --tile x-20_y-2 --tile x-5_y-9 --out data/inspection
python -m unittest discover -s pipeline/completion_tests
```

The report is sealed against the index, world and municipal revision.
Regenerate it when any input or design rules change. Omitting
`--architecture` restores the existing preview. The check samples up to
eight sectors, considering the first 30 eligible owners per sector to
cover varied contexts. It compares the same owners twice, checking photo
candidates, appearance, anchors, opening positions and exact far LOD
digests. The comparison lists which typologies the sample actually covers.

On [survey 50851294792](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/50851294792),
23,672 buildings with supported fronts map to 20 neighborhoods. Of 300
sectors, 109 include multiple neighborhoods. There are 4,035 buildings
with at least one heritage area hit, including three overlaps. All eleven
typologies occur. These figures describe the indexed corridor. Outside
it the reference geography is available, but geometry must still be
generated. Additional near geometry has a cost. Compare triangle and byte
counts on matched samples before considering runtime streaming or adoption.
No same-pose photographic validation of individual ornaments has been done.
