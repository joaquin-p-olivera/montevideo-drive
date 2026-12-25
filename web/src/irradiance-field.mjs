import { smoothstep } from './light-profile.mjs';

// One cell per terrain sample (2 m in Buceo). Rows run north to south,
// matching model-space +Z and the roof raster. This approximates a single
// diffuse bounce. The directional shadow maps still handle direct light.
function crownCover(g, meshes) {
  const cover = new Float32Array(g.nx * g.ny);
  for (const mesh of meshes) {
    if (mesh.name !== 'tree-crowns' && mesh.name !== 'palm-crowns') continue;
    if (mesh.userData.instanceLOD?.near === false) continue;
    const m = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count * 16; i += 16) {
      const x = m[i + 12],
        z = m[i + 14];
      const cx = (x + g.w / 2) / g.cell - 0.5,
        cy = (z + g.h / 2) / g.cell - 0.5;
      const h = Math.max(1, m[i + 13] - g.heightAt(x, -z));
      // Project the two surveyed crown axes onto the sky hemisphere.
      // A low, broad crown screens more sky than a tall, narrow one.
      const rx = Math.hypot(m[i], m[i + 2]),
        rz = Math.hypot(m[i + 8], m[i + 10]);
      if (rx < 0.01 || rz < 0.01) continue;
      const r = Math.sqrt(rx * rz);
      const cos = m[i] / rx,
        sin = m[i + 2] / rx;
      const aspect = Math.max(0.55, Math.min(1.8, rz / rx));
      const spread = (r * 1.45 + Math.min(h * 0.45, 4)) / g.cell;
      const bound = spread * Math.sqrt(Math.max(aspect, 1 / aspect));
      const density =
        (mesh.name === 'palm-crowns' ? 0.52 : 1) * Math.min(0.89, (2.6 * r * r) / (r * r + h * h));
      for (let y = Math.max(0, Math.ceil(cy - bound)); y <= Math.min(g.ny - 1, cy + bound); y++) {
        for (let u = Math.max(0, Math.ceil(cx - bound)); u <= Math.min(g.nx - 1, cx + bound); u++) {
          const a = (u - cx) * cos + (y - cy) * sin,
            b = (y - cy) * cos - (u - cx) * sin;
          const d = Math.max(0, 1 - (a * a * aspect + (b * b) / aspect) / (spread * spread));
          cover[y * g.nx + u] += density * d * d;
        }
      }
    }
  }
  for (let i = 0; i < cover.length; i++) cover[i] = 1 - Math.exp(-cover[i]);
  return cover;
}

// Associate a roof cell at the street edge with the closest exported wall
// tint. Avoid guessing a building across a gap in the municipal raster.
function wallTints(g, city) {
  const tint = new Uint8Array(g.nx * g.ny * 3).fill(86);
  if (!city) return tint;
  const { wall_pos: p, wall_bld: ids } = city.arrays;
  const best = new Float32Array(g.nx * g.ny).fill(1.25);
  for (let i = 0; i < ids.length; i += 3) {
    const b = city.buildings[ids[i]];
    if (b.length < 9) continue;
    // Use the longest horizontal edge of each triangle once.
    let a = i * 3,
      end = a,
      length = 0;
    for (let k = 0; k < 3; k++) {
      const u = (i + k) * 3,
        v = (i + ((k + 1) % 3)) * 3;
      const d = (p[u] - p[v]) ** 2 + (p[u + 1] - p[v + 1]) ** 2;
      if (d > length) {
        a = u;
        end = v;
        length = d;
      }
    }
    const steps = Math.ceil(Math.sqrt(length) / g.cell);
    if (!steps || Math.min(p[a + 2], p[end + 2]) > b[0] + 5) continue;
    for (let k = 0; k <= steps; k++) {
      const x = (p[a] + ((p[end] - p[a]) * k) / steps + g.w / 2) / g.cell - 0.5;
      const y = (g.h / 2 - p[a + 1] - ((p[end + 1] - p[a + 1]) * k) / steps) / g.cell - 0.5;
      for (let v = Math.floor(y); v <= Math.floor(y) + 1; v++)
        for (let u = Math.floor(x); u <= Math.floor(x) + 1; u++) {
          if (v < 0 || v >= g.ny || u < 0 || u >= g.nx) continue;
          const j = v * g.nx + u,
            d = (x - u) ** 2 + (y - v) ** 2;
          if (!g.roofTop[j] || d >= best[j]) continue;
          best[j] = d;
          for (let c = 0; c < 3; c++) tint[j * 3 + c] = Math.round(255 * Math.min(1, b[6 + c]) ** 2.2);
        }
    }
  }
  return tint;
}

// Sweep the height field from the sun-facing border. Advance one row
// or column per step, following the projected ray without axis bias.
function shadowHeights(g, sun, shade) {
  const across = Math.abs(sun.x) > Math.abs(sun.z);
  const major = across ? sun.x : sun.z,
    minor = across ? sun.z : sun.x;
  const len = across ? g.nx : g.ny,
    breadth = across ? g.ny : g.nx;
  const stride = across ? 1 : g.nx,
    side = across ? g.nx : 1;
  const dir = major > 0 ? 1 : -1;
  const slope = minor / Math.max(0.0001, Math.abs(major));
  const drop = (g.cell * sun.y) / Math.max(0.0001, Math.abs(major));
  for (let j = 0; j < len; j++) {
    const shift = Math.round(j * slope) - Math.round((j - 1) * slope);
    let id = (dir > 0 ? len - 1 - j : j) * stride;
    for (let k = 0; k < breadth; k++, id += side) {
      let h = g.height[id];
      if (j && k + shift >= 0 && k + shift < breadth) {
        const prev = id + dir * stride + shift * side;
        h = Math.max(h, Math.max(g.roofTop[prev], shade[prev]) - drop);
      }
      shade[id] = h;
    }
  }
}

export function irradianceField(g, meshes, city, wide = false, courtyard = false) {
  const { nx, ny, cell, height, roofTop } = g;
  const cover = crownCover(g, meshes),
    tint = wallTints(g, city);
  const shade = new Float32Array(nx * ny);
  // The first visible wall in each sampled direction never changes
  // with time. Store only distance in cells (one byte per direction).
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  if (wide) directions.push([1, 1], [-1, 1], [1, -1], [-1, -1]);
  // Half steps sample between the axial and diagonal rays without
  // skipping the first roof cell or crossing the end of a raster row.
  if (courtyard) {
    for (const u of [-1, 1]) for (const v of [-1, 1]) directions.push([u, v * 0.5], [u * 0.5, v]);
  }
  const count = directions.length;
  const edges = new Uint8Array(nx * ny * count);

  const length = directions.map(([x, y]) => Math.hypot(x, y));
  const reach = courtyard ? 16 : wide ? 10 : 6;
  const rays = directions.map(([dx, dy]) =>
    Array.from({ length: reach }, (_, d) => {
      const x = Math.sign(dx) * Math.round(Math.abs(dx) * d),
        y = Math.sign(dy) * Math.round(Math.abs(dy) * d);
      return { x, y, offset: x + y * nx };
    })
  );
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      for (let k = 0; k < count; k++) {
        for (let d = 1; d * length[k] < reach; d++) {
          const sample = rays[k][d];
          if (x + sample.x < 0 || x + sample.x >= nx || y + sample.y < 0 || y + sample.y >= ny) break;
          if (roofTop[i + sample.offset] <= height[i] + 1) continue;
          edges[count * i + k] = d;
          break;
        }
      }
    }
  const data = new Uint8Array(nx * ny * 4);
  for (let i = 0; i < cover.length; i++) data[4 * i + 3] = Math.round(255 * cover[i]);

  function update(sun) {
    // No solar contribution at night, but keep canopy occlusion.
    if (sun.y <= 0) {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = data[i + 1] = data[i + 2] = 0;
        if (wide) data[i + 3] = Math.round(255 * cover[i / 4]);
      }

      return;
    }
    shadowHeights(g, sun, shade);
    // A west-facing surface can return afternoon light even when the sidewalk is shaded.
    const incidence = directions.map(([x, z], k) => -(x * sun.x + z * sun.z) / length[k]);
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x;
        const sunlit = 1 - smoothstep(shade[i] - height[i], 0, 2);
        const floor = sun.y * sunlit * (1 - 0.85 * cover[i]);
        let r = floor * 0.51,
          green = floor * 0.45,
          b = floor * 0.37;
        // Preserve crown cover and encode distant building shade in the remaining sky.
        if (wide) data[4 * i + 3] = Math.round(255 * (cover[i] + (1 - cover[i]) * 0.74 * (1 - sunlit)));
        for (let k = 0; k < count; k++) {
          const d = edges[count * i + k],
            cosine = incidence[k];
          if (!d || cosine <= 0) continue;
          const j = i + rays[k][d].offset;
          const visible = Math.max(0, Math.min(roofTop[j], height[i] + 12) - shade[j]);
          const distance = d * length[k];
          const solidAngle = visible / (visible + distance * cell);
          const f =
            ((4 / count) * cosine * solidAngle * (1 - distance / reach) * (1 - 0.55 * cover[i])) / 255;
          r += tint[3 * j] * f;
          green += tint[3 * j + 1] * f;
          b += tint[3 * j + 2] * f;
        }
        data[4 * i] = Math.min(255, Math.round(255 * r));
        data[4 * i + 1] = Math.min(255, Math.round(255 * green));
        data[4 * i + 2] = Math.min(255, Math.round(255 * b));
      }
  }
  return { data, update };
}
