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
  // Guard both Babylon variable names and the rotation used to select
  // the two samples across a span. Leave the spatial path intact if it changes.
  if (
    ![
      write,
      'var lumaNS: f32=',
      'var lumaWE: f32=',
      'var subpixRcpRange: f32=',
      'lumaN=lumaW;',
      'lumaS=lumaE;',
      'var lumaNESE: f32=',
      'var lumaSWSE: f32=',
      'var lumaNWNE: f32=',
      'var lumaNWSW: f32=',
      'var rangeMaxClamped: f32=',
    ].every((part) => spatial.includes(part))
  )
    return spatial;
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
      // Babylon has rotated N/S onto the normal of the chosen span.
      // Compare its slope with the parallel slopes one pixel either side.
      let mid=select(lumaWE,lumaNS,horzSpan)*0.5;
      let along=select(lumaNS,lumaWE,horzSpan)*0.5;
      let sides=select(lumaNESE-lumaNWSW,lumaSWSE-lumaNWNE,horzSpan)*0.5;
      let slope=lumaS-lumaN;
      let agreement=smoothstep(0.04,0.60,slope*sides*subpixRcpRange*subpixRcpRange);
      // Sharpen across a supported edge, smoothing small steps along it.
      // A ridge has neighbours on the same side of the centre luminance.
      let peak=max(0.,abs(lumaM-mid)-0.5*abs(slope));
      let ridge=smoothstep(0.06,0.30,peak);
      let correction=clamp((value-mid)*0.38,-0.037,0.037);
      let edge=value+correction*agreement+(along-value)*0.15;
      let filtered=mix(lumaM,mid,0.23);
      let edgeLuma=clamp(mix(edge,filtered,ridge),rangeMin,rangeMax);
      let confidence=smoothstep(rangeMaxClamped,1.6*rangeMaxClamped,range);
      let boundedLuma=mix(lumaM,edgeLuma,confidence);
      fragmentOutputs.color=vec4f(clamp(resolved.rgb+vec3f(boundedLuma-value),vec3f(0.),vec3f(1.)),resolved.a);`
    );
}
