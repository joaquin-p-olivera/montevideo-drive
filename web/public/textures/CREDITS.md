# Texture credits

The photographic textures below are CC0 (public domain) from [Poly Haven](https://polyhaven.com), downloaded at 1k and re-encoded as JPEG.

| Files | Asset | Author | Real-world size |
|---|---|---|---|
| `asphalt_02_*` | [Asphalt 02](https://polyhaven.com/a/asphalt_02) | Rob Tuytel | 3.0 m |
| `concrete_tiles_*` | [Concrete Tiles](https://polyhaven.com/a/concrete_tiles) | Dimitrios Savva | 1.85 m |
| `concrete_pavement_*` | [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) | Charlotte Baglioni | 1.8 m |
| `clay_plaster_*` | [Clay Plaster](https://polyhaven.com/a/clay_plaster) | Amal Kumar | 2.0 m |
| `brick_wall_02_*` | [Brick Wall 02](https://polyhaven.com/a/brick_wall_02) | Dimitrios Savva | 2.0 m |
| `gravel_concrete_*` | [Gravel Concrete](https://polyhaven.com/a/gravel_concrete) | Dario Barresi, Charlotte Baglioni | 2.1 m |
| `leafy_grass_*` | [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni | 2.0 m |
| `coast_sand_01_*` | [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) | Rob Tuytel | 15 m |

`waternormals.jpg` comes from the [three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples/textures) (MIT license).

`fractures.png` is a procedural, single-channel wear mask created by `pipeline/pavement_wear.py`. It represents illustrative wear, not surveyed road defects.

`aggregate.ktx2` (4096², stone height) and `drainage.ktx2` (2048², water retention) are original synthetic linear masks. Regenerate with `python pipeline/surface_detail.py` and Basis Universal 1.15 on PATH. They supplement the 1K scans. The build copies the [Basis Universal transcoder](https://github.com/BinomialLLC/basis_universal) from Three.js under [Apache 2.0](../basis/LICENSE).

## Street trees

The files in `trees/` are unmodified from [@dgreenheck/ez-tree 1.1.0](https://www.npmjs.com/package/@dgreenheck/ez-tree/v/1.1.0) under `src/lib/assets`.

- `ash_color.png`, `oak_color.png`, `pine_color.png` by Daniel Greenheck, [MIT license](trees/LICENSE). See [texture attribution](https://github.com/dgreenheck/ez-tree/blob/dcf309bd86bd521083d9c70f01f2de45fdc7c457/src/app/public/textures/LICENSE.md).
- `willow_*_1k.jpg` from [Poly Haven, Bark Willow 02](https://polyhaven.com/a/bark_willow_02), CC0. The scan is used as a bark material. The texture choices are visual approximations and do not change the municipal species inventory.

## Rivera lighting trial

`quarry_01_1k.hdr` · [Quarry 01](https://polyhaven.com/a/quarry_01), Poly Haven, CC0. [Original file mirrored in the Three.js examples](https://github.com/mrdoob/three.js/blob/dev/examples/textures/equirectangular/quarry_01_1k.hdr). Used as a light probe.
