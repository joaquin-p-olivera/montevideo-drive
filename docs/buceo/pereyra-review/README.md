# Pereyra roundabout

Buceo at noon, clear weather, Ultra, 1920 × 1080. The before frames use the game from `e6f6193` and the after frames use the visual changes through `039f1d4`. The subsequent taxi stop check does not change the camera scene. Chromium used software WebGPU. These frames show geometry and material changes only. They cannot predict hardware frame time.

| Camera | Before | After |
| --- | --- | --- |
| From the Rambla | [Approach](before/approach.jpg) | [Approach](after/approach.jpg) |
| Across the island | [Side](before/pereyra.jpg) | [Side](after/pereyra.jpg) |
| Above the junction | [Overhead](before/splitter.jpg) | [Overhead](after/splitter.jpg) |

## Evidence and limits

- The municipal export provides road heights and surveyed centerlines. The footprint uses the same Intendencia de Montevideo orthophoto tracing as #305.
- The existing OSM extract identifies way 78100008 from the Rambla to the south entrance, 181124171 downhill, 78106278 around the ring, 78117706 from the east, and 179394850 and 78119148 on Batlle. See also the competing nearest-way matches for segment 5 in `pipeline/reference/buceo_directions.json`. The game applies a local review without rewriting that inventory.
- At the western junction the municipal endpoints differ by 2.13 m, just beyond the 2.1 m GPS join limit. The downhill line eases away from the curb by up to 1.55 m. Road height samples and the pedestrian graph remain unchanged.
- The ribbed stone strip and four concrete posts are estimates from the supplied March 2025 street reference. A vehicle can cross the low ribs. The island and posts block vehicle movement. No source photos are embedded.
- The traffic controller still prunes dead ends. Drivers and GPS can use the downhill exit, but ambient NPCs cannot follow it past the current map boundary. No artificial return lane was added.

## Reproduction

Build with `npm ci && npm run build:babylon` in `web` on each revision. Use the updated camera script against each build, including the baseline, with Chromium, Playwright and Pillow installed. Keep the same view order in both runs. Replace OUTPUT with the chosen directory.

```sh
python tools/babylon/street_review.py OUTPUT --backend webgpu --view approach --view pereyra --view splitter
python tools/babylon/street_review.py after --compare before --backend webgpu --view approach --view pereyra --view splitter
node tools/babylon/pereyra.test.mjs
node tools/babylon/verify-sectors.mjs
```

Data © Intendencia de Montevideo and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
