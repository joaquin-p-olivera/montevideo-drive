import { RawTexture, Texture } from '@babylonjs/core';

// Offset into the 2048 px GLB atlas, measured in source texels. The clear
// rear strip and the fluted front chamber have different aspect ratios.
const chambers = [
  [1330, 1881, 23, 59, 15, 0],
  [1587, 1904, 107, 30, 12, 12],
];

export function indicatorMask(scene) {
  const pixels = new Uint8Array(512 * 128 * 4);
  for (const [cx, cy, w, h, sx, sy] of chambers) {
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 512; x++) {
        const dx = 1025 + 2 * x - cx,
          dy = 1761 + 2 * y - cy;
        const edge = Math.max(Math.abs(dx / w), Math.abs(dy / h));
        if (edge >= 1) continue;
        const core = Math.exp(-4 * ((dx / w) ** 2 + (dy / h) ** 2));
        const ribs =
          0.82 + 0.18 * Math.cos((2 * Math.PI * dx) / sx) * (sy ? Math.cos((2 * Math.PI * dy) / sy) : 1);
        const i = (y * 512 + x) * 4;
        pixels[i] = 255 * ribs;
        pixels[i + 1] = (112 + 118 * core) * ribs;
        pixels[i + 2] = 12 + 55 * core;
        pixels[i + 3] = 255 * Math.min(1, (1 - edge) * 6) * (0.68 + 0.32 * core);
      }
  }
  const mask = RawTexture.CreateRGBATexture(
    pixels,
    512,
    128,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  mask.hasAlpha = true;
  mask.wrapU = mask.wrapV = Texture.CLAMP_ADDRESSMODE;
  return mask;
}

// Keep the baked UVs on the curved lens. Fog lights and third brake light
// use a separate white texel, outside both indicator chambers.
export function lensSurface(data, mesh, side, end) {
  const positions = mesh.getVerticesData('position'),
    uv = mesh.getVerticesData('uv'),
    indices = mesh.getIndices();
  data.uvs ??= [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    if (positions[3 * a + 2] * side <= 0 || uv[2 * a + 1] < 0.8) continue;
    for (let k = i; k < i + 3; k++) {
      const j = indices[k];
      data.indices.push(data.positions.length / 3);
      data.positions.push(
        positions[3 * j] + end * 0.003,
        positions[3 * j + 1],
        positions[3 * j + 2] + side * 0.002
      );
      data.uvs.push(2 * uv[2 * j] - 1, 8 * uv[2 * j + 1] - 6.875);
    }
  }
}
