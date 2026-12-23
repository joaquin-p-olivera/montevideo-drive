// High uses the same conservative shoreline envelope without allocating the
// Ultra shore texture. The first row with a wet sample is the furthest north.
export function northernEdge({ height, nx, ny, cell }) {
  let k = 0;
  while (k < height.length && height[k] >= -0.05) k++;
  return (ny / 2 - Math.floor(k / nx)) * cell + 48;
}

// Local grid coordinates use north-positive y, the render scene uses south-positive z.
// The DTM ends at a constant offshore depth. Estimate distance to dry cells,
// not bathymetry. Relax in both directions to follow bends in the beach.
export function shorePixels({ height, nx, ny, cell }) {
  const d = new Float32Array(height.length);
  let last = 0;
  for (let k = 0; k < d.length; k++) {
    if (height[k] >= -0.05) continue;
    d[k] = 48;
  }
  for (const step of [1, -1]) {
    for (let k = step > 0 ? 0 : d.length - 1; k >= 0 && k < d.length; k += step) {
      if (!d[k]) continue;
      const x = k % nx,
        row = k - step * nx;
      if (x - step >= 0 && x - step < nx) d[k] = Math.min(d[k], d[k - step] + cell);
      if (row < 0 || row >= d.length) continue;
      d[k] = Math.min(d[k], d[row] + cell);
      for (const dx of [-1, 1])
        if (x + dx >= 0 && x + dx < nx) d[k] = Math.min(d[k], d[row + dx] + cell * Math.SQRT2);
    }
  }
  const pixels = new Uint8Array(d.length);
  for (let k = 0; k < d.length; k++) {
    pixels[k] = Math.round((d[k] * 255) / 48);
    if (d[k] > 0 && d[k] <= cell) last = Math.max(last, Math.floor(k / nx));
  }
  return { pixels, north: northernEdge({ height, nx, ny, cell }), south: (ny / 2 - last) * cell - 68 };
}

// The IM grid switches from measured sand to a constant offshore sentinel.
// Feather that discontinuity only on the rendering mesh, over two grid cells.
// Never write the height field used by collision, camera or street placement.
export function softenBeach(pos, { nx, ny, height, flags }) {
  for (let j = 2; j < ny - 2; j++)
    for (let i = 2; i < nx - 2; i++) {
      const k = j * nx + i;
      if (height[k] > 0.76 || flags[k] & 13) continue;
      if (
        height[k] < -1 &&
        height[k - 2] < -1 &&
        height[k + 2] < -1 &&
        height[k - 2 * nx] < -1 &&
        height[k + 2 * nx] < -1
      )
        continue;
      let sum = 0,
        land = false,
        sea = false;
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) {
          const v = height[k + y * nx + x];
          land ||= v >= 0;
          sea ||= v < -1;
          sum += (3 - Math.abs(x)) * (3 - Math.abs(y)) * Math.max(-0.45, Math.min(0.65, v));
        }
      if (land && sea) pos[3 * k + 1] = sum / 81;
    }
}
