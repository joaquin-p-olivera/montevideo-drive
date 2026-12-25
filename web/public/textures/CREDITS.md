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

## Film profile

The five optional 2048 × 2048 maps in `film/` are higher-resolution editions of the same CC0 Poly Haven scans and authors listed above. The links below identify the exact source JPEGs in public mirrors. Only the scans are used. The game package re-encodes diffuse maps at JPEG quality 90 and the OpenGL normal at 94 with 4:4:4 sampling. Matching was checked against the existing 1024² maps. The pavement scan supplies the aggregate in the sidewalk composite. Its tile pattern and the roughness maps retain their original sources.

- [asphalt_02_diff_2k.jpg](https://github.com/charlie-oshea/VFX-Sketchbook-Godot/blob/07903b2500cc668220afc72f303c8f1a9ea70123/assets/textures/rain/asphalt_02_diff_2k.jpg) · source blob `1c999e8944617c8b197afa920202cd29eaa590d7`
- [asphalt_02_nor_gl_2k.jpg](https://github.com/nuclear718/OpenPolis/blob/c07870b60191a1128e3d4ac6a3528b37a9cdb6b2/assets/surfaces/asphalt_02_nor_gl_2k.jpg) · source blob `054858f6cf83aa42e8ce7bf238dad9535a8fa22f`
- [brick_wall_02_diff_2k.jpg](https://github.com/washingtonquan13/combat_test/blob/363c5087a5ef56600255c74f3d0b68897ae740b5/assets/level/morrow/textures/brick_wall_02/brick_wall_02_diff_2k.jpg) · source blob `4024f86f790924dab897c71d062c5e86cf32519c`
- [clay_plaster_diff_2k.jpg](https://github.com/idoraz1/ValTrainer/blob/d7c83bf410ffb6a2adaf514910e5f30dbb615233/ValTrainerGodot/assets/textures/clay_plaster/clay_plaster_diff_2k.jpg) · source blob `7506fe6534df1f32fdcb3a6c70db925dbbe7a6a0`
- [concrete_pavement_diff_2k.jpg](https://github.com/washingtonquan13/combat_test/blob/363c5087a5ef56600255c74f3d0b68897ae740b5/assets/level/morrow/textures/concrete_pavement_diff_2k.jpg) · source blob `7deb695a2c3ec21ae03d7d8c5a35c22d69b701ba`

## Rivera Showcase

The optional 4096 × 4096 [Asphalt 02](https://polyhaven.com/a/asphalt_02)
maps in `peak/` are CC0 scans by Rob Tuytel. The
[mirror at a9d5ab0](https://github.com/Wlczak/Futuristic-city/tree/a9d5ab0fff0fadeaa0bfe3e5df6a6e7bd11540e3/Assets/Textures/ASPHALT)
supplied the diffuse and OpenGL normal JPEGs. Only these two maps are used.
They were re-encoded at quality 83 and 89 respectively with 4:4:4 sampling.
The district wear and pooling masks retain their existing resolution.
Use `scans=2k` for the lower memory option.
