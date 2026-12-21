// A single switch per effect for paired PC captures. Keep named laboratory
// experiments explicit, including an empty control via riveraLab=off.
export function motionLook(params, enabled) {
  const excluded = new Set((params.get('visualOff') || '').split(','));
  const use = (key) => enabled && !excluded.has('all') && !excluded.has(key);
  return {
    water: use('water'),
    wear: use('wear'),
    radiance: use('radiance'),
    mineral: use('mineral'),
    sun: use('sun'),
    mirrors: use('mirrors'),
    probe: use('probe'),
    fleet: use('fleet'),
    trees: use('trees'),
    lod: use('lod'),
    shops: use('shops') && !params.has('riveraLab'),
  };
}

export function daylightBalance(elevation, night, direct) {
  const ramp = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // Only colour light above the horizon. Existing lighting owns twilight.
  const sun = (1 - night) * direct * ramp(0.01, 0.15, elevation);
  const low = sun * (1 - ramp(0.18, 0.66, elevation));
  return { low, high: sun - low };
}
