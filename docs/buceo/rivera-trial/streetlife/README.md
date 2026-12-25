# Buceo at walking distance

[Compare nine views](index.html) or open the [front](front.jpg) and [rear](back.jpg) studio turnarounds. The stills are 1920 × 1080. The studio uses the exported Babylon meshes with their authored colours. In the game, the simulation assigns colours to the pedestrians. The three figures are fictional adults. No concept art substitutes for a render here.

After deployment, [start Volume](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?quality=ultra&rivera=volume&weather=clear&vehicle=gt&hour=16&fps=30) and press **F** to walk. The study remains opt-in. Look at the coat hem and the neck while turning, then back away and check the outfit at the transition to a cheaper pedestrian. Two nearby pedestrians can use the fitted meshes at once. A third nearby walker can still use the simpler representation.

## Review material

| View | Previous | Revised |
| --- | --- | --- |
| Player at the crossing | [Volume](before/portrait.jpg) | [Street Life](after/portrait.jpg) |
| On foot | [Volume](before/walk.jpg) | [Street Life](after/walk.jpg) |
| Rivera and Solano López | [Volume](before/intersection.jpg) | [Street Life](after/intersection.jpg) |
| Corner display and stock | [Volume](before/shop.jpg) | [Street Life](after/shop.jpg) |
| Shutters on Verdi | [Volume](before/verdi.jpg) | [Street Life](after/verdi.jpg) |
| Juana Pereyra gallery | [Volume](before/gallery.jpg) | [Street Life](after/gallery.jpg) |
| Roof junctions | [Volume](before/roof.jpg) | [Street Life](after/roof.jpg) |
| Commuter at the same point in the stride | [Previous skin](before/commuter.jpg) | [Revised skin](after/commuter.jpg) |
| Resident at the same point in the stride | [Previous skin](before/resident.jpg) | [Revised skin](after/resident.jpg) |

The first seven pairs and the street video compare the [Volume baseline](../volume/README.md) with the changes on this branch. They precede the independent Pereyra integration from #315. The last two pairs isolate the old and new pedestrian meshes in the same revised district. Their cameras follow the same simulation instances. All game captures use Chromium WebGPU on SwiftShader at 16:00 with clear weather, Ultra, 100 cars and 200 pedestrians.

- The [studio comparison](pose.mp4) shows both player skins driven by a single avatar over 144 frames at 24 Hz. This isolated WebGL rig check shows the front, side and pack in motion.
- The [street comparison](split.mp4) pairs two unscaled central crops. [Previous](before.mp4) and [revised](after.mp4) preserve the full 1280 × 720 view. All three replay 18 steps of 90 ms at 11 fps. They are short motion samples, not real-time benchmarks.

## Scope and costs

A shared atlas fits each coat, sleeve and trouser leg to separate front and rear charts. All rigs use 14 joints with up to two influences per vertex. The added blink belongs to the player. Faces still have limited expression. Hair is opaque geometry, the pack is part of the jacket and the cloth follows the skeleton without a cloth solver. The figures retain a more rigid silhouette than the concept studies.

The runner has 26,501 triangles, the commuter 21,517 and the resident 23,029. The three compressed skins plus the new colour atlas total 2,064,330 bytes. The 2048-square atlas uses about 21.3 MiB including mipmaps at RGBA8. The game loads it once for the three rigs. The assembly keeps one primitive per body.

The [audit](audit.json) records submitted indices, mesh and tile counts, texture counts and streamed geometry bytes. The comparator checks camera, clock, actor density, player state, loaded assets, and output dimensions. Each resident streaming tile has one mesh. Some views exceed the initial two-extra-mesh target. The audit flags those views and reports the non-tile delta separately. The checks allow two extra non-tile meshes, 1% total mesh growth, 2% additional streamed geometry memory and 4% additional submitted indices. The memory counter excludes textures. None of these measures certify 30 fps on a Mac. For the hardware check use the same route twice, including slot changes and a turn toward the storefront, and inspect frame times against 33.3 ms.

## Character review remains open

The reviewer rejected this style as too toy-like. Keep the current figures as comparison material. The height, arm placement and shape of the shoulders are still too similar between outfits. The opaque hair silhouette, stiff cuffs and common walk stand out alongside the photographed shop displays. An improvement over the previous models does not establish parity with the requested reference.

The asset review found a CC0 anatomical base and a sampled Cesium Man walk. Neither includes a dressed civilian with a full set of author-created materials and movements. The current exporter builds the outfit from cross sections. The runtime expects named translation-only joints and a single primitive with two bone influences. These restrictions belong to the Buceo importer, not Babylon itself.

For the next visual decision, evaluate **one** original or redistribution-cleared civilian with a continuous shoulder and hip topology, a shaped hairline, a fully fitted garment, a textured pair of shoes, and recorded or authored idle, walk and turn clips. Preserve the source skeleton, weights and material channels in a standard glTF loader for this trial. Passing it through the current tailoring pipeline would discard much of what the trial needs to measure.

Use the resident and crossing cameras above plus side and rear views on the same route. Compare the silhouette, relaxed pose, elbow and knee bends, planted feet, hairline and profile in motion. Check clothing intersections through the full stride. Measure the incremental cost of one actor before expanding the pool. Get visual approval on the in-game result before producing more variants.

## Reproduce

Use a Volume baseline checkout at 69971d9 and a second checkout of this branch, with dependencies installed in each. Set the same absolute OUT directory in both shells. Run from web with Playwright, Chromium, Pillow and FFmpeg available. Set CHROMIUM to the browser executable if needed.

```sh
# Baseline checkout
export OUT=/tmp/buceo-streetlife
npm run build:babylon
python tools/babylon/volume_review.py "$OUT/before" volume
python tools/babylon/volume_review.py "$OUT/moveA" volume --motion
mkdir -p "$OUT/oldSkins"
cp public/models/buceo/*.glb.gz "$OUT/oldSkins/"

# Revised checkout
export OUT=/tmp/buceo-streetlife
npm run build:babylon
python tools/babylon/volume_review.py "$OUT/prior" volume --skins "$OUT/oldSkins"
python tools/babylon/volume_review.py "$OUT/after" volume --portraits
python tools/babylon/volume_review.py "$OUT/moveB" volume --motion
python tools/babylon/pose_review.py "$OUT/review" "$OUT/oldSkins/runner.glb.gz"
python tools/babylon/volume_compare.py "$OUT" --street
python tools/babylon/volume_pack.py "$OUT/review" --street
```

## Attribution

Geography © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. The projected Rivera corner display adapts [sirgabouy, Mapillary 1632134304603562](https://www.mapillary.com/app/?pKey=1632134304603562) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [crop and source notes](../../../../web/public/textures/rivera/CREDITS.md) and [character geometry and atlas](../../../../web/public/models/buceo/PEOPLE.md). The medium-distance figures and vans use Cesium Man and Cesium Milk Truck by Cesium (2017, CC BY 4.0). The [Volume credits](../volume/README.md#attribution) link the remaining adaptations and materials.
