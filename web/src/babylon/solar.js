// East, up, south in Babylon. Use a representative summer day in Buceo
// (34.9° S, 56.1° W, UTC-3). The scene has a clock but no calendar date.
const rad = Math.PI / 180;
const lat = -34.9 * rad,
  declination = -20 * rad;
const noon = 12 + (56.1 - 45) / 15;
const curve = (t) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const mix = (a, b, t) => a + (b - a) * t;
export function solar(hour, storm = false, cloudy = false) {
  const local = ((hour % 24) + 24) % 24;
  const angle = (local - noon) * 15 * rad;
  const x = -Math.sin(angle) * Math.cos(declination);
  const y = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(angle);
  const z = Math.sin(lat) * Math.cos(declination) * Math.cos(angle) - Math.cos(lat) * Math.sin(declination);
  const day = curve((y + 0.11) / 0.31),
    beam = curve((y + 0.015) / 0.19);
  const dusk = (1 - curve(Math.abs(y - 0.06) / 0.35)) * (storm ? 0.35 : cloudy ? 0.25 : 1);
  const lamps = 1 - curve((y + 0.06) / 0.15);
  // A faint high fill after sunset keeps the ground readable. Fade out
  // grazing shadows rather than aiming a directional light through the DTM.
  const up = Math.max(0.12, y) + 0.44 * (1 - day);
  const n = Math.hypot(x, up, z);
  // The longer optical path reddens direct light before the short sunset
  // interval. Preserve white diffuse skies in overcast weather.
  const oblique = day * (1 - curve((y - 0.16) / 0.79)) * (cloudy || storm ? 0 : 1);
  return {
    oblique,
    hour: local,
    elevation: y,
    axis: [x, y, z],
    day,
    lamps,
    dusk,
    direction: [-x / n, -up / n, -z / n],
    sun: (0.23 * (1 - day) + beam * (2.2 + 3.1 * Math.max(0, y))) * (storm ? 0.44 : cloudy ? 0.16 : 1),
    sky: mix(0.19, 0.78, day) * (storm ? 0.85 : cloudy ? 1.09 : 1),
    density: cloudy
      ? mix(0.009, 0.0058, day)
      : storm
        ? mix(0.014, 0.0105, day)
        : mix(0.0068, 0.00316, day) + dusk * 0.001 + oblique * 0.00112,
  };
}
