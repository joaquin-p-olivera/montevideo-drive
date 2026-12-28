const stillJitter = 0.42;

// Called once per presented view. Discard history on teleports, lens
// changes and abrupt pans without perturbing the simulation camera.
export function historySample(previous, eye, aim, fov, height = 540, stable = false) {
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
  // Let camera translation provide the subpixel phases during a pan.
  // A second offset across a narrow grille makes the bright slats pulse.
  const desired = stillJitter - (stable ? 0.4 : 0.28) * amount * amount * (3 - 2 * amount);
  const jitter = cut ? stillJitter : Math.min(desired, previous.jitter + 0.035);
  return { eye: [...eye], axis, fov, cut, factor, jitter };
}

// Reuse the neighbourhood Babylon already reads for the history clamp.
// A continuous stroke usually has at least two supporting neighbours.
// Limit isolated highlights before bloom, preserving supported strokes.
export function resolveMotion(name, stage, code) {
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
      'var nearbyPeak=0.0;var support=0.0;var sumRGB=vec3f(0.);var cmin=vec4f(65504.0);'
    )
    .replace(
      tap,
      `
      let pixel = clamp(pos+vec2i(x,y),vec2i(0),vec2i(textureDimensions(textureSampler,0))-vec2i(1));
      let c=textureLoad(textureSampler,pixel,0);
      sumRGB+=c.rgb;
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
      let history=h.rgb*min(1.0,limit/max(0.001,max(h.r,max(h.g,h.b))));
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
      let weight=select(response,1.0,outside || uniforms.factor>=1.);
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

// A bilinear lookup erases edge contrast every time history moves by a
// fraction of a pixel. Combine the middle two Catmull-Rom weights along
// each axis and omit the four low-weight corners. Normalize the five taps
// and keep the same neighbourhood and disocclusion tests as regular Play.
export function resolveCubic(name, stage, code) {
  const original = 'var h=textureSample(historySampler,historySamplerSampler,input.vUV+v.xy);';
  const base = resolveMotion(name, stage, code);
  if (base === code || !base.includes(original)) return base;
  return base.replace(
    original,
    `
    let size = vec2f(textureDimensions(historySampler,0));
    let texel = 1./size;
    let priorPixel = (input.vUV + v.xy)*size;
    let origin = floor(priorPixel-0.5)+0.5;
    let f = priorPixel-origin;
    let a = -0.5*f*(1.-f)*(1.-f);
    let d = -0.5*f*f*(1.-f);
    let mid = 1.-a-d;
    let c2 = f*(0.5+f*(2.-1.5*f));
    let center = (origin+c2/mid)*texel;
    let lo = (origin-1.)*texel;
    let hi = (origin+2.)*texel;
    let w = vec4f(a.x*mid.y,d.x*mid.y,a.y*mid.x,d.y*mid.x);
    let h0 = textureSampleLevel(historySampler,historySamplerSampler,center,0.);
    let hx0 = textureSampleLevel(historySampler,historySamplerSampler,vec2f(lo.x,center.y),0.);
    let hx1 = textureSampleLevel(historySampler,historySamplerSampler,vec2f(hi.x,center.y),0.);
    let hy0 = textureSampleLevel(historySampler,historySamplerSampler,vec2f(center.x,lo.y),0.);
    let hy1 = textureSampleLevel(historySampler,historySamplerSampler,vec2f(center.x,hi.y),0.);
    let interp = (h0*mid.x*mid.y + hx0*w.x + hx1*w.y + hy0*w.z + hy1*w.w)
      / (mid.x*mid.y + dot(w,vec4f(1.)));
    // Limit ringing around a bright detail, before the current-frame clamp.
    var h = clamp(interp,0.78*h0,1.18*h0+0.008);
  `
  );
}

// Keep the cubic pass for low-contrast detail. On thin high-contrast
// strokes its negative lobes can amplify a one-frame highlight. Use the
// same five taps to measure the local range and damp that correction.
// Reject a bright outlier only if the reprojected history is still valid.
export function resolveStable(name, stage, code) {
  const cubic = resolveCubic(name, stage, code);
  const filter = 'var h = clamp(interp,0.78*h0,1.18*h0+0.008);';
  const weight = 'let weight=select(response,1.0,outside || uniforms.factor>=1.);';
  if (!cubic.includes(filter) || !cubic.includes(weight)) return cubic;
  return cubic
    .replace(
      filter,
      `
    let low = min(h0,min(min(hx0,hx1),min(hy0,hy1)));
    let high = max(h0,max(max(hx0,hx1),max(hy0,hy1)));
    let swing = dot((high-low).rgb,vec3f(0.2126,0.7152,0.0722));
    let ridge = smoothstep(0.04,0.31,swing);
    var h = mix(h0,clamp(interp,max(low,0.78*h0),min(high,1.18*h0+0.008)),1.-0.75*ridge);
    `
    )
    .replace(
      weight,
      `
      let transient = ridge*(1.-rejected)*smoothstep(0.02,0.16,changed);
      let weight=select(response*(1.-0.48*transient),1.0,outside || uniforms.factor>=1.);
    `
    );
}
