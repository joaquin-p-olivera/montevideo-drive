// Called once per presented view. Discard history on teleports, lens
// changes and abrupt pans without perturbing the simulation camera.
export function historySample(previous, eye, aim, fov) {
  const dir = aim.map((v, i) => v - eye[i]);
  const len = Math.hypot(...dir) || 1;
  const axis = dir.map((v) => v / len);
  const distance = previous ? Math.hypot(...eye.map((v, i) => v - previous.eye[i])) : Infinity;
  const turn = previous ? Math.hypot(...axis.map((v, i) => v - previous.axis[i])) : Infinity;
  const cut = !previous || distance > 3 || turn > 0.27 || Math.abs(previous.fov - fov) > 0.075;
  const factor = cut ? 1 : 0.16 + 0.14 * Math.min(1, distance) + 0.18 * Math.min(1, turn * 16);
  return { eye: [...eye], axis, fov, cut, factor };
}

// Reuse the neighbourhood Babylon already reads for the history clamp.
// A continuous stroke usually has at least two supporting neighbours.
// Limit isolated highlights before bloom, preserving supported strokes.
export function resolveMotion(name, stage, code) {
  if (name !== 'TAA' || stage !== 'fragment') return code;
  const output = 'fragmentOutputs.color= mix(h,c,uniforms.factor);';
  const tap = 'let c=textureLoad(textureSampler,pos+vec2i(x,y),0);';
  if (!code.includes(output) || !code.includes(tap) || !code.includes('var cmin=vec4f(1);')) return code;
  return code
    .replace('var cmin=vec4f(1);', 'var nearbyPeak=0.0;var support=0.0;var cmin=vec4f(65504.0);')
    .replace(
      tap,
      `
      let pixel = clamp(pos+vec2i(x,y),vec2i(0),vec2i(textureDimensions(textureSampler,0))-vec2i(1));
      let c=textureLoad(textureSampler,pixel,0);
      let peak=select(max(c.r,max(c.g,c.b)),0.0,x==0 && y==0);
      support=max(support,min(nearbyPeak,peak));
      nearbyPeak=max(nearbyPeak,peak);`
    )
    .replace(
      output,
      `
#if defined(TAA_CLAMP_HISTORY) && defined(TAA_REPROJECT_HISTORY)
      let limit=support*1.35+0.045+0.12*min(nearbyPeak,1.);
      let current=c.rgb*min(1.0,limit/max(0.001,max(c.r,max(c.g,c.b))));
      let history=h.rgb*min(1.0,limit/max(0.001,max(h.r,max(h.g,h.b))));
      let travel=length(v.xy*vec2f(textureDimensions(textureSampler,0)));
      let uv=input.vUV+v.xy;
      let outside=any(uv<vec2f(0.0)) || any(uv>vec2f(1.0));
      let delta=abs(current-history);
      let changed=max(delta.r,max(delta.g,delta.b));
      let reactive=smoothstep(0.08,0.65,changed)*smoothstep(1.0,10.0,travel);
      // Accumulate slow edges longer, keeping the normal response during
      // turns. A cut must use the new frame even for zero velocity.
      let blend=uniforms.factor*mix(0.38,1.,smoothstep(2.,6.,travel));
      let weight=select(mix(blend,1.0,0.46*reactive),1.0,outside || uniforms.factor>=1.);
      fragmentOutputs.color=vec4f(mix(history,current,weight),c.a);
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
export function limitJitter(scene, camera) {
  const read = scene._getTaaJitter;
  if (typeof read !== 'function') return;
  const offset = { x: 0, y: 0 };
  scene._getTaaJitter = function (view) {
    const raw = read.call(this, view);
    if (view !== camera) return raw;
    offset.x = raw.x * 0.42;
    offset.y = raw.y * 0.42;
    return offset;
  };
  scene.onDisposeObservable.addOnce(() => {
    scene._getTaaJitter = read;
  });
}
