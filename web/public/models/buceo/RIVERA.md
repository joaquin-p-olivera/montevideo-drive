# Rivera street study

`rivera.glb` is a static, locally served derivative of three [Poly Haven CC0](https://polyhaven.com/license) assets. It contains no scene lighting, cameras, remote buffers or external textures.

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
