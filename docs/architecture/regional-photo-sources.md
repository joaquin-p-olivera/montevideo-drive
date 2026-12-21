# Complementary street imagery for Montevideo

Use the [resumable catalog review](regional-facade-completion.md) to scan all flagged owners and export a deduplicated summary and per-sector review links.

## Decision after the 12-sector pilot

Keep the automated color check on Mapillary. Use Commons for manual
reference discovery around Villa Dolores and Parque Batlle. Check the
Panoramax catalog on later passes. Ask for authorized KartaView API
access before estimating its coverage. None of these sources supplied
a calibrated replacement triple in this metadata audit.

[Run 49833389697](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49833389697)
had seven owners with zero selections and 979 missing targets. A sector
can have imagery and still fail the selection filters. On 2026-12-16 UTC
the two public catalogs returned the following results. All 14 searches
completed below the cap. Counts use the same 45 m margin as the survey.

| Owner | Commons JPEGs | Reported labels | Panoramax points |
|---|---:|---|---:|
| x-8_y-9 | 19 | 16 BY-SA 3.0, 3 BY-SA 4.0 | 0 |
| x-14_y-9 | 10 | 8 BY-SA 3.0, 2 public domain | 0 |
| x-5_y-6 | 1 | 1 BY 4.0 | 0 |
| x-18_y-2 | 0 | — | 0 |
| x-24_y0 | 0 | — | 0 |
| x-24_y1 | 0 | — | 0 |
| x-25_y1 | 0 | — | 0 |

The 30 JPEGs had distinct Commons page IDs in this sample. One additional
file was Ogg video. None of the JPEG records returned a GPSImgDirection
tag. A geotag can refer to a subject or a camera and says little about
the wall in view. For example, the only result in x-5_y-6 was a
[spider](https://commons.wikimedia.org/?curid=110413435). Potential
historical references include [Líber Arce in 2012](https://commons.wikimedia.org/?curid=54461903)
and [Hospital Pereira Rossell in 2010](https://commons.wikimedia.org/?curid=54236691).
Check the construction date and contemporary appearance before using a
reference. Never infer a current tint from a filename or a nearby point.

## Review recovery candidates

The recovery plan and the published report flag `reviewSources` when a
complete search found no inventory, no visible target, only historical
images or too few usable views to select a group. These flags prioritize
a metadata review. They cannot establish that a provider has no coverage.
Partial searches, invalid camera context, failed transfers and analyzed
frames without useful samples go to recovery first. Use the latest report
after recovery to avoid reviewing gaps that have since been filled.

The audit accepts the sealed gap report directly and follows its priority
order. The sector polygons describe ownership. Metadata probes still use
the 45 m search margin.

```bash
python pipeline/regional_adaptive_sources.py --details data/seed/gaps.json --out data/source-audit.json
```

## Reproduce from a published survey

Use the regional pipeline environment and the `details.json` in
`regional-street-fronts`. This optional command contacts public metadata
APIs independently of Actions, live acquisition and the game.

```bash
python pipeline/regional_adaptive_sources.py --details data/seed/details.json --out data/source-audit.json
```

The command verifies the details digest and reads up to 12 sorted
`review.noSelections` IDs. For larger surveys continue with `--offset 12`,
then 24 and so on. It converts each expanded EPSG:5382 box to longitude
and latitude and checks returned points back in grid coordinates.
One page per provider per sector, at most 50 records each, plus one
Commons metadata lookup when needed. Only counts, bounds and provenance
are saved. Totals across adjacent boxes may double-count captures.

- `ok` means a successful bounded query. Catalogs and search indexes change.
- `capped` means a full page or continuation. Treat counts as a lower bound.
- `unavailable` means the request or response failed. Coverage remains unknown.
- `headingTags` counts nonempty orientation fields, including zero degrees.
  A heading alone does not establish calibration, visibility or capture time.

## Rights and technical gates

- **Wikimedia Commons** · [Geosearch](https://www.mediawiki.org/wiki/API:Geosearch)
  and [Imageinfo](https://www.mediawiki.org/wiki/API:Imageinfo) expose
  coordinates, descriptive metadata and per-file labels. Check the
  [file page and reuse conditions](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)
  for each asset, including the basis for any public domain claim.
- **Panoramax** · The [federated catalog](https://docs.panoramax.fr/federated-catalog/overview/)
  indexes participating servers. The [STAC API](https://api.panoramax.xyz/api)
  can expose capture time, license, `view:azimuth` and interior orientation.
  Resolve the license and attribution on the originating instance for
  every item. Empty boxes are specific to the indexed snapshot.
- **KartaView** · Its [terms](https://kartaview.org/terms) specify CC BY-SA
  4.0 for street imagery. An unauthenticated metadata probe of
  `api.kartaview.org/2.0/photo/` for x-24_y1 returned “Restricted access!”
  in the response body. No other sectors were queried there. Verify API
  permission, quotas, sequence positions and camera parameters separately.

Before importing anything, record the source URL and ID, author, exact
license and version, attribution, changes and applicable notices.
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) permits commercial
reuse with attribution. [BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
and [BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) also require
an appropriate share-alike license when sharing adaptations. Review the
distribution path for derived textures, privacy, identifiable people and
other third-party rights. Hold uncertain items out of the asset pipeline.

A future adapter needs namespaced IDs, dated independent positions,
camera intrinsics and rotation, verified projections, and the same
[geometric and color checks](regional-adaptive.md) as the current survey.
The audit grants no asset permissions and writes no wall observations.
