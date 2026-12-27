// The stock minimum of 0.0833 skips most of the shaded rail. Keep
// Babylon's original span search and avoid changing unrelated passes.
export function traceEdges(name, stage, code) {
  if (name !== 'fxaa' || stage !== 'fragment') return code;
  return code
    .replace(/(fxaaQualityEdgeThreshold(?:: f32)?=)0\.166;/, (_, prefix) => prefix + '0.105;')
    .replace(/(fxaaQualityEdgeThresholdMin(?:: f32)?=)0\.0833;/, (_, prefix) => prefix + '0.022;');
}
