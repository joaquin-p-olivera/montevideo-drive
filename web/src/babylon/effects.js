// Repeat a baseline at the end so thermal drift is visible. Each intermediate
// pass changes one option with the same camera, population and resolution.
export function comparisons(settings) {
  const result = [{ name: 'Base', style: { ...settings } }];
  for (const [key, label] of Object.entries({
    ssr: 'SSR',
    planar: 'Planar',
    ao: 'Oclusión',
    shadows: 'Sombras',
    bloom: 'Bloom',
    aa: 'FXAA',
    bounce: 'Rebote',
  })) {
    if (key === 'planar' && !settings.wet) continue;
    if (key === 'bounce' && (settings.night || settings.storm)) continue;
    result.push({
      name: (settings[key] ? 'Sin ' : 'Con ') + label,
      style: { ...settings, [key]: !settings[key] },
    });
  }
  result.push({ name: 'Base final', style: { ...settings } });
  return result;
}
