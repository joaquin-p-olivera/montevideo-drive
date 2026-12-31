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
      'var rgbyM: vec4f=textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV,0.0);',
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
      // Babylon has rotated N/S onto the normal of the chosen span.
      // Compare its slope with the parallel slopes one pixel either side.
      let mid=select(lumaWE,lumaNS,horzSpan)*0.5;
      let along=select(lumaNS,lumaWE,horzSpan)*0.5;
      let sides=select(lumaNESE-lumaNWSW,lumaSWSE-lumaNWNE,horzSpan)*0.5;
      let slope=lumaS-lumaN;
      let agreement=smoothstep(0.04,0.60,slope*sides*subpixRcpRange*subpixRcpRange);
      // Across a straight edge the integrated coverage of three adjacent
      // scanlines is linear. Correct the middle scanline's area, limiting
      // the shift to a fraction of a pixel. This filters RGB together
      // instead of leaving a staircase in the chroma of a painted curb.
      let mass=2.*mid+lumaM;
      let delta=(lumaNESE+lumaNWSW+2.*along-2.*mass)/3.;
      let side=select(-1.,1.,delta*slope>0.);
      let neighbor=select(lumaN,lumaS,side>0.);
      let shift=side*clamp(abs(delta)/max(0.25*range,abs(neighbor-lumaM)),0.,0.38);
      let axis=select(vec2f(uniforms.texelSize.x,0.),vec2f(0.,uniforms.texelSize.y),horzSpan);
      let spanUV=mix(posM,input.vUV+axis*shift,agreement);
      let resolved=textureSampleLevel(textureSampler,textureSamplerSampler,spanUV,0.0);
      let value=FxaaLuma(resolved);
      // A ridge has neighbours on the same side of the centre luminance.
      let peak=max(0.,abs(lumaM-mid)-0.5*abs(slope));
      let ridge=smoothstep(0.06,0.30,peak);
      let edge=mix(value,along,0.15*(1.-agreement));
      let filtered=mix(lumaM,mid,0.23);
      let edgeLuma=clamp(mix(edge,filtered,ridge),rangeMin,rangeMax);
      let confidence=smoothstep(rangeMaxClamped,1.6*rangeMaxClamped,range);
      let boundedLuma=mix(lumaM,edgeLuma,confidence);
      fragmentOutputs.color=vec4f(clamp(resolved.rgb+vec3f(boundedLuma-value),vec3f(0.),vec3f(1.)),resolved.a);`
    );
}

// Recover contrast in the final image, never in the history fed back to TAA.
// The axial taps are already available before FXAA's early exit. A one-pixel
// ridge is a local extremum, so it has no room to grow in that direction.
export function crispEdges(name, stage, code) {
  const result = temporalEdges(name, stage, code);
  const threshold = 'var rangeMaxClamped: f32=';
  const early = 'fragmentOutputs.color=rgbyM;return fragmentOutputs;';
  const resolve = 'let boundedLuma=mix(lumaM,edgeLuma,confidence);';
  if (![threshold, early, resolve].every((s) => result.includes(s))) return result;
  return (
    result
      .replace(
        threshold,
        `
      let localMean=(lumaW+lumaE+lumaN+lumaS)*0.25;
      let detailGain=0.84*smoothstep(0.008,0.045,range)*(1.-0.8*smoothstep(0.18,0.52,range));
      let detailLimit=min(0.036,0.18*range);
      let detailDelta=clamp((lumaM-localMean)*detailGain,-detailLimit,detailLimit);
      let correction=clamp(detailDelta,rangeMin-lumaM,rangeMax-lumaM);
      ` + threshold
      )
      .replace(
        early,
        'fragmentOutputs.color=vec4f(clamp(rgbyM.rgb+vec3f(correction),vec3f(0.),vec3f(1.)),rgbyM.a);return fragmentOutputs;'
      )
      // Both branches of Babylon’s MALI conditional contain a resolve.
      .replaceAll(
        resolve,
        `
      // Resolve broad, soft transitions only after the low-contrast exit.
      // Keep a tight clamp around the original samples to avoid a light rim.
      let dx=vec2f(1.65*uniforms.texelSize.x,0.);
      let dy=vec2f(0.,1.65*uniforms.texelSize.y);
      let wide=0.25*FxaaLuma(
        textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV+dx,0.)+
        textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV-dx,0.)+
        textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV+dy,0.)+
        textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV-dy,0.));
      let amount=0.98*(1.-smoothstep(0.18,0.5,range)*0.85);
      let recovery=clamp((lumaM-wide)*amount,-0.045,0.045);
      let original=mix(lumaM,edgeLuma,confidence);
      let boundedLuma=clamp(original+mix(correction,recovery,confidence)*(1.-ridge*confidence),rangeMin,rangeMax);`
      )
  );
}

// Four coverage samples have already integrated the silhouette. A second
// search for FXAA endpoints can pick a different side on successive frames.
// Smooth along shallow edges, never across them. Keep the display correction
// outside TAA history and inside the observed colour range.
export function coverageEdges(name, stage, code, displayEdges = false) {
  const start = code.indexOf('var posM: vec2f;');
  if (
    name !== 'fxaa' ||
    stage !== 'fragment' ||
    start < 0 ||
    !code.includes('fn FxaaLuma(') ||
    !code.includes('textureSamplerSampler,input.vUV,0.0)') ||
    !code.includes('uniform texelSize: vec2f;') ||
    !code.includes('input.sampleCoordSE')
  )
    return crispEdges(name, stage, code);
  // The display resolve recovers contrast on the finer grid. Avoid
  // amplifying small phase changes here. Two bilinear reads cover the
  // next four neighbours along a continuous shallow stroke.
  const reach = displayEdges ? '2.5' : '2.';
  return (
    code.slice(0, start) +
    `
    let center=textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV,0.);
    let north=textureSampleLevel(textureSampler,textureSamplerSampler,input.sampleCoordN,0.);
    let south=textureSampleLevel(textureSampler,textureSamplerSampler,input.sampleCoordS,0.);
    let west=textureSampleLevel(textureSampler,textureSamplerSampler,input.sampleCoordW,0.);
    let east=textureSampleLevel(textureSampler,textureSamplerSampler,input.sampleCoordE,0.);
    let low=min(center,min(min(west,east),min(north,south)));
    let high=max(center,max(max(west,east),max(north,south)));
    let contrast=FxaaLuma(high-low);
    if (contrast<0.006) {fragmentOutputs.color=center;return fragmentOutputs;}
    let luma=FxaaLuma(center);
    let gx=FxaaLuma(east-west);
    let gy=FxaaLuma(south-north);
    let horizontal=abs(gy)>abs(gx);
    let axis=select(vec2f(0.,uniforms.texelSize.y),vec2f(uniforms.texelSize.x,0.),horizontal);
    let along=select(north+south,west+east,horizontal)*0.5;
    let nearGradient=max(abs(gx),abs(gy));
    let crossGradient=min(abs(gx),abs(gy));
    let strength=smoothstep(0.40,0.92,nearGradient/contrast);
    let shallow=1.-smoothstep(0.17,0.75,crossGradient/contrast);
    let previous=textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV-${reach}*axis,0.);
    let next=textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV+${reach}*axis,0.);
    let tangentMean=${displayEdges ? '0.22' : '0.30'}*center+0.50*along+${displayEdges ? '0.14' : '0.10'}*(previous+next);
    let span=abs(FxaaLuma(previous-next))/contrast;
    let edgeTrust=(0.25+0.75*smoothstep(0.09,0.34,contrast))*strength*shallow*(1.-smoothstep(${displayEdges ? '0.56,1.5' : '0.45,1.2'},span));
    let stroke=mix(center,clamp(tangentMean,low,high),edgeTrust);
    let mean=0.25*FxaaLuma(north+south+west+east);
    // Restore contrast only where opposite samples describe a supported
    // slope. A one-pixel peak or a flat surface gets no extra gain.
    let support=smoothstep(0.22,0.78,nearGradient/contrast);
    let midtones=smoothstep(0.012,0.07,contrast)*(1.-smoothstep(0.18,0.4,contrast));
    let lift=support*midtones;
    let gain=(1.52+0.72*lift)*(1.-0.91*smoothstep(0.16,0.44,contrast))*(1.-edgeTrust);
    let bound=min(0.050,(0.24+0.08*lift)*contrast);
    // Restore a little slope across resolved edges, using the smoothed
    // value so isolated changes in the original center stay suppressed.
    let slope=${displayEdges ? '0.06' : '0.27'}*(FxaaLuma(stroke)-0.5*FxaaLuma(high+low));
    let correction=clamp((luma-mean)*gain+slope*edgeTrust*(1.+lift),-bound,bound);
    let corrected=clamp(stroke.rgb+vec3f(correction),low.rgb,high.rgb);
    fragmentOutputs.color=vec4f(corrected,center.a);
  }`
  );
}
