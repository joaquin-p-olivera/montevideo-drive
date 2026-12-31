import { gpuTimer } from './gpu-timing-status.js';
import { instanceView, reflectionViews } from './instance-view.js';
import { createDisplay } from './presentation.js';
import { initialSectors } from './streaming.js';
import { carPanorama } from './car-panorama.js';
import { presentationFrame, presentationReady, verifiedFrame } from './frame-check.js';
import { WebGPUCacheRenderPipeline } from '@babylonjs/core/Engines/WebGPU/webgpuCacheRenderPipeline.js';
import {
  animatedUVs,
  surfaceSamples,
  prepareInstances,
  retainStudyEffects,
  studyBindings,
} from './solano-preparation.js';
import { solanoDay } from './solano-day.js';
import { prepareHidden, presentationPrime, playBindings, pipelineProbe } from './play-preparation.js';
import { applyEnamel } from './solano-skin.js';
import { TrimCoverage } from './trim-coverage.js';
import { historySample, resolveMotion, detailMotion, limitJitter } from './play-history.js';
import { PaintCoverage, preparePaint } from './paint-coverage.js';
import { WireCoverage } from './wire-coverage.js';
import { kitReport } from './kit-textures.js';
import { installBlock, preloadBlock } from './rivera-block.js';
import { installStore } from './solano-store.js';
import { installArchitecture } from './architecture.js';
import { installRivera } from './rivera-models.js';
import { fitCascades, skipEmptyPenumbra } from './cascade-budget.js';
import { residenceSheet } from './facade-atlas.js';
import { loadPeople } from './people.js';
import { backdrop } from './backdrop.js';
import { shopMirror } from './shop-mirror.js';
import { cornerFinish } from './corner-finish.js';
import { exposure } from './exposure.js';
import { streetLight } from './street-light.js';
import { LandCover } from './yards.js';
import { filmTexture } from './film.js';
import { SignBack } from './sign-back.js';
import { Dunes } from './dunes.js';
import { createExplore } from './explore.js';
import { finishFacade } from './facade-pbr.js';
import { finishGround, dampPaving, masonry, playScans } from './ground.js';
import { installHero } from './hero.js';
import { groundCoords } from './bounce.js';
import { atmosphere } from './skyline.js';
import { frontFinish } from './fronts.js';
import { carFinish } from './sedan.js';
import {
  PostProcess,
  SceneInstrumentation,
  TAARenderingPipeline,
  WebGPUEngine,
  Engine,
  Scene,
  Vector3,
  Color3,
  FreeCamera,
  Frustum,
  DirectionalLight,
  ShadowGenerator,
  CascadedShadowGenerator,
  Texture,
  RawTexture,
  DynamicTexture,
  Mesh,
  VertexData,
  PBRMaterial,
  FxaaPostProcess,
  HDRCubeTexture,
  SSRRenderingPipeline,
  Constants,
  ImageProcessingConfiguration,
} from '@babylonjs/core';
import { rainfall } from './rain.js';
import { daylight, grade } from './daylight.js';
import { probe, sun, surface, casts } from './look.js';

export async function prepareGPU(canvas, integral, webgl = false, opaque = false, directResolve = false) {
  if (webgl) {
    const engine = new Engine(canvas, true, { disableWebGL2Support: false }, false);
    if (engine.webGLVersion < 2) {
      engine.dispose();
      throw Error('Se requiere WebGL 2');
    }
    return engine;
  }

  if (!navigator.gpu)
    throw Error(
      'Este navegador no expone WebGPU. Usá un origen HTTPS o localhost y un navegador compatible.'
    );
  const engine = new WebGPUEngine(canvas, {
    // A full-screen triangle already covers each output pixel. Keep the
    // 4x sampling on the prepass geometry, avoid resolving it twice.
    antialias: !directResolve,
    adaptToDeviceRatio: false,
    // Play draws a full opaque world. Intermediate post-process alpha
    // must never expose the page background when the canvas is composed.
    premultipliedAlpha: !opaque,
    // Babylon filters requested features against the selected adapter.
    ...(integral ? { deviceDescriptor: { requiredFeatures: ['timestamp-query'] } } : {}),
  });
  await engine.initAsync();
  if (!engine.isWebGPU) throw Error('WebGPU no disponible');
  return engine;
}

export async function babylon(
  canvas,
  { groups, center, down, pilot },
  ssr,
  settings = {},
  prepared,
  timeline
) {
  let { enhanced, graded, planar, integral } = settings;
  if (pilot?.volume) pilot.singleBounce = settings.singleBounce;
  const engine = prepared ?? (await prepareGPU(canvas, integral, settings.webgl));
  const prepareGame = settings.preparePipelines && settings.solano === undefined && engine.isWebGPU;
  const bindings = prepareGame ? playBindings(engine) : settings.preparePipelines ? studyBindings() : null;
  if (bindings) retainStudyEffects(engine);
  const scene = new Scene(engine);
  const instrumentation = new SceneInstrumentation(scene);
  scene.useRightHandedSystem = true;
  // Play consumes DOM pointer deltas. Map destinations use map coordinates,
  // so dragging the camera never needs a ray query through the district.
  if (pilot?.stablePlay) {
    scene.skipPointerMovePicking = true;
    scene.skipPointerDownPicking = true;
    scene.skipPointerUpPicking = true;
  }
  const camera = new FreeCamera('eye', new Vector3(0, 2, 8), scene);
  camera.minZ = 0.14;
  camera.maxZ = integral ? 950 : 380;
  scene.activeCamera = camera;
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.004;
  scene.fogColor = new Color3(0.66, 0.78, 0.9);
  const pipeline = scene.imageProcessingConfiguration;
  pipeline.toneMappingEnabled = true;
  pipeline.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  pipeline.exposure = 1;
  const env = new HDRCubeTexture(probe, scene, 128, false, true, false, true);
  scene.environmentTexture = env;
  scene.environmentIntensity = 0.68;

  const light = new DirectionalLight('sun', Vector3.FromArray(sun).normalize().scale(-1), scene);
  light.position = light.direction.scale(-105);
  light.intensity = 3.6;
  light.diffuse = new Color3(1, 0.93, 0.83);
  light.shadowFrustumSize = 60;
  light.shadowMinZ = 1;
  light.shadowMaxZ = 210;
  // Snap sun movement to the actual depth-map texel grid in normal Play.
  if (pilot?.stablePlay) pilot.shadowResolution = 2048;
  if (pilot?.film?.shadows)
    pilot.shadowResolution = Math.min(2560, scene.getEngine().getCaps().maxTextureSize);
  const cascades =
    pilot?.volume &&
    pilot.film?.shadows &&
    !settings.singleShadow &&
    engine.isWebGPU &&
    CascadedShadowGenerator.IsSupported &&
    fitCascades();
  const softSun = cascades && pilot.riveraDetail && !settings.fixedPenumbra;
  if (cascades) pilot.shadowResolution = Math.min(softSun ? 2048 : 1536, pilot.shadowResolution);
  const shadow = cascades
    ? new CascadedShadowGenerator(pilot.shadowResolution, light, false, camera)
    : new ShadowGenerator(pilot?.shadowResolution ?? 2048, light);
  if (cascades) {
    shadow.numCascades = 2;
    shadow.lambda = 0.45;
    shadow.shadowMaxZ = 108;
    shadow.cascadeBlendPercentage = 0.14;
    shadow.stabilizeCascades = true;
  }
  if (softSun) {
    // CSM scales the light footprint for the second split. PCSS needs
    // unclamped blocker depth to estimate the receiver separation.
    if (settings.directResolve) skipEmptyPenumbra();
    shadow.depthClamp = false;
    shadow.useContactHardeningShadow = true;
    shadow.contactHardeningLightSizeUVRatio = 0.014;
    shadow.penumbraDarkness = 0.94;
  } else shadow.usePercentageCloserFiltering = true;
  shadow.bias = 0.00013;
  shadow.normalBias = 0.014;
  const cache = new Map();
  function texture(src) {
    if (!cache.has(src)) {
      let tex;
      if (typeof src === 'string') tex = new Texture(src, scene, false, true);
      else if (src.data instanceof Uint8Array) {
        // Preserve the exported RGBA bytes, orientation and tiled median UVs.
        tex = RawTexture.CreateRGBATexture(
          src.data,
          src.width,
          src.height,
          scene,
          true,
          false,
          Texture.TRILINEAR_SAMPLINGMODE
        );
        tex.gammaSpace = true;
        tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
      } else {
        tex = new DynamicTexture('atlas', { width: src.width, height: src.height }, scene, true);
        tex.getContext().drawImage(src, 0, 0);
        tex.update(true);
      }
      tex.anisotropicFilteringLevel = 8;
      cache.set(src, tex);
    }
    return cache.get(src);
  }
  // The initial drive pose is already available here. Fetch its sectors in
  // parallel with the vehicle and pedestrian assets. The normal selection
  // rechecks the pose before the first render, including a restored save.
  const earlySectors =
    pilot?.stablePlay && pilot.city.tiles && engine.isWebGPU
      ? initialSectors(pilot.city.tiles, pilot.drive.state(), pilot.session?.level ?? 1)
      : null;
  if (earlySectors) scene.onDisposeObservable.addOnce(earlySectors.close);
  const roads = [],
    tiles = [],
    materials = new Map();
  const peakScans = pilot?.riveraDetail && engine.getCaps().maxTextureSize >= 4096 && !settings.compactScans;
  const scans =
    prepareGame && integral
      ? playScans(groups, undefined, pilot.riveraBlock || pilot.solano, pilot.film?.materials, peakScans)
      : undefined;
  const times = pilot?.loadTimes;
  const actorsStart = times && performance.now();
  let earlyBlock;
  if (pilot) {
    pilot.trackStatic = !!(
      settings.temporal &&
      pilot.stablePlay &&
      engine.isWebGPU &&
      engine.getCaps().texelFetch
    );
    if (pilot.riveraDetail && (settings.loadCivilian || settings.urban)) {
      pilot.riveraModels = await installRivera(scene, pilot).catch((error) => {
        console.warn('Rivera models unavailable, keeping the district trees', error);
        if (pilot.blockSites) pilot.blockSites = pilot.blockSites.filter((site) => site.family !== 'trees');
        return null;
      });
    }
    if (prepareGame && pilot.blockSites?.length) {
      timeline?.mark('prefetchStart');
      earlyBlock = preloadBlock(pilot.blockSites);
    }
    pilot.rig = pilot.createRig(scene, pilot, texture);
    if (settings.volume)
      pilot.wardrobe = await loadPeople(scene, settings.loadCivilian).catch((error) => {
        console.warn('Buceo skins unavailable, retaining articulated actors', error);
        return null;
      });
    if (pilot.wardrobe?.commuter?.installStreet)
      pilot.wardrobe.street = pilot.wardrobe.commuter.installStreet(scene, pilot);
    if (pilot.wardrobe && pilot.showcase) pilot.wardrobe.showcase = true;
    if (settings.urban)
      pilot.urban = await settings.urban(scene, shadow).catch((error) => {
        console.warn('Urban cast unavailable, retaining articulated actors', error);
        return null;
      });
    pilot.actors = await pilot.createActors(
      scene,
      pilot.city,
      pilot.ground,
      pilot.props,
      pilot.signals,
      integral,
      pilot.start.shape,
      texture,
      pilot.detailBody,
      pilot.districtStudy,
      pilot.streetStudy,
      pilot.wardrobe,
      pilot.volume,
      pilot.urban,
      settings.spatial
    );
    pilot.drive.setVehicles(pilot.actors.vehicles);
    if (pilot.drive.car.impact) pilot.actors.traffic.player.controller = pilot.drive.car;
    for (const mesh of scene.meshes) {
      if (
        !['verge-grass', 'hedge-sprays', 'More Buceo panels', 'npc-contact', 'npc-lamp'].includes(mesh.name)
      )
        shadow.addShadowCaster(mesh);
    }
  }
  const materialsStart = times && performance.now();
  if (times) times.actorsMs = materialsStart - actorsStart;
  for (const g of groups) {
    const s = surface(g);
    if (pilot?.film?.materials) s.map = filmTexture(s.map);
    const streamed = integral && !g.player && g.kind !== 'sky';
    if (streamed) {
      if (!g.remoteOnly) {
        groundCoords(g, pilot.ground);
        tiles.push({ g, materials });
      }
      if (materials.has(g.kind)) continue;
    }
    const mesh = streamed ? null : new Mesh(g.kind, scene);
    if (mesh) {
      const data = new VertexData();
      data.positions = g.positions;
      data.indices = g.indices;
      data.normals = g.normals;
      data.uvs = g.uv;
      data.colors = g.colors;
      data.applyToMesh(mesh);
      if (pilot) {
        if (g.player) pilot.rig.parent(mesh);
        else if (g.kind !== 'sky') tiles.push(mesh);
        if (materials.has(g.kind)) {
          mesh.material = materials.get(g.kind);
          mesh.receiveShadows = true;
          if (casts(s) && g.kind !== 'shop-glass') shadow.addShadowCaster(mesh);
          continue;
        }
      }
    }
    const mat = new PBRMaterial(g.kind, scene);
    materials.set(g.kind, mat);
    if (mesh) mesh.material = mat;
    mat.albedoColor = Color3.FromArray(s.tint);
    mat.metallic = s.metallic;
    mat.roughness = s.roughness;
    mat.backFaceCulling = false;
    if (g.kind === 'distant-city') mat.zOffset = 5;
    // Baked street albedo replaces the source scans entirely.
    if (integral && pilot.riveraBlock && ['brick', 'plaster'].includes(g.kind) && typeof s.map === 'string')
      mat.albedoTexture = await masonry(texture, s.map, pilot.districtStudy);
    else if (s.map && !(integral && (s.street || g.kind === 'sidewalk'))) mat.albedoTexture = texture(s.map);
    // Elevation and frontage are measured in storeys and bays, beyond [0,1].
    if (s.kind === 'tower') mat.albedoTexture.wrapU = mat.albedoTexture.wrapV = Texture.WRAP_ADDRESSMODE;
    if (s.kind === 'contact') {
      mat.albedoTexture.hasAlpha = true;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.unlit = true;
      continue;
    }
    if (s.kind.startsWith('atlas')) mat.zOffset = -1;
    if (s.kind === 'sky') {
      // The wind advances longitude. A clamped texture stretches the
      // final texel into a visible vertical band as the clock advances.
      mat.albedoTexture.wrapU = Texture.WRAP_ADDRESSMODE;
      mat.albedoTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
      mesh.applyFog = false;
      mat.unlit = true;
      continue;
    }
    if (s.normal) {
      mat.bumpTexture = texture(s.normal);
      mat.bumpTexture.level = s.street ? 0.19 : 0.48;
    }
    if (s.coat) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.roughness = 0.1;
    }
    if (enhanced) {
      carFinish(mat, g.kind === 'hub' ? 'alloy' : g.kind);
      if (pilot && g.kind === 'window') {
        mat.roughness = 0.18;
        mat.metallic = 0.44;
      }
      frontFinish(mat, g.kind);
    }
    if (s.alpha) {
      mat.albedoTexture.hasAlpha = true;
      mat.transparencyMode = 1;
      mat.alphaCutOff = 0.36;
    }
    if (integral) {
      finishFacade(mat, g.kind, texture, g.map);
      if (pilot.stablePlay && g.kind === 'metal') new TrimCoverage(mat);
      if (pilot.stablePlay && g.kind === 'gate-bars') {
        // Keep fractional bar coverage in minified mip levels. A binary 50%
        // cutoff erased the bars entirely when the four-pixel stripes shrank.
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.useAlphaFromAlbedoTexture = true;
        mat.albedoTexture.anisotropicFilteringLevel = 1;
      }
      if (pilot.stablePlay && g.kind === 'roller') {
        // The repeating slats need isotropic mip selection when foreshortened.
        for (const map of [mat.albedoTexture, mat.bumpTexture, mat.metallicTexture])
          map.anisotropicFilteringLevel = 1;
        mat.bumpTexture.level = 0.42;
      }
      if (g.kind === 'solano-enamel') applyEnamel(mat, texture);
      if (pilot.solano) {
        // Brushed returns keep their silhouettes without sharp specular
        // peaks from the masonry normal field on narrow metal faces.
        if (['trim', 'flashing', 'metal'].includes(g.kind)) {
          mat.roughness = Math.max(mat.roughness, 0.61);
          mat.specularIntensity = 0.44;
        } else cornerFinish(mat, texture);
      } else if (pilot.riveraDetail && pilot.film?.materials) cornerFinish(mat, texture);
      if (pilot.volume && g.kind === 'residential-pane')
        mat.emissiveTexture = texture(residenceSheet(true, true));
      await finishGround(
        mat,
        g.kind,
        texture,
        pilot.riveraBlock || pilot.solano,
        pilot.districtStudy || pilot.solano,
        pilot.film?.materials,
        pilot.film?.glass,
        peakScans,
        scans
      );
      if (g.kind === 'road-signs' || g.kind === 'stop-plates') new SignBack(mat);
      if ((g.kind === 'ground' || g.kind === 'roof') && pilot.cover) {
        const field = texture(pilot.cover);
        field.gammaSpace = false;
        field.wrapU = field.wrapV = Texture.CLAMP_ADDRESSMODE;
        new LandCover(
          mat,
          field,
          g.kind === 'ground' ? texture('./textures/leafy_grass_diff_1k.jpg') : null,
          pilot.volume && pilot.film?.materials
        );
      }
      if (g.kind === 'sand') new Dunes(mat, texture);
      if (g.kind === 'sea') {
        mat.albedoColor.set(0.055, 0.156, 0.19);
        mat.bumpTexture = texture('./textures/waternormals.jpg');
        mat.bumpTexture.level = 0.24;
        mat.roughness = 0.21;
        mat.metallic = 0.32;
      }
    }
    if (pilot?.stablePlay && engine.isWebGPU && pilot.city.tiles && g.kind === 'mark') {
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      new PaintCoverage(mat, settings.detailedPlay);
    }
    if (pilot?.coveredWires && g.kind === 'wire') {
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      new WireCoverage(mat);
    }
    if (s.street) {
      if (pilot) mat.directIntensity = 0.69;
      roads.push({ mat, s });
    }
    if (streamed) continue;
    mesh.receiveShadows = true;
    if (casts(s) && g.kind !== 'shop-glass') shadow.addShadowCaster(mesh);
  }
  // The frontage GLB needs the district finishes but not the store or its
  // LOD kits. Overlap the independent imports; join before lighting and
  // the immutable snapshots of casters and reflection sources.
  let facades;
  if (pilot?.riveraDetail && pilot.deepFronts && (settings.loadCivilian || settings.urban)) {
    facades = installArchitecture(scene, shadow, materials, settings.detailedPlay).catch((error) => {
      console.warn('Keeping the original Rivera elevations', error);
      return null;
    });
  }
  const storeStart = times && performance.now();
  if (times) times.surfaceMs = storeStart - materialsStart;
  if (pilot?.storefront?.anchor) {
    timeline?.mark('storeStart');
    pilot.store = await installStore(scene, shadow, pilot, timeline);
    timeline?.mark('storeEnd');
  }
  const blockStart = times && performance.now();
  if (times) times.storeMs = blockStart - storeStart;
  if (pilot?.blockSites?.length) {
    timeline?.mark('blockStart');
    pilot.fitted = await installBlock(
      scene,
      shadow,
      pilot.blockSites,
      pilot.trackStatic,
      earlyBlock?.load,
      timeline
    );
    timeline?.mark('blockEnd');
  }
  const blockEnd = times && performance.now();
  if (facades) pilot.architecture = await facades;
  const heroStart = times && performance.now();
  if (times) {
    times.blockMs = blockEnd - blockStart;
    times.facadeWaitMs = heroStart - blockEnd;
    times.facadeMs = pilot.architecture?.stats().setupMs ?? 0;
  }
  if (integral) exposure(scene, materials, pilot);
  timeline?.mark('heroStart');
  if (integral) await installHero(scene, pilot, shadow);
  timeline?.mark('heroEnd');
  if (times) {
    times.kits = kitReport(scene);
    if (earlyBlock) times.prefetch = earlyBlock.report;
    times.heroMs = performance.now() - heroStart;
    times.materialsMs = performance.now() - materialsStart;
  }
  if (pilot?.film?.detail || pilot?.stablePlay) {
    // High frequency normal detail and polished trim alias before FXAA.
    // Limit specular variance on the affected PBR surfaces only.
    for (const material of scene.materials) {
      if (
        material instanceof PBRMaterial &&
        !material.unlit &&
        (material.bumpTexture || material.metallic > 0.2 || material.clearCoat.isEnabled)
      )
        material.enableSpecularAntiAliasing = true;
    }
    const cap = scene.getEngine().getCaps().maxAnisotropy;
    for (const { mat } of roads) {
      for (const map of [mat.albedoTexture, mat.bumpTexture])
        if (pilot.film?.detail && map && cap > 8) map.anisotropicFilteringLevel = Math.min(16, cap);
    }
  }
  const local = integral ? streetLight(scene, pilot) : null;
  const rain = enhanced ? rainfall(scene, roads, center, down, texture, pilot) : null;
  const paneStats = integral ? shopMirror(scene, pilot, materials.get('shop-glass'), () => planar) : null;
  // Babylon requires TAA to precede every other camera pass. Evaluate
  // this separately from the always-available spatial AA toggle. The
  // cascade budget leaves two slots for motion vectors in Play.
  if (pilot?.trackStatic) {
    PostProcess.RegisterShaderCodeProcessing('TAA', {
      processCodeAfterIncludes: settings.detailMotion
        ? (name, stage, code) => detailMotion(name, stage, code, settings.reconstruct)
        : resolveMotion,
    });
    scene.onDisposeObservable.addOnce(() => PostProcess.RegisterShaderCodeProcessing('TAA', null));
  }
  const temporal =
    settings.temporal &&
    (pilot?.film?.detail || pilot?.stablePlay) &&
    engine.isWebGPU &&
    engine.getCaps().texelFetch
      ? new TAARenderingPipeline('Rivera temporal', scene, [camera], Constants.TEXTURETYPE_HALF_FLOAT)
      : null;
  let pose, history;
  const motionAA = !!temporal && !!pilot?.stablePlay;
  if (temporal) {
    temporal.samples = 8;
    temporal.factor = 0.28;
    if (motionAA) {
      temporal.reprojectHistory = true;
      // MSAA already supplies subpixel coverage. Keep a small, fixed
      // temporal footprint so stopping does not widen it on parked objects.
      limitJitter(scene, camera, () =>
        settings.stableCoverage ? (settings.displayEdges ? 0.05 : 0.1) : history?.jitter
      );
    }
    temporal.disableOnCameraMove = !motionAA;
    temporal.clampHistory = true;
  }
  let wet = true,
    ao;
  const staticView = settings.spatial && pilot?.trackStatic && cascades ? instanceView() : null;
  if (staticView) pilot.deferStatic = true;
  if (settings.spatial && pilot?.actors) {
    const planes = Frustum.GetPlanes(camera.getTransformationMatrix());
    // Colour can see to the horizon. Only receivers in the last shadow split
    // can see a caster. Limit the receiver volume, never the caster distance.
    const far = planes[1].clone();
    const receivers = cascades ? planes.map((p, i) => (i === 1 ? far : p)) : undefined;
    // Registered after shopMirror selects the pane for this frame.
    const reflect = reflectionViews();
    scene.onBeforeRenderObservable.add(() => {
      const road = wet && planar;
      const shop = paneStats?.();
      if (
        warming ||
        ((road || shop) &&
          (!settings.directResolve ||
            !cascades ||
            (road && !pilot.mirror?.mirrorPlane) ||
            (shop && !paneStats.plane?.())))
      ) {
        pilot.view.receivers?.();
        if (staticView) {
          staticView.begin();
          pilot.rig.submitStatic();
        }
        pilot.actors.submit();
        return;
      }
      camera.getViewMatrix();
      camera.getProjectionMatrix();
      const projection = camera.getTransformationMatrix();
      Frustum.GetPlanesToRef(projection, planes);
      const mirrors =
        road || shop
          ? reflect(projection, road && pilot.mirror.mirrorPlane, shop && paneStats.plane())
          : undefined;
      if (receivers) {
        far.normal.copyFrom(planes[1].normal);
        far.d = shadow.shadowMaxZ + 12 - Vector3.Dot(far.normal, camera.position);
        pilot.view.receivers?.(receivers, mirrors);
      }
      if (staticView) {
        staticView.begin(planes, light, undefined, receivers, mirrors);
        pilot.rig.submitStatic(staticView);
      }
      const cones = pilot.view.blockers?.(camera.position, planes);
      pilot.actors.submit(
        planes,
        cascades ? light : shadow.getTransformMatrix()?.m,
        cones,
        receivers,
        mirrors
      );
    });
  }
  if (enhanced) {
    if (!pilot?.solano) ao = daylight(scene, camera, light, shadow, integral, pilot?.stablePlay);
    grade(pipeline, graded);
  }
  if (pilot) {
    scene.fogDensity = 0.0048;
    light.shadowFrustumSize = pilot.film?.shadows ? 88 : 63;
    if (pilot.film?.shadows) shadow.frustumEdgeFalloff = 0.12;
    light.intensity = 4.65;
    shadow.normalBias = 0.014;
    shadow.bias = 0.00011;
    shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    scene.environmentIntensity = 0.82;
    if (integral) {
      pilot.scene = scene;
      pilot.explore = createExplore({
        hero: pilot.hero,
        awareness: pilot.actors.awareness,
        player: await pilot.urban?.loadPlayer?.().catch((error) => {
          console.warn('Player unavailable, keeping the original runner', error);
          return null;
        }),
        skin: pilot.wardrobe?.runner,
        scene,
        drive: pilot.drive,
        ground: pilot.ground,
        city: pilot.city,
        canvas,
        shadow,
      });
    }
    // Planar clipping costs one more varying. Evaluate spherical harmonics
    // per fragment for dual-UV PBR receivers to leave that slot available.
    if (cascades || motionAA) {
      for (const mat of scene.materials) if (mat instanceof PBRMaterial) mat.forceIrradianceInFragment = true;
    }
    pilot.view = pilot.visibility(scene, tiles, shadow, pilot.mirror, integral, {
      volume: pilot.volume && !settings.baseRange,
      smoothUploads: pilot.stablePlay,
      spatial: settings.spatial,
      clipSun: pilot.stablePlay,
      fullCasters: settings.fullCasters,
      restoreShadows: pilot.urban?.restoreShadows,
    });
    if (integral && pilot.city.perimeter) {
      backdrop(scene, pilot.city.perimeter, materials.get('distant-city'));
      pilot.city.perimeter = null;
    }
    if (pilot.city.tiles)
      pilot.view.connect(
        pilot.city.tiles,
        (g) => {
          if (pilot.stablePlay && engine.isWebGPU && g.kind === 'mark') preparePaint(g);
          groundCoords(g, pilot.ground);
          return { g, materials };
        },
        earlySectors
      );
    pilot.light = light;
    pilot.update(0);
    if (pilot.urban) {
      await pilot.urban.ready();
      pilot.update(0);
    }
    timeline?.mark('sectorsWait');
    await pilot.view.ready?.();
    timeline?.mark('sectorsReady');
  }
  const gain = integral ? 0.31 : 1.35;
  let reflection;
  if (pilot?.solano) {
    pilot.sky = solanoDay(scene, camera, light, shadow, materials, pilot);
  } else {
    reflection = new SSRRenderingPipeline('Rivera', scene, [camera], false, Constants.TEXTURETYPE_HALF_FLOAT);
    if (!reflection.isSupported) throw Error('El adaptador no admite SSR');
    reflection.maxDistance = 65;
    reflection.maxSteps = pilot ? 146 : 220;
    reflection.step = 3;
    reflection.thickness = 0.26;
    reflection.enableSmoothReflections = true;
    reflection.reflectivityThreshold = 0.045;
    // Keep the planar road pass dominant. Restrict screen-space hits to
    // higher reflectance surfaces to avoid tracing the paint into the lane.
    reflection.strength = ssr ? gain : 0;
    reflection.useFresnel = true;
    reflection.blurDispersionStrength = 0.019;
    reflection.reflectionSpecularFalloffExponent = 0.82;
    if (integral) {
      reflection.maxSteps = 128;
      reflection.reflectivityThreshold = 0.145;
      reflection.thickness = 0.082;
      reflection.step = 2;
      reflection.blurDispersionStrength = 0.013;
      pilot.motionAA = motionAA;
      pilot.sky = atmosphere(
        scene,
        camera,
        light,
        shadow,
        materials,
        pilot,
        settings,
        ao,
        reflection,
        wetSurface
      );
    } else new FxaaPostProcess('AA', 1, camera);
  }
  function wetSurface(on) {
    wet = on;
    if (integral) dampPaving(materials, on, settings.detailedPlay);
    if (rain) return rain(on, planar);
    for (const { mat, s } of roads) {
      mat.roughness = on ? s.roughness : 0.89;
      mat.metallic = on ? s.metallic : 0.01;
      mat.bumpTexture.level = on ? 0.19 : 0.62;
    }
  }
  let preparation;
  if (settings.preparePipelines) animatedUVs(materials, settings.solano);
  function setPose({ eye, aim, fov }) {
    if (motionAA) pose = { eye, aim, fov };
    camera.position.copyFromFloats(...eye);
    camera.setTarget(Vector3.FromArray(aim));
    camera.fov = fov;
  }
  let display;
  if (settings.display && motionAA && window.devicePixelRatio > 1) {
    display = await createDisplay(canvas, settings.displayEdges).catch((error) => {
      console.warn('Display reconstruction unavailable', error);
      return null;
    });
    if (display) scene.onDisposeObservable.addOnce(display.close);
  }
  // Pipeline warmup can record draws without submitting them. Only
  // present real frames, after Babylon has submitted its own commands.
  let warming = false;
  let latePipelines;
  const reflectCar =
    pilot?.integral && pilot.drive.car.automatic ? carPanorama(scene, pilot, settings) : null;
  function draw() {
    latePipelines?.begin();
    reflectCar?.();
    if (pose) {
      history = historySample(history, pose.eye, pose.aim, pose.fov, engine.getRenderHeight(true));
      if (history.cut) camera.resetViewHistory();
      temporal.factor = history.factor;
    }
    pilot?.view?.prefetch?.();
    engine.beginFrame();
    try {
      scene.render();
    } finally {
      pilot?.view?.restoreCounts?.();
    }
    engine.endFrame();
    if (!warming) display?.draw();
    bindings?.afterFrame();
  }
  return {
    motionAA,
    displaySize: () => display?.stats() ?? null,
    hour: (h) => pilot.sky?.hour(h),
    gpu: gpuTimer(engine),
    resolution(fixed, w = 1920, h = 1080) {
      if (fixed) engine.setSize(w, h);
      else engine.resize();
      display?.resize();
    },
    carDetail(value) {
      settings.carDetail = value;
    },
    style(options, animateWeather = true) {
      if (!reflection) return;
      reflection.strength = options.ssr ? gain : 0;
      pilot.sky.apply(options, animateWeather);
    },
    name: !engine.isWebGPU
      ? 'Babylon · WebGL 2'
      : integral
        ? 'Babylon integral · WebGPU'
        : pilot
          ? 'Babylon v3 · WebGPU'
          : enhanced
            ? 'Babylon v2 · WebGPU'
            : 'Babylon.js · WebGPU',
    setPose,
    draw,
    calls: () => instrumentation.drawCallsCounter.current,
    frameWork: () => ({
      ...(settings.solano !== undefined || settings.preparePipelines
        ? { pipelines: WebGPUCacheRenderPipeline.NumPipelineCreationLastFrame }
        : {}),
      ...(settings.tracePlay
        ? {
            meshes: scene.meshes.length,
            geometries: scene.geometries.length,
            textures: scene.textures.length,
          }
        : {}),
      ...bindings?.stats(),
      pipelineDetail: latePipelines?.read(),
      reflectedMeshes:
        (paneStats?.()?.submitted ?? 0) + (wet && planar ? (pilot?.mirrorStats?.submitted ?? 0) : 0),
      activeIndices: scene.getActiveIndices(),
      instances: pilot?.actors?.visibility?.(),
      staticInstances: staticView?.stats(),
      ...pilot?.view?.work?.(),
    }),
    grade: (on) => grade(pipeline, on),
    resize: () => engine.resize(),
    ssr: (on) => {
      if (reflection) reflection.strength = on ? gain : 0;
    },
    stats: () => ({
      preparation,
      ...(integral
        ? {
            motionAA,
            shopReflection: paneStats?.(),
            heroTriangles: pilot.hero.triangles,
            localLightUpdates: local.updates,
            mirrorMeshes: wet && planar ? { ...pilot.mirrorStats } : null,
            bounceMs: pilot.bounceMs,
            ...(pilot.riveraDetail
              ? {
                  ...(pilot.store ? { storefront: pilot.store.stats() } : {}),
                  ...(pilot.fitted ? { fitted: pilot.fitted.stats() } : {}),
                  architecture: pilot.architecture?.stats() ?? null,
                  riveraQuality: {
                    temporal: !!temporal,
                    softSun: !!shadow.useContactHardeningShadow,
                    aoSamples: ao.samples,
                    asphaltSize: materials.get('road')?.albedoTexture?.getSize().width,
                    probes: scene.textures.some((t) => t.name === 'Rivera street probes'),
                  },
                }
              : {}),
            sunMaps: shadow.numCascades ?? 1,
            sunMapSize: pilot.shadowResolution ?? 2048,
            meshCount: scene.meshes.length,
            textures: scene.textures.length,
            prePassSamples: scene.prePassRenderer?.samples ?? 1,
            lights: scene.lights.length,
          }
        : {}),
      webgpu: engine.isWebGPU,
      ...(pilot?.solano
        ? { mainSamples: engine.currentSampleCount, postPasses: camera._postProcesses.filter(Boolean).length }
        : {}),
      ssr: !!reflection && reflection.isReady() && reflection.strength > 0,
      planar: !!(rain && wet && planar),
      indices: scene.getActiveIndices(),
      width: engine.getRenderWidth(),
      height: engine.getRenderHeight(),
    }),
    planar(on) {
      planar = on;
      rain(wet, on);
    },
    wet(on) {
      wetSurface(pilot?.sky?.wetAmount?.() ?? on);
    },
    async present(checkFrame, signal) {
      signal?.throwIfAborted();
      const nextFrame = () => presentationFrame(signal);
      // Babylon can clear its ready observers without settling whenReadyAsync.
      // Surface a terminal shader failure or an expired wait to the launcher.
      const warm = settings.preparePipelines && !preparation;
      const start = performance.now();
      timeline?.mark('firstViewStart', start);
      const samples = warm ? surfaceSamples(scene, materials, pilot.ground) : [];
      try {
        timeline?.mark('sceneWait');
        await presentationReady(scene, engine, signal);
        timeline?.mark('sceneReady');
        signal?.throwIfAborted();
        if (warm) {
          warming = true;
          const sceneReadyMs = performance.now() - start;
          const before = WebGPUCacheRenderPipeline.NumCacheMiss;
          const variants = prepareGame
            ? [
                ...(pilot.fitted?.samples() ?? []),
                ...(pilot.architecture?.samples() ?? []),
                ...(pilot.riveraModels?.samples() ?? []),
              ]
            : [];
          if (prepareGame && ['gt', 'taxi'].includes(pilot.vehicle)) variants.push(pilot.rig.prepareTrails());
          if (prepareGame && pilot.rig.prepareMist) variants.push(pilot.rig.prepareMist());
          const prime = presentationPrime(signal, () => {
            const endPass = timeline?.pass();
            prepareInstances(
              scene,
              paneStats ? () => paneStats.prime(draw, samples) : draw,
              prepareGame,
              variants
            );
            endPass?.();
          });
          // Motion vectors require a second pass with previous matrices.
          const passes = motionAA ? 2 : 1;
          if (!prepareGame) {
            for (let i = 0; i < passes; i++) {
              prime();
              await nextFrame();
            }
          }
          const parallel = prepareGame && (await prepareHidden(engine, prime, passes, nextFrame));
          timeline?.mark('preparationEnd');
          preparation = {
            ...times,
            sceneReadyMs,
            surfaceSamples: samples.length,
            instanceSamples: variants.length,
            parallel,
            pipelines: WebGPUCacheRenderPipeline.NumCacheMiss - before,
            ms: performance.now() - start,
          };
        }
      } finally {
        warming = false;
        // The engine retains effects independently of the disposable samples.
        for (const mesh of samples) mesh.dispose(false, false);
      }
      for (let k = 0; k < 36; k++) {
        signal?.throwIfAborted();
        if (timeline && !k) timeline.mark('firstDrawStart');
        draw();
        if (timeline && !k) timeline.mark('firstDrawEnd');
        const ready = k >= 2 && scene.isReady() && (!reflection?.isEnabled || reflection.isReady());
        // Queue the copy during this frame, before the swap texture expires.
        if (ready) timeline?.mark('firstCheck');
        const visible = ready && checkFrame ? checkFrame() : true;
        await nextFrame();
        if (ready) {
          const queue = settings.preparePipelines
            ? canvas.getContext('webgpu')?.getConfiguration?.()?.device.queue
            : null;
          timeline?.mark(checkFrame ? 'checkCallbackWait' : queue ? 'queueWait' : 'readyOnly');
          if (!(await verifiedFrame(visible, checkFrame ? null : queue, signal))) continue;
          signal?.throwIfAborted();
          timeline?.mark('verified');
          if (settings.preparePipelines) {
            if (warm) {
              preparation.firstViewMs = performance.now() - start;
              preparation.verifyMs = preparation.firstViewMs - preparation.ms;
              preparation.drawsToVerify = k + 1;
              if (settings.tracePlay) latePipelines = pipelineProbe(scene, WebGPUCacheRenderPipeline, queue);
            }
          }
          if (enhanced && !pilot) shadow.getShadowMap().refreshRate = 0;
          return;
        }
      }
      throw Error('El motor no completó los materiales o SSR.');
    },
  };
}
