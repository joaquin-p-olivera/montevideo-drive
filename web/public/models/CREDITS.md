# Model credits

Car models from the [Kenney Car Kit](https://kenney.nl/assets/car-kit) by Kenney (www.kenney.nl), CC0 1.0 (public domain).
Files: `sedan.glb`, `suv.glb`, `van.glb`, `truck.glb`, `taxi.glb`, `police.glb`.

## Buceo cars

The `buceo/{suv,sedan,hatch}-{player,street}.glb` files are original designs for
Montevideo Drive. Built in metres with `node tools/coachwork/build.mjs` from
the web directory, using the simulation dimensions in `src/carmodels.js`.
Each file contains one wheel at the origin for instancing and a separate
chassis. No external brand marks, photographs or third-party vehicle meshes
are embedded. The repository license applies to these six files.

## Rivera study vehicle

`buceo/concept.glb.gz` adapts [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Original public domain concept by Unity Fan. The adaptation omits logo, license plate, wiper and engine meshes, replaces materials and textures, batches geometry by finish and fits the body and a shared wheel to the Montevideo Drive GT rig. No endorsement is implied.

To regenerate with Python and NumPy, download [CarConcept.glb](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb) and run `python tools/babylon/prepare_concept.py CarConcept.glb public/models/buceo/concept.glb.gz` from web. The script checks the source digest before interpreting node IDs.
