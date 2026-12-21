// Alternate indices for the regular terrain grid emitted by buildTerrain.
// Keep the surveyed attributes, contact masks and collision surface intact.
export const terrainNearMeters = 160;
const maxError = 0.04; // metres of vertical displacement on a distant face

export function terrainLevels(geometry, cells, { nx, flags }) {
  const { position, normal, aCoast, aPaved } = geometry.attributes;
  const p = position.array;
  const degree = new Uint8Array(position.count);
  const removed = new Uint8Array(position.count);
  const offsets = [-nx, -1, nx - 1, nx, 1, 1 - nx];
  const y = (i) => p[3 * i + 1];
  const safe = (i) => y(i) > 2 && !aCoast.array[2 * i] && normal.getY(i) > 0.97;

  function eligible(i) {
    if (!safe(i)) return false;
    for (const step of offsets) {
      const j = i + step;
      if (flags[i] !== flags[j] || aPaved.array[i] !== aPaved.array[j] || !safe(j)) return false;
    }
    // Overlay the old six triangles with the new four. The maximum absolute
    // error between piecewise planar surfaces lies at a vertex of the overlay.
    // Only the centre and the midpoints of three new chords can differ.
    const h = y(i),
      n = y(i - nx),
      sw = y(i + nx - 1),
      e = y(i + 1);
    return (
      Math.abs((n + sw + e) / 3 - h) <= maxError &&
      Math.abs((n + sw - h - y(i - 1)) / 2) <= maxError &&
      Math.abs((sw + e - h - y(i + nx)) / 2) <= maxError &&
      Math.abs((e + n - h - y(i + 1 - nx)) / 2) <= maxError
    );
  }

  let farTriangles = 0;
  for (const cell of cells) {
    const { indices } = cell;
    for (let j = 0; j < indices.length; j++) degree[indices[j]]++;
    let cuts = 0;
    // All six faces must be in this cell. This locks every cell boundary
    // and every hole, even when adjacent cells use different detail levels.
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j];
      if (degree[i] !== 6) continue;
      degree[i] = 0;
      if (!eligible(i)) continue;
      removed[i] = 1;
      cuts++;
      // Two neighbouring centres would compete for the same faces.
      for (const step of offsets) degree[i + step] = 0;
    }
    for (let j = 0; j < indices.length; j++) degree[indices[j]] = 0;
    farTriangles += indices.length / 3 - cuts * 2;
    if (!cuts) continue;

    const far = new indices.constructor(indices.length - cuts * 6);
    let k = 0;
    for (let j = 0; j < indices.length; j += 3) {
      const a = indices[j],
        b = indices[j + 1],
        c = indices[j + 2];
      const i = removed[a] ? a : removed[b] ? b : c;
      if (!removed[i]) {
        far[k++] = a;
        far[k++] = b;
        far[k++] = c;
      } else if (removed[i] === 1) {
        removed[i] = 2;
        const n = i - nx,
          sw = i + nx - 1,
          e = i + 1;
        far[k++] = n;
        far[k++] = i - 1;
        far[k++] = sw;
        far[k++] = sw;
        far[k++] = i + nx;
        far[k++] = e;
        far[k++] = e;
        far[k++] = i + 1 - nx;
        far[k++] = n;
        far[k++] = n;
        far[k++] = sw;
        far[k++] = e;
      }
    }
    cell.far = far;
  }
  return { nearMeters: terrainNearMeters, totalTriangles: geometry.index.count / 3, farTriangles };
}
