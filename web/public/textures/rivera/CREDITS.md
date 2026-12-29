# Rivera storefront

[Photograph by sirgabouy on Mapillary](https://www.mapillary.com/app/?pKey=1632134304603562), 21 March 2026. The photograph and the adapted image in `display.png` are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The adaptation crops one display, corrects perspective and rescales the result. The adjacent bay with a pedestrian is excluded.

The source is the 2048 × 1542 Mapillary preview. The quadrilateral in source pixels, clockwise from the upper left, is (1708, 532), (2034, 444), (2034, 1022), (1708, 978). A projective transform maps these points to the four corners of a 384 × 320 image using cubic sampling. The game fits the result behind the glass of the corresponding middle bay on Rivera. The precise extent beyond the right edge of the photograph cannot be verified. The display depicts the date of capture. Other bays normally use illustrated stock. In the opt-in Rivera trial, the neighbouring grocery displays use differently cropped, shaded and brightened copies of this panel as proxies, also under CC BY-SA 4.0.

## Cloud cover

[Blouberg Sunrise 2](https://polyhaven.com/a/blouberg_sunrise_2) from Poly Haven, [CC0](https://polyhaven.com/license). The original [1K RGBE panorama](https://github.com/mrdoob/three.js/blob/dev/examples/textures/equirectangular/blouberg_sunrise_2_1k.hdr) supplies cloud density and optical thickness only. The solar disc, haze and sky lighting use the game's time of day.

## Verdi and Solano López

[Mapillary contributor, image 948623405680440](https://www.mapillary.com/app/?pKey=948623405680440), November 18, 2016, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The linked record identifies the contributor. The local survey export did not include a display name. The two adapted samples, including the projected copies, retain CC BY-SA 4.0. The historical lettering does not imply current occupancy.

From the 1920 × 1080 frame, `tools/babylon/district-materials.sh` rectifies a portion of the café fascia into `verdi-band.jpg` and a small stone sample under the right window into `verdi-stone.jpg`. Only the fascia uses a matched elevation. Stone is mirrored, sampled as a monochrome detail layer and reused on lower walls across blocks as an approximation. No street view imagery from Google is included.

[Mapillary contributor, image 815500779350938](https://www.mapillary.com/app/?pKey=815500779350938), February 25, 2019, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The linked record identifies the contributor. The survey export omitted the display name. The same script accepts this 2048 × 1536 frame as a second argument, rectifying the upper window and the opposite forecourt sign separately. Both adaptations (`verdi-window.jpg` and `verdi-sign.jpg`) and their projected copies retain CC BY-SA 4.0. Pane count, dimensions, setback and the reverse of the sign are visual estimates.

## Rivera corner window

The Volume profile also uses the top portion of the adjacent corner display from [sirgabouy's Mapillary frame 1632134304603562](https://www.mapillary.com/app/?pKey=1632134304603562), 21 March 2026. The perspective-corrected crop in `corner.jpg` and its projection are [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Run `sh tools/babylon/rivera-corner.sh path/to/1632134304603562.jpg` from web. The crop ends above the passerby. The lower shelves, room depth and light falloff are estimates. The other unsurveyed bays use a proxy from the middle display.

## Mineral surface field

`minerals.jpg` combines the Clay Plaster and Gravel Concrete CC0 scans
credited in [the texture register](../CREDITS.md). Rebuild with
`python tools/babylon/rivera_minerals.py` from the web directory with NumPy,
SciPy and Pillow installed. Red stores relative tone. Green and blue store
signed slopes around 0.5. The relief is inferred from the scans.

## Architectural glazing

[Rivera photograph by sirgabouy on Mapillary](https://www.mapillary.com/app/?pKey=1632134304603562),
21 March 2026. The perspective-corrected upper guard panel in
`diamantis-rail.jpg` and its repetitions are adapted under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Run `sh tools/babylon/diamantis-rail.sh path/to/1632134304603562.jpg` from web.
The 64 × 16 sample supplies only broad changes in the color of the glass.
Mullions, specular highlights and shadows are rendered separately.
The Verdi window from the credit above is reused as an illustrative
room backing under the same license. It does not depict the interiors
of the Rivera house or Diamantis. Neither photograph is embedded in the GLB.

The procedural meshes and diffuse light atlas in `models/buceo/rivera/frontages*`
are original to this project. Geometry references include municipal buildings
725, 606 and 568 and [the October street view of the pediment](https://www.mapillary.com/app/?pKey=1413783827577848).
The three stepped envelopes approximate the survey. Balcony divisions,
setbacks, glazing and interior details are artistic estimates.
The material set also uses the CC0 concrete, brick and clay plaster
scans listed in [the texture register](../CREDITS.md).
