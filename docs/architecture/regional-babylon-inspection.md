# Regional Babylon inspection

Run **Regional road campaign** manually with the following inputs. Leave
pilot_revision empty for the existing road campaign. The pilot reads an
existing integration without writing to the checkpoint, game or Pages.

| Input | Example |
| --- | --- |
| world_run | 51501845825 |
| pilot_revision | 351e14ee33b4218c395f47852dbb9bb9fb40aa3088d3f51a8d34263b6d077872 |
| pilot_sector | x-21_y-7 |
| photo_limit | 6 |

Use the run containing regional-integration and the revision inside its
integration.json. The pilot verifies the manifest and each file used, PE
and GE alignment, the origin and the shared street and terrain descriptors.
A zero budget renders a control without accessing Mapillary. With 1–16
frames, only a manual run receives the camera credential. Inspect
regional-babylon-inspection for report.json and Babylon PNGs. Source images
stay in memory. The report retains Mapillary image IDs and capture dates.
Use the original Mapillary viewer for attribution and review.

For a local control, install the Python dependencies from the pilot job and
run npm ci in web. Set CHROMIUM_PATH to Chrome or Chromium, then run

```sh
python pipeline/regional_pilot.py --root data/integration --revision "$REVISION" \
  --sector x-21_y-7 --out data/control
```

## What to review

- Babylon uses a right-handed scene in metres, near facade detail on the
  selected tile and far detail on adjacent tiles. The visible ground covers
  the available 3 by 3 neighborhood. At an outer city border some geometry
  can still be absent. This is an isolated asset inspection with fixed
  lighting and a 250 m far plane. Performance and lighting differ from Buceo.
- Perspective photos with reconstructed rotations are rectified to a
  640 by 384 pinhole using the calibrated radial distortion, grid north
  and roll. Babylon checks all three axes before accepting each capture.
  Camera elevation uses nearest supported terrain plus an assumed 1.45 m.
  Pose error, older imagery and transient objects can affect the comparison.
- Mask2Former uses the pinned Mapillary Vistas semantic checkpoint in
  regional_pilot_vision.py. Use the model for inspection only and review its
  upstream license before any redistribution. Connected regions of 12 pixels
  or more are candidates. Counts include repeated views and fragmented
  objects. A projected crossing midpoint or curb endpoint within six pixels
  of a candidate box is a review link only. No ramp slope, traffic-light
  state, legal priority, sign meaning or collision behavior is inferred.
- For each image, compare static pixels after excluding sky, people, animals,
  vehicles and invalid borders. Below 15% usable support the frame is held.
  Lower RGB mean absolute error (0–255) and higher edge F1 (0–1, three-pixel
  tolerance) indicate closer agreement. Region errors require 256 supported
  pixels. Medians include only compared captures. Neither statistic measures
  recognition accuracy or a percentage of realism. Review comparisons by
  image ID before changing generators.

The selector favors views of different crossing and signal anchors and
separates camera sites by at least 30 m when possible. The anchors include
the bundled road review for legacy sectors lacking pedestrian junctions.
Those positions are search hints only. Only the current integration graph
can supply projectedLinks. A camera facing an anchor may still be occluded.

## Multi-view location

The pilot now reserves roughly one third of the requested budget for spread
and seeks two complementary views per primary camera, aiming 18 m ahead.
Missing companions release their slots to other views. Only perspective
frames passing the existing pose and crop checks participate.

The sealed report binds each corrected frame by SHA-256. In location,
observation keys use image ID / candidate index (zero based). Convert each
box center into a ray with the rectified focal length and inverse grid
rotation, then add the sector origin to its camera position. All positions
are east, north, native elevation in metres. Horizontal CRS is EPSG:5382.

* pending retains each unassigned ray. Only ground features get a provisional
  estimate from half-metre ray marching, stopping at unsupported terrain.
* landmarks uses same-class rays from distinct cameras with at least 3 m
  baseline and 5–90 degrees of parallax for the seed pair. Fit a least-squares
  point and add compatible views, rechecking depth, size, elevation and
  a seven-pixel per-view reprojection limit. Each observation is used once.
  A conflicting pair is held back. Same-class solutions within 0.8 m are
  suppressed. The canonical grid owner follows the fitted position.
* rmsPx measures agreement with image boxes. It cannot certify absolute
  survey accuracy, sign meaning, traffic priority or ramp accessibility.
  A two-view hypothesis may still be a false match. Repeated shapes, partial
  masks and assumed camera height remain sources of error. Triangulation
  uses one sector's camera budget and does not reconcile separate runs.
