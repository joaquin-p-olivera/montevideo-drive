# Diamantis at street level

This comparison isolates the ground-floor correction in regular Play. The earlier
[weather study](../rivera-weather/) and its videos predate this change.

| Camera | Before · 8095fc4b | After · 85bf6c69 |
| --- | --- | --- |
| Rivera at Solano López | [Corner](before/corner.jpg) | [Corner](after/corner.jpg) |
| 725 · uphill | [West](before/725.jpg) | [West](after/725.jpg) |
| 606 · mid-slope | [Middle](before/606.jpg) | [Middle](after/606.jpg) |
| 568 · downhill | [East](before/568.jpg) | [East](after/568.jpg) |
| Solano López · covered stairs | [Access](before/solano.jpg) | [Access](after/solano.jpg) |
| Looking uphill along Rivera | [Overview](before/avenue.jpg) | [Overview](after/avenue.jpg) |
| Corner at 22:00 | [Night](before/night.jpg) | [Night](after/night.jpg) |

## Street evidence

The numbers are internal building IDs. The reference photographs are linked
for comparison and are not included as textures.

- [Rivera corner](https://www.mapillary.com/app/?pKey=1430037115260577)
  and [view along the frontage](https://www.mapillary.com/app/?pKey=2647459282361302).
  Fixed glazing continues above the pale band even at the high end of the street.
  The former steps, handles and projecting canopy here were inferred from grade.
- [Middle tower](https://www.mapillary.com/app/?pKey=482303326220669)
  and [terrace](https://www.mapillary.com/app/?pKey=496608978451606).
  Thin frames cross the glass in front of recessed piers. The pale fascia
  continues below the glass guards between towers.
- [Lower end](https://www.mapillary.com/app/?pKey=368341884606105).
  The ground falls away from the shared slab, exposing a second row of windows.
- [Corner return](https://www.mapillary.com/app/?pKey=805168466797526) and [Solano López](https://www.mapillary.com/app/?pKey=854912965423351).
  The covered stair, central handrail and brick return stay on this side.

The proportions of the frames and piers are estimates. The rooms behind the
glass and their night lighting are illustrative. No interior access is implied.

## Capture

From `web/`, build each revision with `npm run build:babylon`, then run
`python tools/babylon/diamantis_fronts.py OUTPUT` using the same script on
both revisions. Use separate output folders. The script uses the Playwright
setup in `solano_capture.py`. Set `CHROMIUM` to the browser executable if needed.

Both runs use regular Play, Ultra, WebGPU in Chromium with SwiftShader, automatic
exposure and clear weather. Fixed poses at 16:00 and 22:00 are in the script.
The JPEGs are native 1920 × 1080 browser captures. These are visual checks only.
