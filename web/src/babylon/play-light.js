// Linear RGB. Sun height drives the whole street, including the diffuse
// hemisphere, the environment probe and the horizon seen through EXP2 fog.
const mix = (a, b, t) => a + (b - a) * t;
const tint = (a, b, t) => a.map((channel, i) => mix(channel, b[i], t));

export function daylightBalance(sun, { cloudy = 0, storm = 0, wet = 0, bounce }) {
  const { day, lamps, oblique, dusk } = sun;
  const cover = Number(storm) + 0.88 * cloudy;
  const low = oblique * (1 - cover);
  const clear = day * (1 - cover);
  const pavement = 1 - 0.23 * wet;
  // The east-facing camera sees the anti-solar belt above the falling sun's shadow.
  const horizon = tint(tint([0.57, 0.76, 0.98], [0.94, 0.55, 0.414], low), [0.54, 0.63, 0.74], cover);
  // Keep a second row of trees visible through dry cloud. Rain still
  // shortens the sight line and a damp road retains a shallow veil.
  const density =
    (1 - storm - cloudy) * (0.00209 - 0.00042 * low + 0.00031 * wet) + 0.0069 * storm + 0.00365 * cloudy;
  const key = tint([1.02, 0.988, 0.947], [1.74, 0.68, 0.235], low);
  const sky = tint([0.475, 0.7, 1.13], [0.79, 0.87, 0.98], cover);
  const returnLight = tint([0.54, 0.46, 0.425], [0.46, 0.43, 0.39], cover);
  // Broad dry aggregate scatters a high sun. Limit the direct contribution
  // on the carriageway independently of lane paint and wet reflections.
  const highSun = Math.max(0, sun.elevation) ** 3 * ((1 - wet) * clear);
  return {
    roadDirect: 0.69 * (1 - 0.26 * highSun),
    horizon: tint([0.024, 0.038, 0.072], horizon, day),
    density: mix(mix(0.00372 + 0.0011 * cloudy, 0.0105, storm), density, day) + 0.0004 * dusk,
    sunColor: tint([0.44, 0.56, 0.83], tint(key, [0.92, 0.95, 1], cover), day),
    sunPower: sun.sun * (1.045 + 0.37 * clear - 0.31 * lamps),
    skyColor: tint([0.46, 0.59, 0.89], sky, day),
    skyPower: mix(0.275, 0.47 + 0.71 * cover + 0.13 * low, day),
    groundColor: tint([0.18, 0.17, 0.2], returnLight, day).map((v) => v * (bounce ? pavement : 0.5)),
    environment: sun.sky * (0.83 + 0.13 * day - 0.17 * low - 0.1 * cover * day),
    // Separate a soft overcast penumbra from the sharp contact at a foot.
    sourceSize: 0.0045 + 0.006 * low + 0.021 * cover + 0.006 * lamps,
    shadowLift: 0.016 + 0.31 * cover + 0.27 * lamps,
  };
}

export function lightStreet(scene, light, fill, shadow, balance) {
  scene.fogDensity = balance.density;
  // Babylon accepts gamma fog. PBR decodes it at bind time, Standard mixes
  // in gamma. Keep the shared horizon linear for AtmosphericSky.
  const fog = scene.fogColor;
  fog.set(...balance.horizon);
  fog.toGammaSpaceToRef(fog, scene.getEngine().useExactSrgbConversions);
  scene.environmentIntensity = balance.environment;
  light.diffuse.set(...balance.sunColor);
  light.specular.copyFrom(light.diffuse);
  light.intensity = balance.sunPower;
  fill.diffuse.set(...balance.skyColor);
  fill.groundColor.set(...balance.groundColor);
  fill.intensity = balance.skyPower;
  shadow.setDarkness(balance.shadowLift);
  if (shadow.useContactHardeningShadow) shadow.contactHardeningLightSizeUVRatio = balance.sourceSize;
}

// All controls are absolute. Scrubbing the clock or toggling a weather
// preset must return to exactly the same grade as a fresh load.
export function gradeStreet(image, post, sun, { cloudy = 0, storm = 0, wet = 0 }) {
  const { day, lamps, dusk, oblique } = sun;
  const gray = day * (Number(cloudy) + Number(storm));
  const exposure = 1.52 - 0.32 * day + 0.12 * oblique + 0.105 * gray + 0.095 * dusk;
  image.exposure = exposure;
  image.contrast = 1.098 + 0.126 * day - 0.045 * gray - 0.04 * oblique;
  image.vignetteWeight = 0.34 - 0.13 * day;
  image.colorGradingTexture.level = 0.32 + 0.095 * day - 0.08 * gray;
  const curves = image.colorCurves;
  curves.shadowsHue = 217;
  curves.shadowsDensity = 19 + 14 * oblique;
  curves.shadowsExposure = 5 + 4 * day;
  curves.highlightsHue = 37;
  curves.highlightsDensity = 3 + 19 * oblique - 2 * gray;
  curves.highlightsExposure = -9 - 6 * day + 3 * gray;
  curves.globalSaturation = 8 - 8 * gray + 4 * oblique;
  post.bloomWeight = 0.077 + 0.064 * dusk + 0.13 * lamps - 0.018 * wet;
  return exposure;
}

// The ground and vertical receivers share the same sources but have
// different responses to street lamps. Cloud still returns diffuse light.
export function streetEnergy({ day, lamps, oblique }, { bounce, cloudy = 0, storm = 0, wet = 0 }) {
  const sunlight = bounce ? day * (1 - 0.83 * storm - 0.68 * cloudy) * (1 - lamps) : 0;
  const pavement = 1 - 0.28 * wet;
  return {
    ground: sunlight * (0.129 + 0.027 * oblique) * pavement + lamps * 0.46,
    wall: sunlight * (0.93 + 0.12 * oblique) * pavement + lamps * 0.61,
    lamps,
    cover: 0.87 * storm + 0.74 * cloudy,
  };
}

// Source rasters already contain directional shade in daylight and a
// canopy-only mask at night. Preserve the canopy under diffuse skies.
export function blendStreet(out, day, night, { lamps, cover }) {
  const diffuse = mix(cover, 1, lamps);
  for (let i = 0; i < out.length; i += 4) {
    for (let k = i; k < i + 3; k++) out[k] = Math.round(mix(day[k], night[k], lamps));
    out[i + 3] = Math.round(mix(day[i + 3], night[i + 3], diffuse));
  }
  return out;
}

// Shops come on before the street fixtures. Easing by solar height keeps
// dawn and dusk symmetric and avoids a row of simultaneous hard switches.
export function shopLight({ elevation, lamps }, { cloudy = 0, storm = 0 }) {
  const t = Math.min(1, Math.max(0, (0.51 - elevation) / 0.47));
  const base = 0.21 * storm + 0.12 * cloudy;
  return mix(base, 1, lamps + (1 - lamps) * 0.56 * t * t * (3 - 2 * t));
}
