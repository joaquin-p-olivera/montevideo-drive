# Buceo daylight review

Open [the local slider](index.html) from a checkout. Select a location and drag across the frame or switch between full images with the two buttons. The original JPEG files are paired with the runtime state for each shot.

The baseline is 90436cd on PR #315, after the Pereyra junction work. The new captures use bbf1f39. Both runs used the playable client at 1920 × 1080, Ultra, WebGPU on Chromium with SwiftShader and a frozen clock. The last two views use the same wet intersection at noon and 19:15. The first five use clear skies at noon.

## Cost and scope

Differences below are after minus before. Resident bytes count streamed geometry buffers. The index counter also reflects the work of shadow passes. Neither counter measures GPU time or total video memory. The new window sheet is 128 × 128 RGBA, approximately 85 KiB with mipmaps. The single shadow map keeps its 2048 resolution, trading some texel density for wider coverage.

| View | Resident bytes | Meshes | Textures | Indices |
| --- | ---: | ---: | ---: | ---: |
| donizetti | -3,468 | +0 | +1 | +26,133 |
| roofs | -30,600 | +0 | +1 | +33,666 |
| batlle | +58,956 | +0 | +1 | +20,511 |
| split | -48,144 | +0 | +1 | +2,352 |
| approach | +6,528 | +0 | +1 | +5,610 |
| drive | -14,688 | +0 | +1 | +11,403 |
| sunset | -14,688 | +0 | +1 | +11,403 |

The comparison checks camera, dimensions, contrast, time, weather, backend, quality, population, parking, facade counts, reflection flags, sector residency and request results. These captures do not establish stable frame times on a Mac. Use a physical device for that assessment.

Survey footprints, mapped openings and pedestrian or traffic rules stay fixed in this comparison. Blinds, guard rails, distant window rhythm, weathering and moisture are visual estimates. The perimeter uses approximate dimensions averaged within each instance batch.

The lawn on the inland side of the Rambla also exposed two grey wedges. Scene picking in the first candidate identified distant terrain triangles 17867 and 18086 in front of the fine mesh. A grid clearance test now rasterizes the backdrop triangles over all 275,000 survey samples, including the recess below streets. The collision raster is unchanged. A narrow crease is still visible along the change of slope beside the curb.

## Reproduce

Run from web on both revisions with Node dependencies, Chromium, Playwright and Pillow installed. Choose a separate OUTPUT folder for each revision. Use the same view order, then audit the folders together.

```sh
npm run build:babylon
python tools/babylon/street_review.py OUTPUT --backend webgpu --view donizetti --view roofs --view batlle --view split --view approach --view drive --view sunset
python tools/babylon/street_review.py after --compare before --backend webgpu --view donizetti --view roofs --view batlle --view split --view approach --view drive --view sunset
```

Data © Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. See the [viewer](index.html) for imagery credits.
