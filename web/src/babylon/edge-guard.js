// The stock minimum of 0.0833 skips most of the shaded rail. Keep
// Babylon's original span search and avoid changing unrelated passes.
export function traceEdges(name, stage, code) {
  if (name !== 'fxaa' || stage !== 'fragment') return code;
  return code
    .replace(/(fxaaQualityEdgeThreshold(?:: f32)?=)0\.166;/, (_, prefix) => prefix + '0.105;')
    .replace(/(fxaaQualityEdgeThresholdMin(?:: f32)?=)0\.0833;/, (_, prefix) => prefix + '0.022;');
}

// TAA has already integrated subpixel coverage. Avoid a second strong
// subpixel blur, and recover edge contrast using FXAA's existing luma
// samples. Bound the result to the local range so it cannot add a halo.
export function temporalEdges(name, stage, code) {
  const spatial = traceEdges(name, stage, code);
  if (name !== 'fxaa' || stage !== 'fragment') return spatial;
  const write = 'fragmentOutputs.color=textureSampleLevel(textureSampler,textureSamplerSampler,posM,0.0);';
  if (!spatial.includes(write) || !spatial.includes('var lumaNS: f32=')) return spatial;
  // A one-pixel stripe can reverse the FXAA span search on every frame.
  // Cap its displacement, then use the symmetric pair across the span
  // when the centre is a local extremum (grilles, wires and shutters).
  return spatial
    .replace('max(pixelOffsetGood,subpixH)', 'max(0.42*pixelOffsetGood,subpixH)')
    .replace('fxaaQualitySubpix: f32=1.0;', 'fxaaQualitySubpix: f32=0.36;')
    .replaceAll(
      write,
      `
      let resolved=textureSampleLevel(textureSampler,textureSamplerSampler,posM,0.0);
      let value=FxaaLuma(resolved);
      let correction=clamp((value-0.25*(lumaNS+lumaWE))*0.40,-0.035,0.035);
      let mid=select(lumaWE,lumaNS,horzSpan)*0.5;
      let ridge=smoothstep(0.09,0.32,abs(lumaM-mid));
      let filtered=mix(lumaM,mid,0.235);
      let boundedLuma=clamp(mix(value+correction,filtered,ridge),rangeMin,rangeMax);
      fragmentOutputs.color=vec4f(clamp(resolved.rgb+vec3f(boundedLuma-value),vec3f(0.),vec3f(1.)),resolved.a);`
    );
}
