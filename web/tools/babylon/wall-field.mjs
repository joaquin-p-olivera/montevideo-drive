// Project each wall chord onto the roof raster. Store the closest owning
// building's sRGB tint (4 bits/channel) and floor spacing (3 bits). The high
// bit distinguishes masonry from the two canopy heights in the GPU field.
export function wallField(city, ground) {
  const { nx, ny, cell, w, h, roofTop, height } = ground;
  const { wall_bld: owners, wall_pos: p, wall_front: front } = city.arrays;
  const bytes = new Uint8Array(nx * ny * 2);
  const distance = new Float32Array(nx * ny).fill(Infinity);
  const nibble = (x) => Math.round(15 * Math.min(1, Math.max(0, x)));
  for (let i = 0; i < owners.length; i += 3) {
    const b = city.buildings[owners[i]];
    const a = 3 * i;
    const x = (w / 2 + p[a]) / cell - 0.5,
      y = (h / 2 - p[a + 1]) / cell - 0.5;
    for (const offset of [3, 6]) {
      const dx = (p[a + offset] - p[a]) / cell,
        dy = (p[a + 1] - p[a + offset + 1]) / cell;
      const length = Math.hypot(dx, dy);
      if (length < 0.01) continue;
      const radius = Math.ceil(3 / cell);
      const steps = Math.ceil(length);
      for (let k = 0; k <= steps; k++) {
        const cx = Math.round(x + (dx * k) / steps),
          cy = Math.round(y + (dy * k) / steps);
        for (let j = Math.max(0, cy - radius); j <= Math.min(ny - 1, cy + radius); j++) {
          for (let l = Math.max(0, cx - radius); l <= Math.min(nx - 1, cx + radius); l++) {
            const id = j * nx + l;
            if (roofTop[id] <= height[id] + 1) continue;
            const u = Math.max(0, Math.min(1, ((l - x) * dx + (j - y) * dy) / (length * length)));
            const d = (x + u * dx - l) ** 2 + (y + u * dy - j) ** 2;
            if (d > radius * radius || d >= distance[id]) continue;
            distance[id] = d;
            const pitch = front[i] ? Math.max(1, Math.min(7, Math.round(((b[9] || 3) - 2) * 4))) : 0;
            bytes[2 * id] = nibble(b[6]) * 16 + nibble(b[7]);
            bytes[2 * id + 1] = 128 + pitch * 16 + nibble(b[8]);
          }
        }
      }
    }
  }
  return bytes;
}
