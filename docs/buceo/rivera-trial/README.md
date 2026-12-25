# Rivera and Solano López visual trial

See the [combined block trial](block/) for the latest chase-camera shots, videos and measured rendering cost.

The playable Babylon client has an opt-in variant for a single street comparison. The standard entry keeps the production car, sky, vegetation, material settings and effects. The study changes shared materials and prototypes for the whole session. It leaves street geometry, the physics envelope and streaming rules intact. It does not add a second renderer.

## Run on a desktop

From `web`, run `npm ci`, `npm run build:babylon` and `python -m http.server 8000 --directory public`. Open the links on localhost in a WebGPU-capable browser.

- [Play the trial](http://localhost:8000/play.html?rivera=studio&quality=ultra&vehicle=gt&weather=wet&hour=12&fps=30). The variant replaces the GT only. A saved game can start elsewhere.
- [Compare the route](http://localhost:8000/play.html?test=1&route=rivera&pair=1&quality=ultra&vehicle=gt&weather=wet&hour=12&fps=30). Select **Comparar las dos versiones** once. Keep the tab visible and its size fixed across one automatic reload. The second run starts automatically. Download one JSON. Repeating starts with the opposite build to help spot warm-up bias.

Both runs execute 520 simulation ticks using the same steering sequence. A one-use session storage entry holds the first report across navigation. The export checks the actual raster dimensions, backend, population and effects. Test mode skips the saved game and preferences. A smaller viewport can produce smaller frames. Confirm 1920 × 1080 and WebGPU in the report before making a hardware claim.

The proposed target is 30 FPS at 1080p. For a first pass check at least 29.5 delivered FPS, a 95th percentile frame interval at most 34.4 ms, and at most 5% of intervals over the 33.33 ms budget plus 1 ms tolerance. Review p99 and the worst hitch as well. GPU timer samples can be absent. Software rasterization only validates rendering. A short pass cannot rule out stalls on longer drives or thermal throttling.

## Assets and limits

- [Car Concept credits and rebuild](../../../web/public/models/CREDITS.md). The concept body, wheel and cabin are a material and shape study. The rear lamp strip and local plates are adaptations. A shorter body retains the sedan collision footprint. The model is unsuitable as a direct replacement for everyday traffic.
- [Mapillary and HDR credits](../../../web/public/textures/rivera/CREDITS.md). The middle grocery display is a local survey. The adjoining crops are illustrative. Only cloud coverage and shading come from the HDR. The simulation controls sun direction and atmospheric light.
- The canopy, glazing and shop trim use the existing measured corner. Near foliage adds folded clusters to the current instanced trees with wind and scanned bark. No new scanned tree model or building photogrammetry is included.
- Wet roads and storefronts use the existing planar passes. They approximate one local road plane and one dominant glazing plane. Steep slopes and non-coplanar glass can diverge. The study keeps SSR disabled for the comparison. The color and occlusion adjustments use the current light model, without solving global illumination.

## Evidence

Open [the slider](index.html) in a local checkout or use the original JPEG pairs and adjacent metadata. The same game cameras run at simulation clock zero, with the HUD hidden. The first six baseline views come from `f1fd6c2`. The additional low camera uses a fresh session on both sides to avoid differences in cached tiles and traffic detail. Studio uses the rendering changes through `e449dd3`. The later route UI is inactive during still captures.

To regenerate both sides on the current branch, run these commands in Bash from `web` with Pillow, Playwright and Chromium installed. Set `CHROMIUM` to the executable if needed.

```bash
views=(--view drive --view grido --view shops --view more --view avenue --view sunset)
python tools/babylon/street_review.py /tmp/rivera-before "${views[@]}"
python tools/babylon/street_review.py /tmp/rivera-after --rivera-trial "${views[@]}"
python tools/babylon/street_review.py /tmp/rivera-before --view quarter
python tools/babylon/street_review.py /tmp/rivera-after --rivera-trial --view quarter
python tools/babylon/street_review.py /tmp/rivera-after --rivera-trial --compare /tmp/rivera-before "${views[@]}" --view quarter
```

## What the comparison shows

The low three-quarter view gives the clearest improvement. The tire outlines, lamp bar and store sign are visible in separate wet patches with aggregate between them. In the dry storefront view, the stock is less repetitive and the metal canopy has a deeper shadow line. The dry Farmashop view changes much less. The blue ground-floor panes across Rivera still lack interior depth, and roof silhouettes, background walls and pedestrians remain visibly simplified.

The study increases the player vehicle from 75,648 to 188,907 triangles including wheel instances. The noon driving frame submits 1,226,706 additional indices across passes. The resident sector counter rises by only 51,408 bytes because it excludes the vehicle, HDR source and render targets. The stored concept model is 2,043,932 bytes compressed and replaces a 1,693,228-byte sedan. The HDR adds 1,539,084 bytes. These file sizes exclude HTTP compression and caches.

This trial supports further work on asset quality and selective reflections. It does not establish visual parity across the district or justify using the player car's triangle budget for the fleet. A separate dry street study should prioritize interior depth, curb transitions and material variation before increasing postprocessing cost.
