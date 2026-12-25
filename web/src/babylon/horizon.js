import { linear, triangles } from './surface-data.js';
// A single mipmapped sheet carries four bays and four storeys across
// the low-detail tier. Blank walls sample plain render at the origin.
function elevationSheet(volume) {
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
        if (volume && (u === 6 || v >= 23)) value *= 0.58;
      } else if (volume && v > 25 && v < 30) {
        value = v === 26 ? 178 : 200 + 12 * (v - 27);
      }
      data.set([value, pane ? value + 9 : value, pane ? value + 16 : value, 255], 4 * (x + size * y));
    }
  }
  return { width: size, height: size, data };
}

// The 10 m backdrop stays loaded underneath the streamed 2 m terrain.
// On steep banks a constant offset cuts through the lawn. Align the two
// grids and lower only the corners of faces that breach the fine surface.
function clearGround(xyz, nx, ny, ground, stride) {
  const { height, flags, sink, nx: cols, ny: rows } = ground;
  const lower = new Float32Array((nx + 1) * (ny + 1));
  for (let j = 0; j < rows; j++) {
    const row = Math.min(ny - 1, Math.floor(j / stride));
    const v = (j - row * stride) / Math.min(stride, rows - 1 - row * stride);
    for (let i = 0; i < cols; i++) {
      const col = Math.min(nx - 1, Math.floor(i / stride));
      const u = (i - col * stride) / Math.min(stride, cols - 1 - col * stride);
      const a = row * (nx + 1) + col,
        b = a + nx + 1;
      const corner = u + v <= 1 ? a : b + 1;
      const y =
        xyz[3 * corner + 1] * Math.abs(1 - u - v) +
        xyz[3 * b + 1] * Math.min(v, 1 - u) +
        xyz[3 * (a + 1) + 1] * Math.min(u, 1 - v);
      const k = j * cols + i;
      const drop = y - height[k] + (flags[k] & 1 ? sink : 0) + 0.15;
      if (drop <= 0) continue;
      lower[corner] = Math.max(lower[corner], drop);
      lower[b] = Math.max(lower[b], drop);
      lower[a + 1] = Math.max(lower[a + 1], drop);
    }
  }
  for (let i = 0; i < lower.length; i++) xyz[3 * i + 1] -= lower[i];
}

// Preserve every setback in the wall survey. Only street faces and
// curtain-wall towers carry a suggested rhythm of bays at long range.
export function distantCity(city, ground, add, volume = false) {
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
      const occlusion = volume ? 0.72 + 0.24 * Math.min(1, Math.max(0, z - b[0]) / 11) : 1;
      colors.push(r * occlusion, g * occlusion, blue * occlusion);
      if (glazed) {
        const u = city.arrays.wall_u[j / 3] / (4 * 3.3);
        const v = (z - b[0] - b[10]) / (4 * b[9]);
        facadeUV.push(u + (volume ? (ids[i] % 4) * 0.25 : 0), v);
      } else facadeUV.push(0, 0);
    }
  }
  if (position.length)
    add(
      'distant-city',
      triangles(position, null, colors, facadeUV),
      undefined,
      undefined,
      elevationSheet(volume)
    );
  const step = Math.max(1, Math.round(10 / ground.cell));
  function terrain(width, height, nx, ny, level) {
    const xyz = [],
      idx = [],
      uv = [];
    const axis = (i, count, span, samples) =>
      level == null
        ? (Math.min(i * step, samples - 1) - (samples - 1) / 2) * ground.cell
        : span * (i / count - 0.5);
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = Math.fround(axis(i, nx, width, ground.nx)),
          z = Math.fround(axis(j, ny, height, ground.ny));
        xyz.push(x, level ?? ground.heightAt(x, -z) - 0.95, z);
        uv.push(i / nx, 1 - j / ny);
        const a = j * (nx + 1) + i,
          b = a + nx + 1;
        if (i < nx && j < ny) idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    if (level == null) clearGround(xyz, nx, ny, ground, step);
    return triangles(xyz, idx, null, uv);
  }
  const { w, h } = ground;
  const count = (n) => Math.ceil((n - 1) / step);
  add('distant-land', terrain(w, h, count(ground.nx), count(ground.ny)));
  add('open-water', terrain(w + 1700, h + 1700, 1, 1, -0.38));
}

export const distant = (kind) => kind === 'distant-city' || kind === 'distant-land' || kind === 'open-water';
