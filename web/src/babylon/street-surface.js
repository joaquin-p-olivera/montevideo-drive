// World-aligned small scale variation from the full municipal ortho.
// Use the magnitude of neutral local contrast only. Reject coloured
// pixels, deep shadows and bright objects before calculating the range.
// Do not project parked vehicles, trees or baked light onto the street.
export function pavementGrain(rgba, width, height, mask) {
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    const r = rgba[4 * i],
      g = rgba[4 * i + 1],
      b = rgba[4 * i + 2];
    if (g > 63 && g < 191 && Math.max(r, g, b) - Math.min(r, g, b) < 23) grey[i] = g;
  }
  // North is up in the IM image, south in the contact mask.
  for (let y = 2; y < height - 2; y++) {
    const row = (height - 1 - y) * width;
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      if (!grey[i] || !grey[i - 2] || !grey[i + 2] || !grey[i - 2 * width] || !grey[i + 2 * width]) continue;
      const mean = 0.25 * (grey[i - 2] + grey[i + 2] + grey[i - 2 * width] + grey[i + 2 * width]);
      const range = Math.abs(grey[i] - mean);
      // Fuse the residual into the existing contact field. Keep full
      // occlusion at walls and leave the tyre channel untouched.
      const j = 2 * (row + x);
      mask[j] += Math.round(Math.min(1, range / 21) * (255 - mask[j]) * 0.32);
    }
  }
}
export async function surveyPavement(mask) {
  const image = new Image();
  image.src = './assets/ortho.jpg';
  await image.decode();
  const { width, height, bytes } = mask;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  pavementGrain(ctx.getImageData(0, 0, width, height).data, width, height, bytes);
  canvas.width = 0;
}

// Use the measured curb direction, independent of road heading. Small
// joints, worn tops and a mineral lip stay fixed in survey coordinates.
export const kerbFinish = `
 let courseAxis: vec2f = select(vec2f(1.,.63),vec2f(.63,-1.),abs(geometricNormalW.x)>.65);
 let station: f32 =dot(localMetres,courseAxis)*.71;
 let joint: f32 =1.-smoothstep(.005,.024+fwidth(station),abs(fract(station)-.5));
 let stoneVariation: f32 =fract(52.982*fract(floor(station+.5)*.0671));
 let cement: f32 =1.-localFade*(.14*stoneVariation+.38*joint+.07*grit);
 finalDiffuse *= cement;
 #ifdef REFLECTION
 finalIrradiance *= cement;
 #endif
`;

// Approximate lost skylight under the pruned crowns, independent of the
// moving solar shadow. Work in the south-up contact field before upload.
export function canopyAccess(mask, size, trees) {
  const { width, height, bytes } = mask;
  const sx = width / size[0],
    sy = height / size[1];
  for (const [x, y, , h, r] of trees) {
    const radius = Math.min(6, r * 1.22);
    if (!(radius > 0 && h > 0)) continue;
    const u = width * 0.5 + x * sx - 0.5,
      v = height * 0.5 + y * sy - 0.5;
    const strength = Math.min(102, (230 * r) / h);
    for (let j = Math.max(0, Math.ceil(v - radius * sy)); j <= Math.min(height - 1, v + radius * sy); j++) {
      const dy = (j - v) / sy;
      for (let i = Math.max(0, Math.ceil(u - radius * sx)); i <= Math.min(width - 1, u + radius * sx); i++) {
        const dist = ((i - u) / sx) ** 2 + dy * dy;
        const f = Math.max(0, 1 - dist / (radius * radius));
        const index = 2 * (j * width + i);
        bytes[index] = Math.max(bytes[index], Math.round(strength * f * f));
      }
    }
  }
}

// Cool the diffuse sky term in narrow streets. A warm first bounce from
// the pavement reaches vertical surfaces, decaying over the first storey.
export const streetLight = `
 let sheltered: f32 =localFade*clamp(.64*enclosure+.51*contact+.23*ledge,0.,1.);
 let uplight: f32 =urbanGrid.z*(1.-abs(geometricNormalW.y))*(1.-smoothstep(.18,4.2,elevation))*(1.-cover);
 finalDiffuse*=1.-.13*sheltered;
 #ifdef REFLECTION
 finalIrradiance*=mix(vec3f(1.),vec3f(.69,.77,.88),sheltered)+vec3f(.26,.15,.06)*uplight;
 finalRadianceScaled*=1.-.27*sheltered;
 #endif
`;

// Interpolate irregular patches of different aggregate ages. Position
// the lattice in metres so the modulation spans multiple UV repeats.
export function pavementResponse(road, finish) {
  return `
 let bedWorld: vec2f =fragmentInputs.vPositionW.xz;
 let bedPoint: vec2f =vec2f(dot(bedWorld,vec2f(.825,-.565)),dot(bedWorld,vec2f(.565,.825)))*${road ? 'vec2f(.16,.29)' : 'vec2f(.47,.39)'};
 let bedCell: vec2f =floor(bedPoint);
 let bedMix: vec2f =smoothstep(vec2f(0.),vec2f(1.),fract(bedPoint));
 let bedValues: vec4f =fract(52.982*fract(vec4f(dot(bedCell,vec2f(.06711,.00584)))+vec4f(0.,.06711,.00584,.07295)));
 let bedAge: f32 =mix(mix(bedValues.x,bedValues.y,bedMix.x),mix(bedValues.z,bedValues.w,bedMix.x),bedMix.y);

 let bedTone: vec3f =mix(vec3f(.68,.71,.76),vec3f(1.19,1.13,1.05),bedAge);
 surfaceAlbedo*=bedTone;
 ${
   finish && (road || finish === 'sidewalk')
     ? `
 #ifdef ALBEDO
 // Keep small stone pores when the repair tile spans several metres.
 // Rotate the scan and use its mip chain instead of screen-space noise.
 let chipUV: vec2f = vec2f(dot(bedWorld, vec2f(.69,.32)),dot(bedWorld,vec2f(-.32,.69)));
 let stone: f32 = textureSample(albedoSampler,albedoSamplerSampler,chipUV).g;
 let pigment: f32 = clamp((stone-${finish === 'road' ? '.35' : road ? '.52' : '.355'})*${road ? '3.2' : '4.2'},-.44,.51);
 let chipWeight: f32 = 1.-smoothstep(.021,.16,length(fwidth(chipUV)));
 let bedTint: vec3f = ${road ? 'vec3f(.69,.719,.825)' : 'vec3f(1.02,1.04,1.12)'};
 surfaceAlbedo *= bedTint*(1.+pigment*chipWeight);
 #endif
 `
     : ''
 }
 `;
}
