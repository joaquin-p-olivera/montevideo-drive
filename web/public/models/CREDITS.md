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

## Optional district study

- `buceo/district.glb.gz` combines a simplified derivative of Car Concept (credit above) and the body of [Cesium Milk Truck](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMilkTruck), © 2017 Cesium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Both are fitted to the existing vehicle rigs with replacement paint and lamp materials. The original Cesium logos and textures are excluded.
- `buceo/walk.bin.gz` samples the skinned motion of [Cesium Man](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan), © 2017 Cesium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The animation is retimed, scaled and shortened for walking. Outfit groups replace the logo texture. No endorsement is implied.

Download the two upstream glTF-Binary GLBs as `truck.glb` and `people.glb` into a scratch directory. From web, run `blender -b -t 1 --python-exit-code 1 -P tools/babylon/bake_district.py -- /path/to/scratch` with Blender 4.3.2. The baker verifies both inputs and uses the previously prepared Car Concept.

## Rivera study

[Street models and photogrammetric foliage sources and adaptations](buceo/RIVERA.md)

## CUTCSA 027

[Marcopolo Torino VW17-230 by FrankFkN, CC BY 4.0, adapted for Montevideo Drive](buceo/torino.md) · `buceo/torino.glb.gz`.
