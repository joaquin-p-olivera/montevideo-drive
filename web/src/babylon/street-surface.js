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
