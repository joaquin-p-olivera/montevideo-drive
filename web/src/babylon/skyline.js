import { weatherTransition } from './weather-transition.js';
import { geometrySamples } from './presentation.js';
import { traceEdges, temporalEdges, crispEdges, coverageEdges } from './edge-guard.js';
import { taxiLight } from './taxi-light.js';
import { headlightGain } from './dipped.js';
import { lampHalo } from './lamp-halo.js';
import { LampReflections, nearestLights } from './lamp-reflections.js';
import { eyeResponse } from './eye-light.js';
import { AtmosphericSky } from './atmospheric-sky.js';
import { Estuary } from './estuary.js';
import { drizzle } from './drizzle.js';
import {
  DefaultRenderingPipeline,
  PostProcess,
  Matrix,
  RawTexture3D,
  Constants,
  Texture,
  MeshBuilder,
  PointLight,
  SpotLight,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { indirect } from './bounce.js';
import { daylightBalance, gradeStreet, lightStreet, shopLight, streetEnergy } from './play-light.js';
import { solar } from './solar.js';
import { filmCube, centerSun, estuaryHaze } from './film.js';
import { grade } from './daylight.js';

export function atmosphere(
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
) {
  const study = pilot.riveraTrial;
  const { heads, set } = indirect(scene, pilot, materials);
  const roads = ['road', 'road_concrete'].map((kind) => materials.get(kind)).filter(Boolean);
  const glints = { lights: [], level: 0 };
  for (const mat of roads) new LampReflections(mat, glints);
  const sky = materials.get('sky'),
    sea = materials.get('sea');
  const atmosphereMap = new AtmosphericSky(sky, pilot.film?.sky, pilot.volume, pilot.riveraDetail);
  const fill = scene.getLightByName('Diffuse sky');
  const film = pilot.film;
  if (film?.color) {
    const image = scene.imageProcessingConfiguration;
    const lut = new RawTexture3D(
      filmCube(),
      32,
      32,
      32,
      Constants.TEXTUREFORMAT_RGBA,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE
    );
    lut.name = 'Buceo daylight and tungsten';
    lut.gammaSpace = false;
    lut.wrapU = lut.wrapV = lut.wrapR = Texture.CLAMP_ADDRESSMODE;
    image.colorGradingTexture = lut;
    image.colorGradingEnabled = settings.graded;
  }
  if (pilot.stablePlay) {
    const sharpen = settings.stableCoverage
      ? (name, stage, code) => coverageEdges(name, stage, code, settings.displayEdges)
      : crispEdges;
    PostProcess.RegisterShaderCodeProcessing('fxaa', {
      processCodeAfterIncludes: pilot.motionAA ? (settings.crisp ? sharpen : temporalEdges) : traceEdges,
    });
    scene.onDisposeObservable.addOnce(() => PostProcess.RegisterShaderCodeProcessing('fxaa', null));
  }
  const post = new DefaultRenderingPipeline('Lens', true, scene, [camera], false);
  post.bloomThreshold = study ? 0.84 : 0.93;
  post.bloomWeight = study ? 0.165 : 0.126;
  post.bloomKernel = 42;
  post.bloomScale = 0.5;
  post.bloomEnabled = settings.bloom;
  post.fxaaEnabled = settings.aa;
  post.sharpen.edgeAmount = pilot.stablePlay ? 0.035 : 0.117;
  post.sharpenEnabled = !!settings.sharp;
  post.prepare();
  post.automaticBuild = true;

  const fixtures = MeshBuilder.CreateBox('Luminaires', { width: 0.69, height: 0.075, depth: 0.3 }, scene);
  const lights = new Float32Array(heads.length * 16);
  heads.forEach(([x, y, z, a], i) => {
    Matrix.RotationY(a)
      .setTranslationFromFloats(x + 116, z + 8.29 - 15, 188 - y)
      .copyToArray(lights, 16 * i);
  });
  fixtures.thinInstanceSetBuffer('matrix', lights, 16, true);
  const halo = settings.detailedPlay ? lampHalo(scene, lights) : null;
  const lamp = (fixtures.material = new StandardMaterial('Warm LED', scene));
  lamp.disableLighting = true;
  lamp.emissiveColor.set(3.3, 2.65, 1.84);
  const local = new PointLight('Street light', Vector3.Zero(), scene);
  local.diffuse.set(1, 0.778, 0.516);
  local.range = 20;
  const beam = new SpotLight('Dipped headlights', Vector3.Zero(), Vector3.Right(), 1.05, 2, scene);
  // Changing the active light list invalidates lit material variants at dusk.
  // Keep the same WebGPU layout as the hidden warmup, including during daylight.
  const fixedLights =
    !!settings.preparePipelines && settings.solano === undefined && scene.getEngine().isWebGPU;
  if (!fixedLights) beam.setEnabled(false);
  beam.range = 33;
  beam.intensity = fixedLights ? 0 : 56;
  if (fixedLights) local.intensity = 0;
  beam.diffuse.set(0.84, 0.91, 1);
  if (pilot.volume) {
    beam.angle = 0.94;
    beam.innerAngle = 0.35;
    beam.diffuse.set(1, 0.947, 0.856);
    local.range = 17;
  }
  const front = Vector3.Zero();
  const spill =
    pilot.vehicle === 'taxi' || pilot.integral
      ? taxiLight(pilot.hero?.shell ?? null, materials, pilot.vehicle === 'gt', pilot.riveraTrial)
      : null;
  const rain = drizzle(scene);
  const weather = settings.detailedPlay ? weatherTransition() : null;
  let drift = 0;
  let dark = false,
    storm = false,
    nightLevel = 0,
    time = 0,
    style;
  let previousX, previousZ;
  scene.onBeforeRenderObservable.add(() => {
    if (!glints.level) return;
    const { x, z } = camera.position;
    if (x === previousX && z === previousZ) return;
    previousX = x;
    previousZ = z;
    glints.lights = nearestLights(heads, x, z);
  });
  const response = eyeResponse(pilot.ground, settings.detailedPlay ? 0.16 : 0.245);
  let currentSun, baseExposure;
  scene.onBeforeRenderObservable.add(() => {
    if (style?.graded && currentSun)
      scene.imageProcessingConfiguration.exposure = settings.fixedExposure
        ? 1.2
        : baseExposure * response(camera.position, currentSun, time, atmosphereMap.storm);
  });
  const dome = scene.getMeshByName('sky');
  if (dome) scene.onBeforeRenderObservable.add(() => dome.position.copyFrom(camera.position));
  const surf = sea && new Estuary(sea);
  function update(p, clock, bus) {
    const dt = clock - time;
    time = clock;
    const before = weather?.current?.wet;
    if (weather?.advance(dt)) {
      if (weather.current.wet !== before) wetSurface(weather.current.wet);
      hour(currentSun.hour, false);
    }
    const intensity = weather?.current?.storm ?? storm;
    rain(intensity, pilot.rig.focus, clock);
    // Integrate the wind so changing speed cannot jump the cloud texture.
    drift = (dt < 0 ? clock : dt) * (0.00021 + 0.00042 * intensity) + (dt < 0 ? 0 : drift);
    sky.albedoTexture.uOffset = drift % 1;
    surf?.update(clock, intensity);
    const coach = bus?.doors.lighting;
    if (coach) {
      const { x, y, heading } = bus.body;
      const electric = bus.model === 'electric';
      p = {
        x,
        y,
        heading,
        pitch: bus.mesh.rotation.z,
        lights: coach.mode,
        electric,
        flashing: coach.flashing,
        filament: coach.filament,
        braking: bus.braking,
      };
    }
    const high = p.lights === 'alta';
    const power = high || p.lights === 'baja' ? 1 : p.lights === 'apagada' ? 0 : nightLevel;
    spill?.(p, power, nightLevel, coach ? bus.mesh.position : null);
    const lamps = p.damage?.lamps;
    const live = lamps ? (lamps[0] + lamps[1]) * 0.5 : 1;
    const beamPower = power * live;
    if (!fixedLights) beam.setEnabled(beamPower > 0.001);
    else if (beamPower <= 0.001) beam.intensity = 0;
    if (beamPower > 0.001) {
      beam.range = high ? 65 : 33;
      beam.angle = high ? 0.62 : pilot.volume ? 0.94 : 1.05;
      beam.intensity = beamPower * (high ? 104 : pilot.volume ? 52 : 56);
      if (coach) {
        beam.range = high ? 76 : 36;
        beam.intensity = power * (high ? 188 : 89);
        beam.angle = high ? 0.61 : 1.03;
        beam.innerAngle = high ? 0.31 : 0.39;
      } else beam.innerAngle = pilot.volume ? 0.35 : 0;
      if (pilot.volume) beam.intensity *= headlightGain(pilot.ground, p.x, p.y, p.heading);
      beam.direction
        .set(
          Math.cos(p.heading),
          p.pitch - (high ? 0.047 : pilot.volume ? 0.119 : 0.085),
          -Math.sin(p.heading)
        )
        .normalize();
      if (coach) {
        const pos = bus.mesh.position;
        beam.position.set(
          pos.x + 116 + 5.94 * Math.cos(p.heading),
          pos.y - 15 + (p.electric ? 0.7 : 0.97) + 5.94 * p.pitch,
          pos.z + 188 - 5.94 * Math.sin(p.heading)
        );
      } else {
        beam.direction.scaleToRef(2.22, front);
        beam.position.copyFrom(pilot.rig.center).addInPlace(front);
        beam.position.y += 0.86;
        if (lamps) {
          const shift = 0.62 * (lamps[1] - lamps[0]);
          beam.position.x += shift * Math.sin(p.heading);
          beam.position.z += shift * Math.cos(p.heading);
        }
      }
    }
    if (!dark) {
      if (fixedLights) local.intensity = 0;
      return;
    }
    const { x, z } = pilot.rig.focus;
    let nearest = Infinity,
      head;
    for (const item of heads) {
      const d = (item[0] + 116 - x) ** 2 + (188 - item[1] - z) ** 2;
      if (d < nearest) {
        nearest = d;
        head = item;
      }
    }
    if (head) local.position.set(head[0] + 116, head[2] - 6.8, 188 - head[1]);
    const falloff = Math.max(0, 1 - nearest / 560);
    local.intensity = nightLevel * (pilot.volume ? 31 * falloff * falloff : 36 * falloff);
  }
  const windows = [];
  for (const [kind, mat] of materials) {
    if (
      ['display', 'shelter-display', 'shop-recess', 'tower', 'residential-pane'].includes(kind) ||
      kind.startsWith('atlas')
    ) {
      if (!mat.albedoTexture) continue;
      mat.emissiveTexture ??= mat.albedoTexture;
      if (kind === 'shelter-display') mat.emissiveColor.set(0.15, 0.15, 0.15);
      windows.push([
        mat,
        mat.emissiveColor.clone(),
        kind === 'residential-pane' || kind === 'tower',
        kind === 'tower'
          ? 0.55
          : kind === 'residential-pane'
            ? pilot.volume
              ? 0.58
              : 0.15
            : kind === 'shop-recess'
              ? pilot.volume
                ? 1.08
                : 1.42
              : 0.76,
      ]);
    }
  }
  let attached = true;
  function hour(h, refresh = true) {
    const air = weather ? { ...style, ...weather.current } : style;
    const cloudy = weather ? air.cloudy : !!style.cloudy && !storm;
    const rainAmount = weather ? air.storm : storm;
    const sun = (currentSun = solar(h, rainAmount, cloudy));
    const { day, lamps } = sun;
    pilot.architecture?.illuminate(lamps, settings.detailedPlay);
    const shops = settings.detailedPlay ? shopLight(sun, air) : lamps;
    pilot.store?.illuminate(settings.detailedPlay ? shops * 2.5 : shops);
    if (film?.trees) pilot.riveraModels?.illuminate(sun);
    if (film?.trees) pilot.fitted?.illuminate(sun);
    const night = lamps > 0.5;
    if (film?.detail) {
      // Limit sharpening of emissive edges and subpixel glints in rain.
      post.sharpen.edgeAmount = pilot.riveraDetail
        ? 0.087 + day * (0.062 - 0.038 * (air.wet ?? 0))
        : 0.125 + day * (0.084 - 0.044 * (air.wet ?? 0));
    }
    const old = dark;
    dark = lamps > 0.001;
    nightLevel = lamps;
    glints.level = style.planar ? lamps * Number(air.wet ?? 0) : 0;
    if (pilot.actors?.finish) pilot.actors.finish.lights = lamps;
    atmosphereMap.sun = sun;
    atmosphereMap.storm = Number(rainAmount) + 0.93 * cloudy;
    light.direction.set(...sun.direction);
    centerSun(light, pilot.rig.shadowFocus, pilot.shadowResolution);
    halo?.(style.bloom ? lamps : 0);
    const led = lamps * (settings.detailedPlay ? 4.1 : 1);
    lamp.emissiveColor.set(3.3 * led, 2.65 * led, 1.84 * led);
    if (settings.detailedPlay) {
      const balance = daylightBalance(sun, air);
      lightStreet(scene, light, fill, shadow, balance);
      for (const road of roads) road.directIntensity = balance.roadDirect;
      atmosphereMap.horizon = balance.horizon;
      if (style.graded) baseExposure = gradeStreet(scene.imageProcessingConfiguration, post, sun, air);
    } else {
      studyLighting(sun, cloudy);
    }
    if (old !== dark || !style.initialized) {
      fixtures.setEnabled(dark);
      if (!fixedLights) local.setEnabled(dark);
      style.initialized = true;
    }
    pilot.hero.night(night);
    // Preserve the source occupancy mask. Glass railings never emit light.
    materials.get('warm-room')?.emissiveColor.set(0.24 * lamps, 0.14 * lamps, 0.067 * lamps);
    materials.get('cool-room')?.emissiveColor.set(0.32 * lamps, 0.35 * lamps, 0.39 * lamps);
    if (settings.detailedPlay) {
      // These shelves use vertex radiance. Lift only the occupied interior,
      // leaving the mullions and the sidewalk under the normal street lights.
      materials
        .get('retail-room')
        ?.albedoColor.set(1.15 + 3.4 * shops, 1.19 + 3.9 * shops, 1.25 + 4.3 * shops);
      materials.get('strip')?.emissiveColor.set(1.2 + 4.1 * shops, 1.15 + 3.94 * shops, 1.02 + 3.7 * shops);
      materials.get('retail-logo')?.emissiveColor.setAll(0.36 + 0.82 * shops);
    }
    for (const [mat, base, residential, k] of windows) {
      // Fluorescent display cases stay neutral against tungsten room light.
      const retail = settings.detailedPlay && (mat.name === 'display' || mat.name === 'shop-recess');
      const glow = residential ? lamps : shops;
      const emission = glow * k * (retail ? 3.95 : 1);
      mat.emissiveColor.set(
        base.r * (1 - glow) + emission,
        base.g * (1 - glow) + emission * (retail ? 1.08 : 0.88),
        base.b * (1 - glow) + emission * (retail ? 1.18 : 0.74)
      );
    }
    if (settings.detailedPlay) set(night, style.bounce, sun.hour, streetEnergy(sun, air));
    else set(night, style.bounce && !storm && !cloudy, sun.hour);
    if (refresh) update(pilot.drive.state(), time);
    return night;
  }
  // Keep the original isolated rendering studies and WebGL comparison intact.
  function studyLighting(sun, cloudy) {
    const { day, lamps, dusk, oblique } = sun;
    const image = scene.imageProcessingConfiguration;
    if (style.graded) {
      image.contrast = 1.022 + day * 0.119;
      image.exposure = baseExposure = 1.33 - 0.234 * day + 0.08 * dusk;
      image.vignetteWeight = 0.38 - 0.16 * day;
      // Keep sunlit plaster below the shoulder and recover cool open shade.
      image.colorCurves.shadowsExposure = 9 + 3 * day;
      image.colorCurves.highlightsExposure = -14 - 12 * day;
      image.colorCurves.globalSaturation = -6 - 3 * day;
    }
    if (study && style.graded) {
      image.colorCurves.shadowsHue = 213;
      image.colorCurves.shadowsDensity = 22;
      image.colorCurves.highlightsHue = 34;
      image.colorCurves.highlightsDensity = 21;
      image.colorCurves.globalSaturation = -5;
      image.contrast = 1.055 + day * 0.157;
      image.exposure = baseExposure *= 1 + 0.085 * day;
    }
    scene.environmentIntensity = sun.sky * (study ? 1 - 0.18 * day : 1);
    scene.fogColor.set(
      0.026 + day * (storm || cloudy ? 0.368 : 0.505) + oblique * 0.114 + dusk * 0.16,
      0.041 + day * (storm || cloudy ? 0.408 : 0.576) + oblique * 0.043 + dusk * 0.06,
      0.082 + day * (storm || cloudy ? 0.432 : 0.652) - oblique * 0.041 - dusk * 0.022
    );
    scene.fogDensity = sun.density * (study && !storm && !cloudy ? 1 + 0.29 * day : 1);
    if (study) {
      scene.fogColor.r += 0.105 * day;
      scene.fogColor.g += 0.052 * day;
    }
    if (pilot.districtStudy && !storm && !cloudy) {
      // Shift depth cues into the middle distance. Preserve the night response.
      scene.fogDensity *= 1 + 0.24 * day;
      scene.fogColor.r -= 0.076 * day;
      scene.fogColor.b += 0.043 * day;
      if (style.graded) {
        image.colorCurves.highlightsExposure -= 7 * day;
        image.colorCurves.shadowsExposure += 8 * day;
        image.colorCurves.globalSaturation -= 6 * day;
        image.exposure = baseExposure *= 1.0 + 0.045 * day;
      }
    }
    if (pilot.streetStudy && !storm && !cloudy) {
      // Keep the middle distance legible from the coast. Only tint
      // atmospheric scattering here, leaving lamps and night grading alone.
      scene.fogDensity *= 1 - 0.32 * day;
      scene.fogColor.r -= 0.055 * day;
      scene.fogColor.g += 0.012 * day;
      if (style.graded) {
        image.colorCurves.shadowsExposure -= 5 * day;
        image.colorCurves.highlightsExposure += 4 * day;
        image.colorCurves.globalSaturation += 5 * day;
      }
    }
    if (film?.sky && !cloudy && !storm) {
      estuaryHaze(scene, sun);
      if (pilot.volume) {
        // Keep coastal midtones while separating the far skyline from the river.
        scene.fogDensity *= 1 - 0.145 * day;
        scene.fogColor.r += 0.035 * day;
        scene.fogColor.b += 0.046 * day;
      }
    }
    if (film?.color && style.graded) {
      image.colorGradingTexture.level = 0.72 + 0.22 * day;
      image.colorCurves.globalSaturation = -1 + 4 * dusk;
      image.colorCurves.shadowsExposure = 6 + 4 * day;
      image.colorCurves.highlightsExposure = -12 - 7 * day;
      image.contrast = 1.021 + 0.142 * day;
      image.exposure = baseExposure = 1.38 - 0.31 * day + 0.105 * dusk;
      image.vignetteWeight = 0.44 - 0.12 * day;
      post.bloomWeight = 0.118 + 0.039 * dusk;
    }
    if (pilot.volume && style.graded && film?.color) {
      image.exposure = baseExposure *= 1 - 0.067 * lamps;
      post.bloomWeight *= 1 - 0.23 * lamps;
    }
    light.intensity = sun.sun * (1 + 0.085 * day);
    shadow.setDarkness(0.065 + 0.09 * (1 - day) + (storm ? 0.16 : cloudy ? 0.53 : 0));
    light.diffuse.set(
      0.45 + 0.55 * day + 0.22 * dusk + 0.12 * oblique,
      0.58 + 0.376 * day - 0.19 * dusk - 0.028 * oblique,
      1 - 0.128 * day - 0.45 * dusk - 0.24 * oblique
    );
    // A cooler hemisphere counterbalances the warm HDR ground.
    fill.intensity = 0.3 + (cloudy ? 1.05 : storm ? 0.53 : 0.32) * day;
    fill.diffuse.set(0.64 + 0.12 * day, 0.76 + 0.13 * day, 1);
    fill.groundColor.set(0.18 + 0.43 * day, 0.23 + 0.25 * day, 0.34 + 0.04 * day);
    if (pilot.streetStudy && !cloudy && !storm) {
      light.intensity *= 1 + 0.085 * day;
      fill.intensity *= 1 - 0.1 * day;
      fill.groundColor.r += 0.045 * day;
    }
    if (film?.bounce && style.bounce && !cloudy && !storm) {
      fill.intensity *= 1 - 0.33 * day;
      scene.environmentIntensity *= 1 - 0.17 * day;
      fill.diffuse.r -= 0.12 * day;
    }
    // Preserve the sky's cool fill in sheltered shop windows. The exposure
    // shoulder keeps the white concrete and glass readable at noon.
    if (pilot.riveraDetail && style.graded && film?.color) {
      const clear = cloudy || storm ? 0 : day;
      image.exposure = baseExposure *= 1 + 0.125 * day + 0.047 * clear;
      image.contrast += 0.042 * clear - 0.038 * day;
      image.colorCurves.highlightsExposure -= 5 * day + 4 * clear;
      image.colorCurves.shadowsExposure += 3 * clear;
      image.colorCurves.globalSaturation += 3 * day - 6 * clear;
      // Trade flat hemispheric fill for directional irradiance from the HDR
      // sky. Keep shaded concrete cool while sunlit faces pick up warm light.
      fill.intensity *= 1 + 0.06 * clear;
      fill.diffuse.r -= 0.13 * clear;
      fill.diffuse.g -= 0.045 * clear;
      fill.diffuse.b += 0.22 * clear;
      scene.environmentIntensity *= 1 + 0.46 * clear;
      light.intensity *= 1 + 0.23 * clear;
      light.diffuse.r += 0.09 * clear;
      light.diffuse.b -= 0.081 * clear;
      scene.fogColor.r -= 0.062 * clear;
      scene.fogColor.b += 0.086 * clear;
      // Match the atmosphere's longer optical path in the low sun. Preserve
      // the original daylight curve under thick cloud and rain.
      const low = clear * oblique;
      scene.fogDensity *= 1 + 0.26 * clear + 0.18 * low;
      scene.fogColor.r += 0.21 * low;
      scene.fogColor.g += 0.045 * low;
      scene.fogColor.b -= 0.145 * low;
      light.diffuse.g += 0.02 * clear - 0.1 * low;
      light.diffuse.b -= 0.115 * low;
      image.colorCurves.shadowsDensity += 7 * clear;
      image.colorCurves.highlightsDensity += 6 * clear + 8 * low;
      image.exposure = baseExposure *= 1 - 0.045 * clear - 0.055 * low;
      post.bloomWeight += 0.033 * low;
    }
  }
  function apply(s, animateWeather = true) {
    style = { ...s };
    weather?.select(s, animateWeather);
    storm = !!s.storm;
    const image = scene.imageProcessingConfiguration;
    grade(image, s.graded);
    if (film?.color) image.colorGradingEnabled = s.graded;
    image.vignetteEnabled = s.graded;
    scene.shadowsEnabled = s.shadows;
    // Attaching a pass appends it to the camera chain. Invalidate the
    // downstream passes as well to keep AO → SSR → lens ordering.
    if (attached !== s.ao || reflection.isEnabled !== s.ssr) {
      if (attached !== s.ao) {
        reflection.isEnabled = false;
        const manager = scene.postProcessRenderPipelineManager;
        if (s.ao) manager.attachCamerasToRenderPipeline(ao.name, camera);
        else manager.detachCamerasFromRenderPipeline(ao.name, camera);
        attached = s.ao;
      }
      reflection.isEnabled = s.ssr;
      post.prepare();
    }
    // A shorter, denser kernel keeps silhouettes clean against the sky.
    ao.radius = film?.bounce ? 0.84 : study ? 0.62 : 0.43;
    ao.totalStrength = film?.bounce ? 2.46 : study ? 2.08 : 1.85;
    if (film?.bounce) ao.maxZ = 72;
    // Bound screen-space work in Volume. The static field handles broad
    // shade while a tighter bilateral kernel keeps the tyre contact legible.
    ao.samples = study && !pilot.volume ? 16 : 12;
    if (pilot.volume) {
      ao.bilateralSamples = 8;
      ao.radius = 0.62;
      ao.totalStrength = 2.18;
    }
    if (settings.detailedPlay) {
      // Resolve shoes, tyres and kerb joins without broad halos on the
      // person or on the underside of the balcony slab.
      ao.radius = 0.49;
      ao.base = 0.017;
      ao.minZAspect = 0.057;
      ao.totalStrength = 2.66;
      ao.bilateralSamples = 12;
      ao.samples = 24;
    } else if (pilot.riveraDetail && film?.bounce) {
      ao.radius = 0.74;
      ao.totalStrength = 2.45;
      ao.bilateralSamples = 12;
      ao.samples = 24;
    }
    shadow.filteringQuality = shadow.useContactHardeningShadow ? 1 : 0;
    post.bloomEnabled = s.bloom;
    post.fxaaEnabled = s.aa;
    post.sharpenEnabled = !!s.sharp;
    // Multisample only the geometry pass. The prepass owns the depth
    // attachment when AO or SSR is active. Never jitter the driving camera.
    const samples = geometrySamples(s, pilot.motionAA);

    const prepass = s.ao || s.ssr || pilot.motionAA;
    const lensSamples = prepass ? 1 : samples;
    if (post.samples !== lensSamples) post.samples = lensSamples;
    if (ao.textureSamples !== samples) ao.textureSamples = samples;
    if (scene.prePassRenderer && scene.prePassRenderer.samples !== samples)
      scene.prePassRenderer.samples = samples;
    hour(Number.isFinite(s.hour) ? s.hour : s.night ? 22 : 12);
  }
  apply(settings);
  return { apply, update, hour, wetAmount: () => weather?.current.wet };
}
