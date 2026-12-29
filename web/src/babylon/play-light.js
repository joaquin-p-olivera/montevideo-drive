// Linear RGB. Sun height drives the whole street, including the diffuse
// hemisphere, the environment probe and the horizon seen through EXP2 fog.
const mix = (a, b, t) => a + (b - a) * t;
const tint = (a, b, t) => a.map((channel, i) => mix(channel, b[i], t));

export function daylightBalance(sun, { cloudy, storm, wet, bounce }) {
  const { day, lamps, oblique, dusk } = sun;
  const cover = storm ? 1 : cloudy ? 0.88 : 0;
  const low = oblique * (1 - cover);
  const clear = day * (1 - cover);
  const pavement = wet ? 0.77 : 1;
  const horizon = tint([0.55 + 0.18 * low, 0.64 + 0.03 * low, 0.73 - 0.12 * low], [0.4, 0.46, 0.51], cover);
  // Keep a second row of trees visible through dry cloud. Rain still
  // shortens the sight line and a damp road retains a shallow veil.
  const density = storm ? 0.0069 : cloudy ? 0.00365 : 0.00214 + 0.00056 * low + (wet ? 0.00031 : 0);
  const key = tint([1.05, 0.965, 0.85], [1.25, 0.762, 0.47], low);
  const sky = tint([0.52, 0.72, 1], [0.79, 0.87, 0.98], cover);
  const returnLight = tint([0.66, 0.51, 0.37], [0.46, 0.43, 0.39], cover);
  // Broad dry aggregate scatters a high sun. Limit the direct contribution
  // on the carriageway independently of lane paint and wet reflections.
  const highSun = Math.max(0, sun.elevation) ** 3 * (wet ? 0 : clear);
  return {
    roadDirect: 0.69 * (1 - 0.34 * highSun),
    horizon: tint([0.018, 0.029, 0.054], horizon, day),
    density: mix(storm ? 0.0105 : 0.0052, density, day) + 0.0004 * dusk,
    sunColor: tint([0.44, 0.56, 0.83], tint(key, [0.92, 0.95, 1], cover), day),
    sunPower: sun.sun * (1.04 + 0.18 * clear - 0.31 * lamps),
    skyColor: tint([0.46, 0.59, 0.89], sky, day),
    skyPower: mix(0.21, 0.52 + 0.66 * cover - 0.1 * low, day),
    groundColor: tint([0.18, 0.17, 0.2], returnLight, day).map((v) => v * (bounce ? pavement : 0.5)),
    environment: sun.sky * (0.83 + 0.13 * day - 0.17 * low - 0.1 * cover * day),
    // Separate a soft overcast penumbra from the sharp contact at a foot.
    sourceSize: 0.009 + 0.009 * low + 0.021 * cover + 0.006 * lamps,
    shadowLift: 0.057 + 0.31 * cover + 0.27 * lamps,
  };
}

export function lightStreet(scene, light, fill, shadow, balance) {
  scene.fogDensity = balance.density;
  scene.fogColor.set(...balance.horizon);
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
export function gradeStreet(image, post, sun, { cloudy, storm, wet }) {
  const { day, lamps, dusk, oblique } = sun;
  const gray = cloudy || storm ? day : 0;
  const exposure = 1.43 - 0.35 * day + 0.07 * oblique + 0.105 * gray + 0.095 * dusk;
  image.exposure = exposure;
  image.contrast = 1.055 + 0.122 * day - 0.032 * gray - 0.022 * oblique;
  image.vignetteWeight = 0.34 - 0.13 * day;
  image.colorGradingTexture.level = 0.47 + 0.26 * day - 0.16 * gray;
  const curves = image.colorCurves;
  curves.shadowsHue = 217;
  curves.shadowsDensity = 14 + 5 * oblique;
  curves.shadowsExposure = 5 + 2 * day;
  curves.highlightsHue = 37;
  curves.highlightsDensity = 8 + 12 * oblique - 4 * gray;
  curves.highlightsExposure = -12 - 12 * day + 6 * gray;
  curves.globalSaturation = -3 - 3 * gray + 3 * oblique;
  post.bloomWeight = 0.092 + 0.028 * dusk + 0.017 * lamps - (wet ? 0.018 : 0);
  return exposure;
}

// The ground and vertical receivers share the same sources but have
// different responses to street lamps. Cloud still returns diffuse light.
export function streetEnergy({ day, lamps, oblique }, { bounce, cloudy, storm, wet }) {
  const sunlight = bounce ? day * (storm ? 0.17 : cloudy ? 0.32 : 1) * (1 - lamps) : 0;
  const pavement = wet ? 0.72 : 1;
  return {
    ground: sunlight * (0.129 + 0.027 * oblique) * pavement + lamps * 0.32,
    wall: sunlight * (0.93 + 0.12 * oblique) * pavement + lamps * 0.48,
    lamps,
    cover: storm ? 0.87 : cloudy ? 0.74 : 0,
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
export function shopLight({ elevation, lamps }, { cloudy, storm }) {
  const t = Math.min(1, Math.max(0, (0.36 - elevation) / 0.32));
  const base = storm ? 0.21 : cloudy ? 0.12 : 0;
  return mix(base, 1, lamps + (1 - lamps) * 0.56 * t * t * (3 - 2 * t));
}
