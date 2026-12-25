# Two pedestrians on Rivera

After deployment [open Volume](https://joaquin-p-olivera.github.io/montevideo-drive/play.html?quality=ultra&rivera=volume&weather=clear&vehicle=gt&hour=16&fps=30). From the starting car press **F** and use **J** while the nearby pedestrian hint is visible. J cycles through a full-body view and a portrait of each available pedestrian, then returns to the usual camera. Movement keys leave inspection. Use **V** to toggle the HUD. To check the old models on this build, append `&civilian=0`.

Both slots now load complete Microsoft Rocketbox characters. The red jacket belongs to the comparison baseline. The new pedestrian has a charcoal blazer, open collar and jeans. The other wears a fitted coat and trousers. The two people are selected by the existing proximity pool. Their routes, traffic signals, ground heights and simulation identities are unchanged. A face can still change at the transition to a lower level of detail. Neither the playable character nor the rest of the crowd was converted.

## Review

[Interactive comparison](index.html) · [Animated preview](motion-preview.gif) · [Full MP4](motion.mp4)

The HTML viewer uses the files in this directory when served over HTTP. When opened as a downloaded HTML file, it loads the media from the pinned GitHub revision and requires an internet connection. The PR also displays the images and animation inline.

| WebGPU Ultra at 1920 × 1080 | Earlier Volume cast | New Volume cast |
| --- | --- | --- |
| Commuter | [Before](before/commuter.jpg) | [After](after/commuter.jpg) |
| Commuter, full body | [Before](before/street.jpg) | [After](after/street.jpg) |
| Commuter, three-quarter view | [Before](before/profile.jpg) | [After](after/profile.jpg) |
| Resident | [Before](../streetlife/after/resident.jpg) | [After](after/resident.jpg) |

[Both pedestrians on Rivera](after/pair.jpg) · [Watch the 720p studio comparison](motion.mp4)

The [camera and actor log](cameras.json) records both active rigs in each view. A dark diagonal strip on the pavement is also present in the previous street view and remains an environment issue.

The street images use the game camera at 16:00 in clear weather, with both pedestrians in range. The full-body and portrait views are composed relative to the simulated actor. The video compares the earlier commuter and his replacement in Babylon WebGL 2 with fixed lighting, an orthographic camera and simulated foot matrices at equal travel speed. The background is intentionally neutral. Its 288 frames at 24 fps are offline renders. Neither recording measures the Mac's frame rate.

## Integration

The commuter uses 7,588 triangles, the resident 9,032. Each has 80 joints and three materials. Each file embeds diffuse textures, tangent normals, roughness derived from the supplied specular textures, and masked hair. The eyes and lids use their own tracks. The neck, shoulders, collar and hands use the original character geometry. The distant characters retain the existing budget. The separate Volume entry keeps the glTF loader off the ordinary startup path. It requests the previous pedestrian mesh only if a replacement fails to load.

The stride length is taken from the exported root path. The pose advances with distance, independent of the frame rate. When a pedestrian waits, the walk blends into the native look-around. The body turns with the game's route. The pivot clips provide separate eye and blink tracks without rotating the person twice. The source does not identify how the motion was recorded.

## Reproduce from web

Use the Chromium and Playwright setup from the Volume workflow. The motion review also needs FFmpeg with libx264 and drawtext.

```sh
npm run build:babylon
node --test tools/babylon/civilian.test.mjs
python tools/babylon/volume_review.py /tmp/volume-before volume --civilian before
python tools/babylon/volume_review.py /tmp/volume-after volume --civilian after
python tools/babylon/civilian_review.py /tmp/volume-studio
```

[Character sources and conversion](../../../../web/public/models/buceo/PEOPLE.md) · [Microsoft MIT notice](../../../../web/public/models/buceo/rocketbox/LICENSE.md) · [District and earlier character credits](../streetlife/README.md)
