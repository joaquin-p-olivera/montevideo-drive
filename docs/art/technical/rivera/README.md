# Rivera · F0-50 · Shopfront study

[Source and models](../../../../art/technical/rivera/) · [Viewer counters](stats.json) · [Issue 360](https://github.com/joaquin-p-olivera/montevideo-drive/issues/360)

Two fictional tenants share a recessed entrance, a display case, painted metalwork, a worn stone base and a sign tray. La Orilla has three bays and a right entrance. El Ceibo has two bays, a left entrance and a deeper striped awning. The shop names, painted signs, procedural maps and meshes were created for this study under the [project MIT license](../../../../LICENSE). Lettering uses rasterized DejaVu Serif Bold and Sans Bold from [DejaVu Fonts](https://dejavu-fonts.github.io/License.html). No font files, photographs or third-party models are included.

## Camera review

| Range | La Orilla · front | La Orilla · 45° | El Ceibo · front | El Ceibo · 45° |
|---|---|---|---|---|
| 3 m | ![Books](books-0-0.jpg) | ![Right entry](books-0-45.jpg) | ![Coffee](coffee-0-0.jpg) | ![Left entry](coffee-0-45.jpg) |
| 15 m | ![Books](books-1-0.jpg) | ![Books oblique](books-1-45.jpg) | ![Coffee](coffee-1-0.jpg) | ![Coffee oblique](coffee-1-45.jpg) |
| 40 m | ![Books](books-2-0.jpg) | ![Books oblique](books-2-45.jpg) | ![Coffee](coffee-2-0.jpg) | ![Coffee oblique](coffee-2-45.jpg) |

Open individual frames at native resolution. The camera is horizontal at 1.65 m with a fixed 1.28 rad vertical field of view. Distance is measured horizontally to the target on the facade plane. All views target the middle except the 3 m obliques, which target each entrance from the display side (−45° books, +45° coffee). Those close views deliberately crop the outer bays.

- **3 m** — Inspect the darker jamb, worn tread, plinth joints and pull handle. The display sits behind a single tinted pane. Diagonal highlights are painted and remain fixed when moving. Occlusion uses vertex colours, without cast shadows or environment reflections.
- **15 m** — The door remains a separate recess. Individual spines and pottery become grouped shapes. The brass trim and blind slats disappear.
- **40 m** — The sign band and opening survive. Small lettering is unreliable. The striped canopy risks shimmer. Check motion and LOD transitions with PE before choosing switch distances.

## Fit and handoff

Provisional 5.40 m × 3.60 m per DA M-139/140. Await PE's frontage and DE's measured dimensions (M-135/137/138). The origin is the midpoint of the bottom edge at the building line. glTF is right-handed, +Y up, +X right as seen from the street, +Z toward the sidewalk. Keep the opening clear back to Z = −1 m. The display pane is at −0.175 m, the door pane at −0.53 m. The 1.24 m entrance bay includes two 80 mm returns and a 45 mm sill. Awning trim reaches +0.428 m or +0.868 m. Reserve clearance separately. The door is fixed and the display has a false back.

PE owns loading, placement and lighting. Keep both PNGs beside each GLB. Select one LOD per instance and share textures by URL. Test instancing opaque shells separately from sorted blended panes. The glass adds overdraw. No batching across storefronts, shadow passes, collision, map bindings or runtime LOD policy are included.

## Measured cost

Babylon.js 9.40.0, Chromium 156, WebGL 2 on Linux ANGLE SwiftShader, 1920 × 1080. Each row rendered alone at both angles. The viewer samples active indices and the engine draw counter after warm-up. Both angles returned **two materials and two draws** per model, one opaque and one blended. The captures pair distance and LOD, so they cannot isolate a switch artifact at a fixed distance.

| GLB | Distance | Triangles | Bytes excluding shared maps |
|---|---:|---:|---:|
| books-0 | 3 m | 2,096 | 199,144 |
| books-1 | 15 m | 814 | 78,628 |
| books-2 | 40 m | 354 | 35,380 |
| coffee-0 | 3 m | 3,450 | 326,424 |
| coffee-1 | 15 m | 850 | 82,012 |
| coffee-2 | 40 m | 438 | 43,280 |

Shared 1024² indexed PNGs total 951,231 bytes. UV0 uses a seven-pixel inset. Paint is sRGB (568,625 bytes), surface is linear with roughness in G and metallic in B (382,606 bytes). Budget about 10.67 MiB for two RGBA8 mip chains if uploaded once. This is an estimate. PNG compression only reduces transfer. Check atlas bleed and KTX2 quality before scaling up.

These isolated frames cannot establish visual correspondence with a real parcel or performance in the 300 m pilot. Once matched cameras and a frontage are available, compare privately against the reference and repeat in motion. The M2 WebGPU Ultra driving run remains outstanding.

## Reproduce

From the repository root on Linux with Node 24, Python 3.12, DejaVu fonts under /usr/share/fonts/truetype/dejavu and Chromium at /usr/bin/chromium, run in a Python virtual environment.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
cd art/technical/rivera
python generate.py --width 5.4
python capture.py
```

The generator overwrites the six GLBs and shared maps. Width accepts 4.2–6.4 m and leaves door size fixed. Check lettering proportions after changing width. The viewer bundles the repository dependencies in memory, intercepts browser requests locally and writes the twelve JPEGs and stats here. The published numbers use the default width.
