// Bake a continuous sky dome once for both cameras. Keep the lighting probe
// separate so distant hills in the HDR don't turn into Buceo's skyline.
export function clouds(atmospheric = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d'),
    pixels = ctx.createImageData(canvas.width, canvas.height);
  let seed = 211;
  const table = Float32Array.from(
    { length: 65536 },
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  );
  const at = (x, y) => table[(x & 255) + ((y & 255) << 8)];
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const clamp = (t) => Math.max(0, Math.min(1, t));
  function noise(x, y) {
    const a = Math.floor(x),
      b = Math.floor(y),
      u = smooth(x - a),
      v = smooth(y - b);
    return mix(mix(at(a, b), at(a + 1, b), u), mix(at(a, b + 1), at(a + 1, b + 1), u), v);
  }
  for (let y = 0; y < canvas.height; y++) {
    const theta = (Math.PI * y) / canvas.height;
    const height = Math.max(Math.cos(theta), 0);
    const distance = (2.1 * Math.sin(theta)) / (height + 0.12);
    const blue = Math.sqrt(height);
    for (let x = 0; x < canvas.width; x++) {
      const phi = (2 * Math.PI * x) / canvas.width;
      let u = -distance * Math.cos(phi),
        v = distance * Math.sin(phi),
        density = 0;
      // Distort the base of the cloud deck before adding finer octaves.
      // Bake the wind shear once, leaving the moving dome on a single read.
      if (height > 0 && atmospheric) {
        const drift = noise(0.53 * u + 31, 0.64 * v - 16) - 0.5;
        const lift = noise(0.68 * u - 9, 0.51 * v + 7) - 0.5;
        u = 1.18 * u + 0.85 * drift + 0.54 * lift;
        v = 0.83 * v + 0.72 * lift - 0.35 * drift;
      }
      if (height > 0)
        for (let k = 0, weight = 0.5; k < 7; k++, weight *= 0.52) {
          density += weight * noise(u, v);
          const t = u;
          u = 1.7 * u - 1.23 * v;
          v = 1.23 * t + 1.7 * v;
        }
      const cloud = smooth(clamp((density - 0.46) * 5)) * clamp(height * 10);
      const shade = clamp((density - 0.62) * 5);
      const i = (y * canvas.width + x) * 4;
      if (atmospheric) {
        // Coverage, optical thickness and thin edges share one texture fetch.
        const cover = clamp((density - 0.39) * 3.46);
        pixels.data[i] = 255 * cover;
        pixels.data[i + 1] = 255 * clamp((density - 0.5) * 3.25);
        pixels.data[i + 2] = 255 * 4 * cover * (1 - cover);
        pixels.data[i + 3] = 255;
        continue;
      }
      pixels.data[i] = mix(211 - 165 * blue, 251 - 46 * shade, cloud);
      pixels.data[i + 1] = mix(225 - 114 * blue, 251 - 40 * shade, cloud);
      pixels.data[i + 2] = mix(239 - 55 * blue, 253 - 28 * shade, cloud);
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}
