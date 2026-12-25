// Each group can be isolated on the same route without mutating the saved
// quality preset. Absence of the study leaves the Street client intact.
export const groups = ['bounce', 'shadows', 'color', 'materials', 'sky', 'glass', 'trees', 'detail'];

export function filmProfile(params) {
  if (params.get('rivera') !== 'film') return null;
  const only = params.get('filmOnly')?.split(',');
  const skip = params.get('filmOff')?.split(',') ?? [];
  return Object.fromEntries(groups.map((k) => [k, (!only || only.includes(k)) && !skip.includes(k)]));
}

// Display-referred RGB strip for Babylon. Adjacent blue slices are
// interpolated by the image-processing shader after tone mapping.
export function filmStrip(size = 32) {
  const bytes = new Uint8ClampedArray(size ** 3 * 4);
  for (let y = 0; y < size; y++)
    for (let z = 0; z < size; z++)
      for (let x = 0; x < size; x++) {
        const k = 4 * ((y * size + z) * size + x);
        const r = x / (size - 1),
          g = y / (size - 1),
          b = z / (size - 1);
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const shadow = (1 - l) ** 3;
        const sun = l * l;
        const medium = 4 * l * (1 - l);
        const sat = 0.84 + 0.1 * medium;
        // Keep signage and signals distinguishable. Split the neutral axis
        // only gently, with cool open shade and a warm highlight shoulder.
        const knee = 0.032 * medium - 0.046 * sun * sun;
        const channel = (v, tint) => 255 * (l + (v - l) * sat + knee + tint);
        bytes[k] = channel(r, 0.008 * shadow + 0.038 * sun);
        bytes[k + 1] = channel(g, 0.024 * shadow + 0.012 * sun + 0.006 * medium);
        bytes[k + 2] = channel(b, 0.046 * shadow - 0.032 * sun - 0.016 * medium);
        bytes[k + 3] = 255;
      }
  return new Uint8Array(bytes.buffer);
}

const scans = new Map([
  ['asphalt_02_diff_1k.jpg', 'asphalt_02_diff_2k.jpg'],
  ['asphalt_02_nor_1k.jpg', 'asphalt_02_nor_gl_2k.jpg'],
  ['brick_wall_02_diff_1k.jpg', 'brick_wall_02_diff_2k.jpg'],
  ['clay_plaster_diff_1k.jpg', 'clay_plaster_diff_2k.jpg'],
  ['concrete_pavement_diff_1k.jpg', 'concrete_pavement_diff_2k.jpg'],
]);
export function filmTexture(path) {
  if (typeof path !== 'string') return path;
  const name = path.split('/').pop();
  return scans.has(name) ? './textures/film/' + scans.get(name) : path;
}

// Diffuse transfer across the visible ground between facades. Two separable
// passes keep the kernel small. Sample only the previous pass to avoid
// propagating energy farther in the direction of the scan.
export function spreadLight({ nx, ny, roofTop, height }) {
  const temp = new Uint8Array(nx * ny * 4);
  function pass(src, dst, step, count) {
    for (let i = 0; i < height.length; i++) {
      const u = Math.floor(i / step) % count;
      const k = 4 * i;
      const open = roofTop[i] <= height[i] + 1;
      const left =
        open &&
        u > 0 &&
        roofTop[i - step] <= height[i - step] + 1 &&
        Math.abs(height[i - step] - height[i]) < 1;
      const right =
        open &&
        u + 1 < count &&
        roofTop[i + step] <= height[i + step] + 1 &&
        Math.abs(height[i + step] - height[i]) < 1;
      const gain = 0.083 * (1 - (0.7 * src[k + 3]) / 255);
      for (let c = k; c < k + 3; c++) {
        const reflected = (left ? src[c - step * 4] : 0) + (right ? src[c + step * 4] : 0);
        dst[c] = Math.min(255, Math.round(src[c] + gain * reflected));
      }
      dst[k + 3] = src[k + 3];
    }
  }
  return (data) => {
    pass(data, temp, 1, nx);
    pass(temp, data, nx, ny);
  };
}
