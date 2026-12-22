// Columns in the same north-first order as the DTM. R and G hold absolute
// roof and ground heights in metres. BA delimit the free-standing canopy,
// so rays can travel under a tree without treating its trunk as a wall.
export function columns({ nx, ny, cell, w, h, roofTop, height }, instances, walls) {
  const data = new Uint8ClampedArray(nx * ny * 4);
  for (let j = 0; j < nx * ny; j++) {
    data[4 * j] = roofTop[j];
    data[4 * j + 1] = height[j];
  }
  for (const mesh of instances) {
    if (mesh.name !== 'tree-crowns' && mesh.name !== 'palm-crowns') continue;
    if (mesh.userData.instanceLOD?.near === false) continue;
    const m = mesh.instanceMatrix.array;
    for (let i = 0; i < 16 * mesh.count; i += 16) {
      const x = (m[i + 12] + w / 2) / cell - 0.5;
      const y = (m[i + 14] + h / 2) / cell - 0.5;
      const radius = Math.max(0.75, Math.hypot(m[i], m[i + 2]) / cell);
      for (let row = Math.max(0, Math.ceil(y - radius)); row <= Math.min(ny - 1, y + radius); row++) {
        for (let col = Math.max(0, Math.ceil(x - radius)); col <= Math.min(nx - 1, x + radius); col++) {
          const r = ((row - y) ** 2 + (col - x) ** 2) / radius ** 2;
          if (r >= 1) continue;
          const k = 4 * (row * nx + col);
          const half = Math.abs(m[i + 5]) * Math.sqrt(1 - r);
          if (data[k + 3] >= m[i + 13] + half) continue;
          data[k + 2] = m[i + 13] - half;
          data[k + 3] = m[i + 13] + half;
        }
      }
    }
  }
  // Reuse BA for occupied columns only. Leave canopy and free ground intact.
  if (walls)
    for (let i = 0; i < nx * ny; i++) {
      if (walls[2 * i + 1] >= 128 && !data[4 * i + 3]) {
        data[4 * i + 2] = walls[2 * i];
        data[4 * i + 3] = walls[2 * i + 1];
      }
    }
  return new Uint8Array(data.buffer);
}

// Half-metre cells, snapped to the world. Only the near field needs fleet
// updates. Alpha stores absolute elevation in quarter metres, zero is empty.
export const side = 128;
export function stamp(data, left, top, x, z, elevation, cos, sin, r, g, b) {
  const u = 2 * (x - left) - 0.5;
  const v = 2 * (z - top) - 0.5;
  const y = Math.max(1, Math.min(255, Math.round(4 * (elevation + 15 + 1.5))));
  for (let j = Math.max(0, Math.ceil(v - 5)); j <= Math.min(side - 1, v + 5); j++) {
    for (let i = Math.max(0, Math.ceil(u - 5)); i <= Math.min(side - 1, u + 5); i++) {
      const along = Math.abs((i - u) * cos + (j - v) * sin);
      if (along > 4.4 || Math.abs((j - v) * cos - (i - u) * sin) > 1.86) continue;
      const k = 4 * (j * side + i);
      data[k] = Math.min(255, r * 255);
      data[k + 1] = Math.min(255, g * 255);
      data[k + 2] = Math.min(255, b * 255);
      data[k + 3] = along > 2.3 ? Math.max(1, y - 2) : y;
    }
  }
}
