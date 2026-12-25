# Buceo at street level

[See the subsequent daylight pass and eight Street-to-Street comparisons](../daylight/README.md). The images, videos and measurements here refer to the earlier District-to-Street comparison.

[Open the viewer](index.html) from a checkout. Drag the divider, use the two buttons for complete frames or select **Recorrido** to step through the road positions. The [District](before.mp4), [Street](after.mp4) and [split](split.mp4) clips use the same camera, time, weather and inputs. [Audit data](audit.json) and the per-image JSON files accompany the captures.

## Scope

Street extends the [District profile](../district/README.md) from #321. The published game keeps its existing defaults. The paired route samples a clear day with Babylon WebGPU on Ultra, a GT, 100 traffic vehicles and 200 simulated pedestrians. The parked fleet is separate. Both versions use the same driving model, chase camera and collision shells.

| Area | Change and limits |
| --- | --- |
| Verdi | Two LiDAR footprints (977 and 1208) had custom fronts but also exposed stepped side walls. Fit additional bays only when the survey anchors match. Check ground-floor clearance against the access mask. |
| Physical depth | Recess glass behind jambs, build projecting sills and lintels, add eight open galleries to the coastal brick wing (1339) and layer the Laika display at Rivera. The window spacing, shop interior and balcony design are inferred. |
| Surface data | Derive a neutral local contrast field from the 4096 × 3724 municipal orthophoto. Reject saturated pixels and strong shadows. Store the residual in the street contact mask at its own resolution. The base material scans remain at their existing resolution. |
| Indirect light | Sample the baked sky horizon on either side of the surface normal to shade sheltered recesses. This estimates occlusion and bounced color without another shadow pass. |
| Trees | Add asymmetric folded lower crowns and root flares within the surveyed envelope. The new layer adds 108 triangles at close range and 36 at distance per affected crown. |
| Vehicles | Resample the SUV and hatchback player curves at intermediate detail for nearby traffic and parked vehicles. Fit rear doors, hinges and reflectors to the delivery van and adjust contact shading to axle spacing. The player GT stays identical. |
| Street edges | Vary curb joints and cement tone along the curb and carry local wear into the existing ground field. Road topology, sidewalk widths and parking rules stay fixed. |
| Depth | Reduce clear-day haze, adjust the sun and ground fill, and limit grading to daylight. The night and storm lighting settings remain available. |

The extra orthophoto and two body downloads total about 5.93 MiB on disk (JPEG and gzipped GLBs) when driving the GT, before caching or transport compression. Image decoding and resizing also use transient memory. The game can retain the base pavement and available vehicle bodies on a failed download. The paired benchmark rejects incomplete assets.

## Driving samples

| Road | Positions | Submitted indices | Mean absolute RGB change (0–255) |
| --- | ---: | ---: | ---: |
| Rivera | 12 | +2.88% | 5.56 |
| Verdi | 9 | +4.60% | 17.97 |
| Juana Pereyra | 12 | +4.63% | 5.16 |
| All | 33 | +4.60% | 6.18 |

The table reports medians over matched positions. The index column compares each Street frame against its District control. The RGB column first averages absolute pixel differences over the three channels. It describes the size of the visual change without rating its quality.

Median mesh counts went from 1,250 to 1,259, with 116 and 116 textures respectively. Submitted indices measure geometric workload. Use the paired benchmark on a physical GPU to assess frame pacing.

## Close traffic comparison

These are two different comparisons. The main viewer compares District with the current Street profile. The following native-size crops compare Street at `13c44de` on the left with the optimized traffic on the right. The GT, camera and population stay fixed.

| Rivera, SUV | Juana Pereyra, close traffic |
| --- | --- |
| [![SUV comparison](rivera11.png)](rivera11.png) | [![Coastal traffic comparison](pereyra03.png)](pereyra03.png) |

The SUV body drops from 50,192 to 20,056 triangles and the hatch from 49,688 to 19,768, excluding wheels in both cases. The five contact patches use 168 triangles per car instead of 480. The fleet retains its existing wheel matrices, plates, collision envelopes and distance thresholds. If the player's own full body is already decoded for that type the fleet can reuse it. The two additional compressed files together weigh 559,925 bytes.

The [matched Street audit](traffic.json) records 5 stills and 33 motion positions. Relative to the original Street profile, the median change in submitted indices across motion samples was −4.32% (Rivera −0.07%, Verdi −4.21%, Juana Pereyra −6.12%). The previous median overhead against District was +9.36%. The new overhead is +4.60%. These medians use different denominators. Each crop covers the same 480 × 352 pixels in both images. The average absolute change per RGB channel was 1.17 on Rivera and 1.72 on Juana Pereyra on a 0–255 scale. This includes background pixels. Fine highlights, mirrors and trim differ at close range. A stepped windshield reflection remains on both versions.

Run `node tools/coachwork/traffic.mjs` from the web directory to regenerate the two assets. To repeat the traffic-only audit, capture the Street profile from `13c44de` and the current checkout in separate directories as shown below, then run `python tools/babylon/traffic_review.py "$old" "$dir" "$out"`. Preserve the original frames and JSON in both directories.

## Reproduce

Build and serve the game using the [parent instructions](../README.md).

- Drive with `play.html?rivera=street&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`.
- Measure with `play.html?test=1&route=rivera&pair=street&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30`. Click **Comparar las dos versiones** once. Keep the tab visible and the window size fixed through the automatic reload. The JSON uses `baseline` for District and `studio` for Street. Check the reported dimensions, backend, frame time percentiles, missed budgets and GPU timing where available.

From the web directory with Chromium, Python Playwright, Pillow, ffmpeg and ffprobe installed, regenerate both sides as follows.

```sh
export CHROMIUM=/usr/bin/chromium
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
dir=$(mktemp -d)
for profile in district street; do
  for mode in stills motion; do
    python tools/babylon/district_review.py "$dir/$profile$mode" "$mode" "$profile"
  done
done
python tools/babylon/district_review.py "$dir" compare street
```

The supplied control reuses the original #321 District frames. Those motion samples predate the readiness flag. The audit checks the flag on both sets of stills and on the new motion samples. All pairs must match on camera, vehicle, simulation time, population, streaming state and resolution. The straight input on Verdi approaches an oncoming car near tick 161, so both clips use only the nine positions through tick 154. The other two routes each have twelve positions. The clips display four samples per second, slightly retimed from the original ticks. SwiftShader is used for visual inspection only.

## Credits

© Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Photo and sky credits](../../../../web/public/textures/rivera/CREDITS.md) cover the adapted Mapillary frames [1632134304603562](https://www.mapillary.com/app/?pKey=1632134304603562) by sirgabouy, [948623405680440](https://www.mapillary.com/app/?pKey=948623405680440) and [815500779350938](https://www.mapillary.com/app/?pKey=815500779350938) by the linked contributors, CC BY-SA 4.0, and Blouberg Sunrise 2 by Poly Haven, CC0. [Model credits and regeneration](../../../../web/public/models/CREDITS.md) cover Car Concept by Eric Chadwick and Darmstadt Graphics Group GmbH, Cesium Man and Cesium Milk Truck © Cesium, 2017, CC BY 4.0.

Additional neighborhood references on Mapillary include [1894807567342159](https://www.mapillary.com/app/?pKey=1894807567342159), [815500779350938](https://www.mapillary.com/app/?pKey=815500779350938) and [1394730875792148](https://www.mapillary.com/app/?pKey=1394730875792148). They inform the local visual vocabulary. The new geometry is an interpretation of the surveyed shells and nearby architecture. No new street photos are distributed.
