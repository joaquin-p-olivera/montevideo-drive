import { linear, triangles } from './surface-data.js';
// A single mipmapped sheet carries four bays and four storeys across
// the low-detail tier. Blank walls sample plain render at the origin.
function elevationSheet() {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x % 32,
        v = y % 32;
      const id = (x >> 5) + 4 * (y >> 5);
      const shade = (13 * id + 3) % 17;
      const pane = u >= 6 && u < 26 && v >= 8 && v < 26;
      let value = v === 3 ? 203 : 248;
      if (pane) {
        value = u === 15 || v === 25 ? 66 : v === 8 ? 225 : 70 + 4 * shade + v;
        if (shade < 5 && v > 12 + shade * 2) value = 190;
      }
      data.set([value, pane ? value + 9 : value, pane ? value + 16 : value, 255], 4 * (x + size * y));
    }
  }
  return { width: size, height: size, data };
}

// Preserve every setback in the wall survey. Only street faces and
// curtain-wall towers carry a suggested rhythm of bays at long range.
export function distantCity(city, ground, add) {
  const { wall_pos: p, wall_bld: ids } = city.arrays;
  const position = [],
    colors = [],
    facadeUV = [];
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
    const glazed = city.arrays.wall_front[i] || b[4] === 3;
    for (let j = 3 * i; j < 3 * i + 9; j += 3) {
      const z = p[j + 2];
      position.push(p[j], z <= b[0] + 0.05 ? b[0] - 2 : z, -p[j + 1]);
      colors.push(r, g, blue);
      if (glazed) {
        const u = city.arrays.wall_u[j / 3] / (4 * 3.3);
        const v = (z - b[0] - b[10]) / (4 * b[9]);
        facadeUV.push(u, v);
      } else facadeUV.push(0, 0);
    }
  }
  if (position.length)
    add('distant-city', triangles(position, null, colors, facadeUV), undefined, undefined, elevationSheet());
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
