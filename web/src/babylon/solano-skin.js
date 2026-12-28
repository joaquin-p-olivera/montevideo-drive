// A continuous metal skin. The corrugation and edge occlusion are sampled
// on the same grid, so the mip chain integrates whole ribs in the distance.
// Keep the measured 28 cm pitch and a separate, solid folded cap.
import { triangles } from './surface-data.js';

export function skin(from, end) {
  const periods = Math.round((end - from) / 0.28);
  const positions = [],
    uv = [],
    colors = [],
    indices = [],
    normals = [];
  // The outermost bend stands 52 mm above the sheet. The return at each
  // end terminates in a trough. Shared vertices avoid sub-pixel cracks.
  for (let i = 0; i <= periods * 4; i++) {
    const t = [0, 0.215, 0.345, 0.605][i % 4] + Math.floor(i / 4);
    const x = from + ((end - from) * t) / periods;
    const depth = i % 4 >= 2 ? 0.212 : 0.16;
    for (const y of [3.76, 5.81]) {
      positions.push(x, y, -depth);
      uv.push(t / 8, (y - 3.76) / 2.05);
      normals.push(0, 0, -1);
      const gain = 0.92 + 0.08 * Math.sin(t * 0.55);
      colors.push(0.21 * gain, 0.24 * gain, 0.27 * gain);
    }
    if (i) {
      const a = (i - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  return triangles(positions, indices, colors, uv, normals);
}

export function enamel(size = 512) {
  const layer = () => ({ width: size, height: size, data: new Uint8ClampedArray(size * size * 4) });
  const color = layer(),
    relief = layer(),
    orm = layer();
  const smooth = (x) => {
    const v = Math.max(0, Math.min(1, x));
    return v * v * (3 - 2 * v);
  };
  for (let x = 0; x < size; x++) {
    const t = ((x + 0.5) * 8) / size;
    const f = t % 1;
    const ridge = smooth((f - 0.215) / 0.13) - smooth((f - 0.605) / 0.14);
    const slope = Math.exp(-(((f - 0.28) / 0.072) ** 2)) - Math.exp(-(((f - 0.675) / 0.077) ** 2));
    const run = 0.5 + 0.5 * Math.cos(2 * Math.PI * 19 * t);
    for (let y = 0; y < size; y++) {
      const i = 4 * (y * size + x);
      const v = (y + 0.5) / size;
      const shade = 1 - 0.29 * Math.exp(-v * 10) - 0.21 * Math.exp((v - 1) * 44);
      const wash = run * (0.37 + 0.63 * Math.exp(-3 * v));
      const luma = 199 + 48 * ridge - 12 * wash;
      color.data.set([luma + 5 * wash, luma, luma - 8 * wash, 255], i);
      relief.data.set([128 - 36 * slope, 128, 128 + 126 * Math.sqrt(1 - 0.08 * slope * slope), 255], i);
      orm.data.set([shade * (213 + 40 * ridge), 172 + 21 * wash, 61, 255], i);
    }
  }
  for (const layer of [color, relief, orm]) layer.data = new Uint8Array(layer.data.buffer);
  return { color, relief, orm };
}

export function applyEnamel(mat, texture) {
  const maps = enamel();
  mat.albedoTexture = texture(maps.color);
  mat.bumpTexture = texture(maps.relief);
  mat.metallicTexture = texture(maps.orm);
  mat.bumpTexture.gammaSpace = mat.metallicTexture.gammaSpace = false;
  for (const tex of [mat.albedoTexture, mat.bumpTexture, mat.metallicTexture]) {
    tex.wrapV = 0;
    tex.anisotropicFilteringLevel = 2;
  }
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.metallic = mat.roughness = 1;
}

// Bake low-frequency contact on the existing pavement vertices. Sample the
// nearest footprint once, never darken a joint twice at a street corner.
// Positions in the uploaded batches are relative to the Buceo datum.
export function pavementShade(groups, ground) {
  const offsets = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    offsets.push([Math.cos(angle), Math.sin(angle)]);
  }
  for (const { kind, positions, colors } of groups) {
    if (kind !== 'sidewalk' && kind !== 'curb') continue;
    for (let i = 0, j = 0; i < positions.length; i += 3, j += 4) {
      const x = positions[i] - 116,
        y = 188 - positions[i + 2];
      const distance = Math.hypot(x + 100, y - 186);
      if (distance >= 65) continue;
      const height = positions[i + 1] + 15;
      let occlusion = 0;
      for (const [dx, dy] of offsets) {
        for (const r of [0.7, 1.6, 3.2]) {
          if (ground.roofAt(x + r * dx, y + r * dy) > height + r) {
            occlusion += 1 / (1 + r);
            break;
          }
        }
      }
      const light = 1 - Math.min(0.48, occlusion * 0.135) * Math.min(1, (65 - distance) / 12);
      colors[j] *= light;
      colors[j + 1] *= light;
      colors[j + 2] *= 0.91 * light + 0.09;
    }
  }
}
