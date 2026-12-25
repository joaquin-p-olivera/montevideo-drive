# Buceo geometry review

Compare [Film](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?quality=ultra&vehicle=gt&hour=16&weather=clear&fps=30&rivera=film) and [Volume](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?quality=ultra&vehicle=gt&hour=16&weather=clear&fps=30&rivera=volume) after deployment. Start the game and press **F** to walk or **C** to fly. Both clients use the Film lighting groups. Volume is opt-in and leaves the regular game, recorded routes, collision geometry and city data unchanged.

Open [index.html](index.html) locally with its media folders. Drag the divider or press **Ampliar detalle** to inspect a feature at the same scale on both sides. The manual workflow also provides a single standalone HTML file. Its studio clip uses neutral lighting, the live GE skeleton and a single pose for both meshes. The game footage shows how much of that difference survives the third-person camera at normal play distance.

## What the frames test

| Pair | What to inspect | Film | Volume |
| --- | --- | --- | --- |
| Character | Backlit cheeks, hands and the shoulder seam | [Before](before/portrait.jpg) | [After](after/portrait.jpg) |
| Third person | Backpack, hips, legs and shoe contact | [Before](before/walk.jpg) | [After](after/walk.jpg) |
| Rivera | Moving pedestrian at Ta-Ta and storefront returns | [Before](before/intersection.jpg) | [After](after/intersection.jpg) |
| Shop | Display frames, cooler uprights and interior depth | [Before](before/shop.jpg) | [After](after/shop.jpg) |
| Verdi | Sliding tracks, rail thickness and sloped shutter blades | [Before](before/verdi.jpg) | [After](after/verdi.jpg) |
| Pereyra | Gallery rails and slab returns viewed from the side | [Before](before/gallery.jpg) | [After](after/gallery.jpg) |
| Roof | Two stepped upper walls and coping alignment | [Before](before/roof.jpg) | [After](after/roof.jpg) |

[Studio](pose.mp4) contains 144 frames at 24 Hz. The [split](split.mp4), [Film](before.mp4) and [Volume](after.mp4) game clips replay 18 steps of 90 ms at 11 frames per second. Each is a short cycle from walking to running at 1280 × 720. The paired clip uses the same central 640 × 720 crop on each side to keep both silhouettes visible without rescaling. The individual clips preserve the original field of view.

## Coverage and limits

- The fitted facades have 64 openings and eight galleries. The two upper setbacks use actual 3D edge anchors from building 1339. A changed survey or a replacement panel disables the fit. Existing access masks still protect entrances.
- A second pass fits sash geometry and coping to eligible wall strips within 180 m of the Rivera reference or 92 m of the coastal reference. Construction details, shop fixtures and masonry finishes are estimates. No additional floor or doorway is inferred.
- Three [dressed glTF skins](../../../../web/public/models/buceo/PEOPLE.md) use two bone influences per vertex. The runner uses the existing on-foot solver. Up to two close walkers follow the foot matrices supplied by the simulation. They keep their outfit through packed-order changes while selected. The near radius is 12 m in Ultra and 8 m in High with 2 m of exit hysteresis. Lower detail retains the existing crowd. Transitions between rigs can still change clothing, particularly in dense groups.
- Facial expression, eyes and fingers are static. Uniform cloth response and visibly simplified hair still limit close-ups. Arm and leg motion comes from the existing simulation. The sole regression test samples flat ground and does not establish exact boot contact on stairs or broken pavement.
- The same Babylon frame inputs run in Chromium WebGPU with SwiftShader at 16:00 under clear skies, 100 cars and 200 pedestrians. The stills are 1920 × 1080. The [audit](audit.json) checks the observer pose, clock, dimensions, population, Film settings, city readiness and a nonblank image. Submitted indices count rendering work across passes. Resident tile bytes exclude actor buffers and textures. Neither metric predicts hardware frame time.

| Submitted indices | Minimum change | Median change | Maximum change |
| --- | --- | --- | --- |
| 7 stills | +5.75% | +7.86% | +10.75% |
| 18 motion samples | +7.12% | +8.96% | +9.64% |

The new character assets total 1,167,258 compressed bytes. The runner uses 35,748 triangles. A close pedestrian uses 25,280 or 26,660. The crossing shot contains two active skinned pedestrians. The extra work is most relevant at street level. Check the 33.3 ms frame budget on the target Mac before making this profile the default.

## Next checks, in order

1. Track a single walker from 6 m past the two detail thresholds and back. Carry one garment, skin and hair palette through all tiers. Repeat with two walkers exchanging distance order. A detail change must preserve the pedestrian's identity.
2. Use the portrait and side view to inspect the eyes, relaxed hand posture and shoulder attachments before introducing new outfits. Compare the same head at normal walking distance to decide which detail merits the additional geometry.
3. Revisit upper floors along Pereyra against licensed street imagery. Keep party walls closed until an opening is supported. Compare a camera parallel to the street and one looking down onto the roof transitions.
4. On the target Mac, warm each client with one pass and repeat the same route three times at 1920 × 1080. Compare frame-time percentiles, missed 30 Hz frames and memory after leaving and returning. Track actors and facade geometry separately before increasing the near radius.

## Reproduce

Use **Actions → Buceo · Film and Volume geometry review → Run workflow** once the workflow is on the default branch. It only reads the repository and uploads a review artifact. The equivalent local steps from `web` require the Node dependencies, Playwright, Pillow, Chromium with H.264 playback, ffmpeg and ffprobe. Set `CHROMIUM` to the browser executable. Use a fresh output directory.

```sh
npm run build:babylon
node tools/babylon/verify-sectors.mjs
node --test tools/babylon/volume.test.mjs tools/babylon/street-elevations.test.mjs
python tools/babylon/volume_review.py /tmp/geometry/before film
python tools/babylon/volume_review.py /tmp/geometry/after volume
python tools/babylon/volume_review.py /tmp/geometry/moveA film --motion
python tools/babylon/volume_review.py /tmp/geometry/moveB volume --motion
python tools/babylon/pose_review.py /tmp/geometry/review
python tools/babylon/volume_compare.py /tmp/geometry
python tools/babylon/volume_pack.py /tmp/geometry/review
```

The checked-in reference uses Film at `e2d588c` and Volume at `b322c2a`. The workflow exercises both profiles on the selected revision.

## Attribution

Geography © Intendencia de Montevideo and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. [Scene and image attribution](../daylight/README.md#attribution) covers the shop imagery and CarConcept adaptation. The [Film review](../film/README.md) identifies the Poly Haven materials and sky. The existing medium-distance figures and vans use Cesium Man and Cesium Milk Truck by Cesium (2017, CC BY 4.0). The [character source notes](../../../../web/public/models/buceo/PEOPLE.md) cover the adapted MakeHuman geometry. The interactive gallery includes the source and license links.
