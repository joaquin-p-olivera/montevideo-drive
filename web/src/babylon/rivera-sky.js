import { RGBE_ReadHeader, RGBE_ReadPixels } from '@babylonjs/core/Misc/HighDynamicRange/hdr.js';
import { assetBytes } from './asset-streams.js';
import { clouds } from './clouds.js';

// Extract a cloud field, not a background photograph. The bottom 17 degrees
// contain the sun, buildings and the horizon of the source location.
export function cloudField(hdr) {
  const info = RGBE_ReadHeader(hdr);
  const { width, height } = info;
  const pixels = RGBE_ReadPixels(hdr, info);
  const data = new Uint8Array(width * height * 4);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  for (let y = 0; y < height; y++) {
    const row = Math.min(Math.floor(height * 0.395), Math.round(y * 0.79));
    for (let x = 0; x < width; x++) {
      // Face the broken cloud bank towards the eastbound avenue.
      const longitude = (x + Math.round(width * 0.21)) % width;
      const src = 3 * (row * width + longitude);
      const r = pixels[src],
        g = pixels[src + 1],
        b = pixels[src + 2];
      const cloud = clamp(1.65 * (r / Math.max(0.01, b) - 0.48) + 0.12 * (g - 0.38));
      const depth = clamp(1.28 - 0.92 * g);
      const target = 4 * ((height - 1 - y) * width + x);
      data[target] = Math.round(255 * cloud);
      data[target + 1] = Math.round(255 * depth);
      data[target + 2] = Math.round(255 * cloud * (1 - depth));
      data[target + 3] = 255;
    }
  }
  return { width, height, data };
}

export async function riveraSky() {
  try {
    return cloudField(new Uint8Array(await assetBytes('./textures/rivera/blouberg_sunrise_2_1k.hdr')));
  } catch (error) {
    console.warn('Falling back to generated clouds', error);
    return clouds(true);
  }
}
