// Match the WebGL upper-floor grid on walls that cannot be cut into
// rectangular recesses, in particular the stepped fronts along the coast.
// Clip in wall metres and height so adjacent triangles share the same bay.
function clip(polygon, axis, edge, above) {
  const out = [];
  let a = polygon.at(-1);
  for (const b of polygon) {
    const keep = above ? b[axis] >= edge : b[axis] <= edge;
    if (keep !== (above ? a[axis] >= edge : a[axis] <= edge)) {
      const t = (edge - a[axis]) / (b[axis] - a[axis]);
      out.push(a.map((v, i) => v + (b[i] - v) * t));
    }
    if (keep) out.push(b);
    a = b;
  }
  return out;
}

const fract = (x) => x - Math.floor(x);
function hash(x, y) {
  const a = fract(x * 0.1031),
    b = fract(y * 0.1031);
  const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  return fract((a + b + 2 * d) * (a + d));
}

export function upperPanes(triangle, building, front, emit) {
  const [base, height, rawSeed, , style] = building;
  const gh = Math.max(2.8, building[10]),
    floor = Math.max(2.5, building[9]);
  const [a, b, c] = triangle;
  const minZ = Math.min(a[2], b[2], c[2]),
    maxZ = Math.max(a[2], b[2], c[2]);
  const first = base + gh,
    top = base + height - 0.9;
  if (maxZ <= first || minZ >= top) return 0;
  // Narrow returns, downstands and parapet fragments cannot host a
  // window. Keep them solid instead of producing tiny slices of glass.
  const span = Math.max(a[3], b[3], c[3]) - Math.min(a[3], b[3], c[3]);
  if (span < 1.2 || maxZ - minZ < 1.1) return 0;
  const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const norm = Math.hypot(nx, ny);
  if (norm < 0.005) return 0;
  const tower = style === 2 && front,
    house = style === 0;
  const seed = Math.round(rawSeed * 4096) / 4096;
  const pitch = tower ? 3.3 : house ? 3.4 : style === 2 ? 2.6 : 3;
  const left = Math.floor((Math.min(a[3], b[3], c[3]) + seed * 7) / pitch);
  const right = Math.floor((Math.max(a[3], b[3], c[3]) + seed * 7) / pitch);
  let count = 0;
  for (let k = left; k <= right; k++) {
    const door = front && !house && hash(k, seed * 17) > 0.45;
    const edge = tower ? 0.09 : house ? 0.2 : door ? 0.24 : 0.25;
    const start = (k + edge) * pitch - seed * 7,
      end = start + (1 - 2 * edge) * pitch;
    const column = clip(clip(triangle, 3, start, true), 3, end, false);
    if (column.length < 3) continue;
    for (
      let i = Math.max(0, Math.floor((minZ - first) / floor));
      first + i * floor < Math.min(top, maxZ);
      i++
    ) {
      const random = hash(k, i + seed * 31);
      if ((!front && random < 0.55) || (house && random < 0.12)) continue;
      const low = first + (i + (tower ? 0.1 : door ? 0.03 : 0.3)) * floor;
      const high = first + (i + (tower ? 0.93 : 0.82)) * floor;
      if (high <= minZ || low >= maxZ || low >= top) continue;
      const poly = clip(clip(column, 2, low, true), 2, Math.min(top, high), false);
      if (poly.length < 3) continue;
      const cell = Math.floor(random * 8);
      const point = ([x, y, z, u]) => [
        x + (0.025 * nx) / norm,
        y + (0.025 * ny) / norm,
        z,
        (u - start) / (end - start),
        (z - low) / (high - low),
      ];
      for (let j = 2; j < poly.length; j++) {
        const [p, q, r] = [poly[0], poly[j - 1], poly[j]];
        const area = (q[3] - p[3]) * (r[2] - p[2]) - (r[3] - p[3]) * (q[2] - p[2]);
        if (Math.abs(area) < 0.0002) continue;
        emit(cell, point(p), point(q), point(r));
        count++;
      }
    }
  }
  return count;
}
