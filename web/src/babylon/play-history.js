const stillJitter = 0.42;

// Called once per presented view. Discard history on teleports, lens
// changes and abrupt pans without perturbing the simulation camera.
export function historySample(previous, eye, aim, fov, height = 540) {
  const dir = aim.map((v, i) => v - eye[i]);
  const len = Math.hypot(...dir) || 1;
  const axis = dir.map((v) => v / len);
  const distance = previous ? Math.hypot(...eye.map((v, i) => v - previous.eye[i])) : Infinity;
  const turn = previous ? Math.hypot(...axis.map((v, i) => v - previous.axis[i])) : Infinity;
  const cut = !previous || distance > 3 || turn > 0.27 || Math.abs(previous.fov - fov) > 0.075;
  const factor = cut ? 1 : 0.16 + 0.14 * Math.min(1, distance) + 0.18 * Math.min(1, turn * 16);
  // Motion already shifts the sampling grid. Estimate the screen-space
  // displacement at a street subject 10 m away. Avoid adding a second
  // visible oscillation to slow pans. Ease back to still sampling over
  // several frames, even when the driver stops abruptly.
  const travel = ((turn + distance / 10) * height) / (2 * Math.tan(fov / 2));
  const amount = Math.min(1, travel / 1.2);
  const desired = stillJitter - 0.28 * amount * amount * (3 - 2 * amount);
  const jitter = cut ? stillJitter : Math.min(desired, previous.jitter + 0.035);
  return { eye: [...eye], axis, fov, cut, factor, jitter };
}

// Reuse the neighbourhood Babylon already reads for the history clamp.
// A continuous stroke usually has at least two supporting neighbours.
// Limit isolated highlights before bloom, preserving supported strokes.
export function resolveMotion(name, stage, code, reconstruct = false) {
  if (name !== 'TAA' || stage !== 'fragment') return code;
  const output = 'fragmentOutputs.color= mix(h,c,uniforms.factor);';
  const tap = 'let c=textureLoad(textureSampler,pos+vec2i(x,y),0);';
  const clip = 'h=clamp(h,cmin,cmax);';
  if (
    !code.includes(clip) ||
    !code.includes(output) ||
    !code.includes(tap) ||
    !code.includes('var cmin=vec4f(1);')
  )
    return code;
  return code
    .replace(
      'var cmin=vec4f(1);',
      (reconstruct ? 'var squares=vec3f(0.);' : '') +
        'var nearbyPeak=0.0;var support=0.0;var sumRGB=vec3f(0.);var cmin=vec4f(65504.0);'
    )
    .replace(
      tap,
      `
      let pixel = clamp(pos+vec2i(x,y),vec2i(0),vec2i(textureDimensions(textureSampler,0))-vec2i(1));
      let c=textureLoad(textureSampler,pixel,0);
      sumRGB+=c.rgb;
      ${reconstruct ? 'squares+=c.rgb*c.rgb;' : ''}
      let peak=select(max(c.r,max(c.g,c.b)),0.0,x==0 && y==0);
      support=max(support,min(nearbyPeak,peak));
      nearbyPeak=max(nearbyPeak,peak);`
    )
    .replace(clip, 'let prior=h.rgb;' + clip)
    .replace(
      output,
      `
#if defined(TAA_CLAMP_HISTORY) && defined(TAA_REPROJECT_HISTORY)
      let limit=support*1.35+0.045+0.12*min(nearbyPeak,1.);
      let current=c.rgb*min(1.0,limit/max(0.001,max(c.r,max(c.g,c.b))));
      let capped=h.rgb*min(1.0,limit/max(0.001,max(h.r,max(h.g,h.b))));
      ${
        reconstruct
          ? `
      // A lone bright or dark sample should not keep a trail alive across
      // the full min/max interval. Retain supported edges and thin lines.
      let mean=sumRGB/9.;
      let sigma=sqrt(max(vec3f(0.),squares/9.-mean*mean));
      let historyRadius=1.35*sigma+vec3f(0.003);
      let history=clamp(capped,min(mean-historyRadius,current),max(mean+historyRadius,current));`
          : 'let history=capped;'
      }
      let travel=length(v.xy*vec2f(textureDimensions(textureSampler,0)));
      let uv=input.vUV+v.xy;
      let border=0.5/vec2f(textureDimensions(textureSampler,0));
      let outside=any(uv<border) || any(uv>vec2f(1.0)-border);
      let delta=abs(current-history);
      let changed=max(delta.r,max(delta.g,delta.b));
      // Camera speed alone cannot distinguish a new surface from a thin
      // edge crossing a sample. Check the reprojected colour BEFORE it is
      // clamped. Only trust history that the current neighbourhood supports.
      let missed=abs(prior-h.rgb);
      let rejected=smoothstep(0.008,0.09,max(missed.r,max(missed.g,missed.b)));
      let span=cmax.rgb-cmin.rgb;
      let edge=smoothstep(0.025,0.18,max(span.r,max(span.g,span.b)));
      let moving=smoothstep(1.0,10.0,travel);
      let reactive=smoothstep(0.08,0.65,changed)*moving;
      let blend=uniforms.factor*mix(0.38,1.,smoothstep(2.,6.,travel));
      // A mismatch falls back to the clamped resolve. Jumping straight
      // to the new pixel would reintroduce sparkle at disocclusions.
      let stable=edge*(1.-rejected)*smoothstep(0.5,4.,travel);
      let base=mix(blend,1.0,0.46*reactive);
      let response=mix(base,min(base,0.175+0.07*reactive),stable);
      ${
        reconstruct
          ? `
      // Refresh low-contrast motion before it is smeared across frames.
      // Keep the old response on thin, high-contrast contours and at rest.
      // Midtone road grain and masonry lose contrast when previous
      // samples dominate. Refresh them early but leave strong edges alone.
      let localSpan=max(span.r,max(span.g,span.b));
      let movingDetail=smoothstep(0.12,1.8,travel)*(1.-smoothstep(0.055,0.18,localSpan));
      let refresh=mix(response,max(response,0.56),movingDetail);`
          : 'let refresh=response;'
      }
      let weight=select(refresh,1.0,outside || uniforms.factor>=1.);
      // Bilinear history resampling softens a moving edge. Restore only
      // the contrast lost to additional accumulation, without exceeding the
      // neighbourhood or the cap on isolated highlights. No gain on cuts.
      let resolved=mix(history,current,weight);
      let gain=min(0.13,0.62*max(0.,base-weight));
      let detail=clamp(resolved-sumRGB/9.,vec3f(-0.24),vec3f(0.24));
      let bounded=clamp(resolved+gain*detail,min(cmin.rgb,resolved),min(cmax.rgb,vec3f(limit)));
      fragmentOutputs.color=vec4f(bounded,c.a);
#else
      ${output}
#endif
`
    );
}

// Babylon reads this per-camera offset into the WebGPU scene uniform.
// Keep the eight sample positions but narrow the footprint on thin trim.
// Never alter the shared zero vector or camera matrices used by velocity,
// shadow maps, mirrors, picking or the simulation.
export function limitJitter(scene, camera, amplitude = () => undefined) {
  const read = scene._getTaaJitter;
  if (typeof read !== 'function') return;
  const offset = { x: 0, y: 0 };
  scene._getTaaJitter = function (view) {
    const raw = read.call(this, view);
    if (view !== camera) return raw;
    const scale = amplitude() ?? stillJitter;
    offset.x = raw.x * scale;
    offset.y = raw.y * scale;
    return offset;
  };
  scene.onDisposeObservable.addOnce(() => {
    scene._getTaaJitter = read;
  });
}

// A fractional reprojection repeatedly blurs fine strokes in the old frame.
// Use a normalized five-tap Catmull-Rom cross in motion only. The existing
// current-frame neighbourhood and glint limits still bound the result.
export function detailMotion(name, stage, code, reconstruct = false) {
  const resolved = resolveMotion(name, stage, code, reconstruct);
  const read = 'var h=textureSample(historySampler,historySamplerSampler,input.vUV+v.xy);';
  if (resolved === code || !resolved.includes(read)) return resolved;
  return resolved.replace(
    read,
    `
      let sizePx=vec2f(textureDimensions(historySampler,0));
      let oldUV=input.vUV+v.xy;
      let oldPx=oldUV*sizePx-vec2f(0.5);
      let velocityPx=length(v.xy*sizePx);
      var h=textureSampleLevel(historySampler,historySamplerSampler,oldUV,0.);
      if (velocityPx>0.1 && uniforms.factor<1. && all(oldPx>=vec2f(1.)) && all(oldPx<sizePx-vec2f(2.))) {
        let f=fract(oldPx);
        let inv=vec2f(1.)-f;
        let left=-0.5*f*inv*inv;
        let right=-0.5*inv*f*f;
        let middle=vec2f(1.)-left-right;
        let offset=f*(0.5+f*(2.-1.5*f))/middle;
        let origin=floor(oldPx)+vec2f(0.5);
        let center=(origin+offset)/sizePx;
        let lo=(origin-vec2f(1.))/sizePx;
        let hi=(origin+vec2f(2.))/sizePx;
        let row=left.x*textureSampleLevel(historySampler,historySamplerSampler,vec2f(lo.x,center.y),0.)
             +right.x*textureSampleLevel(historySampler,historySamplerSampler,vec2f(hi.x,center.y),0.);
        let col=left.y*textureSampleLevel(historySampler,historySamplerSampler,vec2f(center.x,lo.y),0.)
             +right.y*textureSampleLevel(historySampler,historySamplerSampler,vec2f(center.x,hi.y),0.);
        let core=textureSampleLevel(historySampler,historySamplerSampler,center,0.);
        let norm=middle.x+middle.y-middle.x*middle.y;
        let filtered=(core*middle.x*middle.y+row*middle.y+col*middle.x)/norm;
        h=mix(h,filtered,0.85*smoothstep(0.1,0.8,velocityPx));
      }`
  );
}
