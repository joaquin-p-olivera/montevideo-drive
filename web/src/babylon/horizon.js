import { linear, triangles } from './surface-data.js';
// Distant silhouettes use the actual wall survey, including setbacks. Keep
// towers and broad mid-rise facades beyond the street envelope. No remote roof downloads,
// fabricated towers, windows or additional collision bodies.
export function distantCity(city, ground, add) {
  const { wall_pos: p, wall_bld: ids } = city.arrays;
  const position = [],
    colors = [];
  for (let i = 0; i < ids.length; i += 3) {
    const b = city.buildings[ids[i]];
    if (b[1] < 7) continue;
    // Skip small roof steps that have less than a pixel of area at range.
    const a = i * 3;
    const ux = p[a + 3] - p[a],
      uy = p[a + 4] - p[a + 1],
      uz = p[a + 5] - p[a + 2];
    const vx = p[a + 6] - p[a],
      vy = p[a + 7] - p[a + 1],
      vz = p[a + 8] - p[a + 2];
    if (
      (uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2 <
      (b[1] < 12 ? 4 * 18 ** 2 : 0.04)
    )
      continue;
    const r = linear(b[6]),
      g = linear(b[7]),
      blue = linear(b[8]);
    for (let j = 3 * i; j < 3 * i + 9; j += 3) {
      const z = p[j + 2];
      position.push(p[j], z <= b[0] + 0.05 ? b[0] - 2 : z, -p[j + 1]);
      colors.push(r, g, blue);
    }
  }
  if (position.length) add('distant-city', triangles(position, null, colors));
  function terrain(width, height, nx, ny, level) {
    const xyz = [],
      idx = [],
      uv = [];
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = Math.fround(width * (i / nx - 0.5)),
          z = Math.fround(height * (j / ny - 0.5));
        xyz.push(x, level ?? ground.heightAt(x, -z) - 0.95, z);
        uv.push(i / nx, 1 - j / ny);
        const a = j * (nx + 1) + i,
          b = a + nx + 1;
        if (i < nx && j < ny) idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return triangles(xyz, idx, null, uv);
  }
  const { w, h } = ground;
  add('distant-land', terrain(w, h, Math.ceil(w / 10), Math.ceil(h / 10)));
  add('open-water', terrain(w + 1700, h + 1700, 1, 1, -0.38));
}

export const distant = (kind) => kind === 'distant-city' || kind === 'distant-land' || kind === 'open-water';
