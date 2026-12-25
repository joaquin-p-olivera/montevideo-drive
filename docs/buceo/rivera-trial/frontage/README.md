# Dry storefront comparison

Open [the slider](index.html) locally. Use the first and third views to inspect the jambs, canopy and counters. The second and fourth views show how much remains visible from farther away. These are fixed sightlines, including a view from the roadway beside the car.

The baseline is the normal client at 6100173. Only the candidate enables `frontage=1`. Both use clear weather at 16:00, the original car, the regular sky and the same frozen simulation. The separate `rivera=studio` experiment is off in both. To inspect the geometry in motion, open [the playable client](http://localhost:8000/play.html?quality=ultra&frontage=1&weather=clear&hour=16&fps=30) after building and serving `web/public`. Approach Ta-Ta from Rivera and walk toward the corner.

## Reproduce

Run the first capture on the baseline client using the updated review script, then rebuild the candidate and run the other two commands. Each JPEG has a JSON sidecar with the pose and scene counters. SwiftShader captures check visual output only.

```sh
cd web
views="--view counter --view passing --view entrance --view solanoSide"
python tools/babylon/street_review.py /tmp/before --backend webgpu $views
python tools/babylon/street_review.py /tmp/after --backend webgpu --frontage $views
python tools/babylon/street_review.py /tmp/after --compare /tmp/before --backend webgpu --frontage $views
```

## Interpretation

- Eight openings follow the existing Solano and Rivera elevations. The two entry displays are representations seen through glass. Recess depths, fixtures, merchandise and the concrete finish are inferred from street views. There are no playable interiors or new collision surfaces.
- The middle grocery bay keeps the original rectified image at the back. See [image credits](../../../../web/public/textures/rivera/CREDITS.md). Other rear displays are illustrative. No Google imagery is distributed.
- The paving reuses the existing sidewalk triangles with aligned texture coordinates. The regular game and other shop fronts retain their existing materials.

## Results

The candidate at 396419c adds 8,412 resident triangles, 898,920 resident geometry bytes and two meshes across all four views. The texture count stays unchanged. Each pair has 23 loaded sectors and no pending or failed loads. These are geometry counters, not total VRAM or frame times.

The main difference is the view along the windows and through the doors. The effect is subtler from the road. The outer walk still uses the district tile material. The entrance band ends before the irregular overlap with the municipal sidewalk. The terrain under the slab was adjusted on the render grid only, by at most 7.72 cm in this dataset.
