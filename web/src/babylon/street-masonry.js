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
