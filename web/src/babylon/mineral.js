// Tileable mineral wash in linear RG. The first channel spans several
// metres of render. The second channel follows narrow vertical runoff.
export function mineralWash(size = 256) {
  let seed = 7569;
  const noise = Float32Array.from(
    { length: size * size },
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  );
  function field(u, v, width, height) {
    const x = u * width,
      y = v * height;
    const i = Math.floor(x),
      j = Math.floor(y);
    const smooth = (t) => t * t * (3 - 2 * t);
    const a = smooth(x - i),
      b = smooth(y - j);
    const row = (k) => {
      const base = (k % height) * size;
      return noise[base + i] * (1 - a) + noise[base + ((i + 1) % width)] * a;
    };
    return row(j) * (1 - b) + row(j + 1) * b;
  }
  const bytes = new Uint8ClampedArray(size * size * 2);
  for (let i = 0; i < noise.length; i++) {
    const u = ((i % size) + 0.5) / size,
      v = (Math.floor(i / size) + 0.5) / size;
    bytes[2 * i] =
      255 *
      (0.43 * field(u, v, 6, 5) + 0.32 * field(u, v, 14, 13) + 0.17 * field(u, v, 51, 46) + 0.08 * noise[i]);
    bytes[2 * i + 1] = 255 * (0.5 * field(u, v, 74, 5) + 0.4 * field(u, v, 135, 12) + 0.1 * noise[i]);
  }
  return new Uint8Array(bytes.buffer);
}
