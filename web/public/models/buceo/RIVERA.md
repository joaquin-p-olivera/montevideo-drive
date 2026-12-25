# Rivera street study

`rivera/street.glb` is a static, locally served pack combining a CC BY 4.0 foliage adaptation (see below) and three [Poly Haven CC0](https://polyhaven.com/license) assets. It contains no scene lighting, cameras, remote buffers or external textures.

| Source | Conversion from the 1K glTF distribution | Triangles per copy |
| --- | --- | ---: |
| [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) | Simplified trunk and branches, 6,400 folded sprays sampled from the source canopy | 52,045 |
| [Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01) | Baked chair rotations, grouped both chairs by material, retained the slats and folding frames | 9,828 |
| [Potted Plant 02](https://polyhaven.com/a/potted_plant_02) | Retained the pot and individual leaves, replaced the dense soil mesh with a cap | 15,922 |

Source mirrors with upstream URLs and checksums
[tree](https://github.com/zuujis-cc0/polyhaven-models-nature-3/blob/main/MANIFEST.tsv),
[furniture](https://github.com/zuujis-cc0/polyhaven-models-furniture/blob/main/MANIFEST.tsv),
[plant](https://github.com/zuujis-cc0/polyhaven-models-nature-5/blob/main/MANIFEST.tsv).

The tree uses the unwrapped trunk surface, bark relief and leaf atlas from the original. Branches were reduced with meshoptimizer 0.25, the trunk with quadric edge collapse. The crown uses a seeded sample of the source leaf vertices (NumPy default_rng, seed 104), six vertices per spray and alpha testing reconstructed from the black background of the mirrored JPEG. The crown is a reconstruction, not a full canopy scan. Species and street furniture are art direction for the trial. Tree locations and dimensions come from the district survey.

## Photogrammetric foliage

Single Tree Photogrammetry Dataset — Matthew Guertin, 2020.
[Source and reconstruction](https://github.com/Matt1Up/tree-photogrammetry-dataset/tree/715b2b6e01d8943303190b3c2ef452f56745e99a) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The author reconstructed a deciduous tree in Minnetonka from a drone survey (807 of 812 photographs aligned). We use the three published views of that reconstruction, with lighting already present in the images. This is a hybrid asset. It does not include the 15 GB survey, the original dense mesh or a scan of a Montevideo tree.

The two whole-tree views supply approximate density masks, registered by eye around the stem. A seeded sample of 1,636 of the 6,400 branch sprays in the overlap receives extra spread and four new clusters extracted from the close view. These are cropped, masked, recolored and packed beside the jacaranda frond texture. The GLB contains the attribution. The branch skeleton and the spray anchors still come from the Poly Haven model.

To reproduce the foliage conversion from the web directory, check out the unmodified intermediate pack and download the three pinned preview files into a temporary folder. Python needs Pillow and NumPy.

```sh
mkdir -p /tmp/rivera
git show a2ee62d:web/public/models/buceo/rivera.glb > /tmp/rivera/rivera.glb
for i in 1 2 3; do
  curl -fsSL "https://raw.githubusercontent.com/Matt1Up/tree-photogrammetry-dataset/715b2b6e01d8943303190b3c2ef452f56745e99a/preview/render-$i.jpg" -o "/tmp/rivera/render-$i.jpg"
done
python tools/babylon/prepare_rivera.py /tmp/rivera /tmp/rivera/hybrid.glb
```
