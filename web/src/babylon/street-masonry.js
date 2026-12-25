// Preserve the three district channels and store the full native CC0
// aggregate scan in alpha. The mask is linear data, never blended opacity.
export function masonryField(wash, photo, size) {
  const scale = size / 256;
  const packed = new Uint8Array(size * size * 4);
  let mean = 0;
  for (let i = 0; i < photo.length; i += 4) mean += photo[i];
  mean /= size * size;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / scale - 0.5,
      iy = Math.floor(v),
      tv = v - iy;
    const row = (iy & 255) * 256,
      next = ((iy + 1) & 255) * 256;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / scale - 0.5,
        ix = Math.floor(u),
        tu = u - ix;
      const left = ix & 255,
        right = (ix + 1) & 255,
        p = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const low = wash[4 * (row + left) + c] * (1 - tu) + wash[4 * (row + right) + c] * tu;
        const high = wash[4 * (next + left) + c] * (1 - tu) + wash[4 * (next + right) + c] * tu;
        packed[p + c] = Math.round(low + (high - low) * tv);
      }
      packed[p + 3] = Math.min(255, Math.max(0, 128 + 2.3 * (photo[p] - mean)));
    }
  }
  return packed;
}

export async function aggregatePixels() {
  const image = new Image();
  image.src = './textures/gravel_concrete_diff_1k.jpg';
  await image.decode();
  const size = image.naturalWidth;
  if (size !== 1024 || image.naturalHeight !== size) throw new Error('Expected the 1024px aggregate scan');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, size, size).data;
  canvas.width = 0;
  return pixels;
}

export const weatheredMasonry = `
 // Stains follow the vertical runoff field. Vary the extent of the
 // salt band with pore density rather than tracing a level stripe.
 let renderUV: vec2f =vec2f(lateral,fragmentInputs.vPositionW.y);
 let pores: f32 =textureSample(roadContact,roadContactSampler,renderUV/2.1).a-.5;
 let scaleLoss: f32 =textureSample(roadContact,roadContactSampler,renderUV.yx/vec2f(6.9,4.7)).a-.5;
 let wetBase: f32 =1.-smoothstep(.04,.82+wash.r*.65,elevation+.31*scaleLoss);
 let streaks: f32 =smoothstep(.54,.88,wash.g+.22*scaleLoss)*smoothstep(.33,.71,wash.r);
 let crust: f32 =clamp(.39*pores+.46*scaleLoss-.29*streaks-.17*wetBase,-.46,.21);
 grime*=1.+faceWeight*crust;
 finalDiffuse*=mix(vec3f(1.),vec3f(.92,.855,.74),faceWeight*max(streaks,wetBase));
`;

// The stone and concrete scans are packed together. Sample the mineral
// wash at a second scale so adjacent storeys do not repeat in lockstep.
export const facadePatina = `
 let patinaUV: vec2f =renderUV*vec2f(.038,.051)+vec2f(.13,.39);
 let patina: vec4f =textureSample(roadContact,roadContactSampler,patinaUV);
 let erosion: f32 =smoothstep(.26,.72,patina.r+.38*(patina.a-.5)+.24*scaleLoss);
 let faceArea: f32 =(1.-smoothstep(.35,.78,abs(geometricNormalW.y)))*(1.-smoothstep(68.,157.,length(scene.vEyePosition.xyz-fragmentInputs.vPositionW)));
 let runnels: f32 =smoothstep(.46,.75,wash.g+.26*pores)*erosion;
 let renderTint: vec3f =mix(vec3f(1.),mix(vec3f(1.04,1.01,.965),vec3f(.66,.65,.62),erosion),faceArea);
 finalDiffuse*=renderTint;
 #ifdef REFLECTION
 finalIrradiance*=renderTint;
 #endif
 grime*=1.-.29*faceArea*runnels;
`;

// Forward differences in physical metres. Suppress subpixel detail before
// the distant walls transition to the simpler district representation.
export const mineralRelief = `
 let wallAxis: vec3f =select(vec3f(0.,0.,1.),vec3f(1.,0.,0.),abs(geometricNormalW.z)>abs(geometricNormalW.x));
 let wallCoord: vec2f =vec2f(dot(fragmentInputs.vPositionW,wallAxis),fragmentInputs.vPositionW.y)/2.1;
 let centreHeight: f32 =textureSample(roadContact,roadContactSampler,wallCoord).a;
 let sideHeight: f32 =textureSample(roadContact,roadContactSampler,wallCoord+vec2f(.004,0.)).a;
 let topHeight: f32 =textureSample(roadContact,roadContactSampler,wallCoord+vec2f(0.,.004)).a;
 let wallGradient: vec3f =wallAxis*(sideHeight-centreHeight)+vec3f(0.,topHeight-centreHeight,0.);
 let reliefGain: f32 =.42*(1.-smoothstep(7.,26.,length(scene.vEyePosition.xyz-fragmentInputs.vPositionW)))*(1.-abs(geometricNormalW.y));
 normalW=normalize(normalW-reliefGain*(wallGradient-geometricNormalW*dot(wallGradient,geometricNormalW)));
`;
