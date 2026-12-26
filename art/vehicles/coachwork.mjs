/* global process */
// Reuse Buceo's parametric surfaces, with Prado-specific sampling and proportions.
// Emit indexed streams for the Python GLB writer, never touching the active models.
import { Workshop } from '../../web/tools/coachwork/mesh.mjs';
import { shell } from '../../web/tools/coachwork/shell.mjs';
import { fascia, wheel } from '../../web/tools/coachwork/finishes.mjs';
import { CAR_TYPES } from '../../web/src/carmodels.js';

const lod = Number(process.argv[2]);
class Prado extends Workshop {
  patch(key, color, u, v, out, surface) {
    const scale = [0.53, 0.77, 0.34][lod];
    const reduce = (n) => Math.max(1, Math.round(n * scale));
    if (Array.isArray(u)) {
      if (lod === 2) u = u.filter((_, i) => i % 2 === 0 || [7, 23, 31, 47].includes(i));
      v = [9, 6, 3][lod];
    } else {
      u = key === 'wheel' && u >= 24 ? [32, 16, 10][lod] : reduce(u);
      v = reduce(v);
    }
    return super.patch(key, color, u, v, out, surface);
  }
  oval(key, color, p, x, y, z, angle = 0, n = 16) {
    if (lod === 2) return;
    return super.oval(key, color, p, x, y, z, angle, Math.min(n, lod ? 6 : 8));
  }
  tube(key, color, r, points) {
    if (lod === 2) return;
    return super.tube(
      key,
      color,
      r,
      points.filter((_, i) => i % 2 === 0 || i === points.length - 1),
      4
    );
  }
}
const shop = new Prado(lod === 0);
const t = CAR_TYPES.sedan;
const face = shell(shop, 'sedan', t);
fascia(shop, 'sedan', face);
wheel(shop, 'sedan', t.r);
const streams = [];
for (const [key, parts] of shop.parts) {
  for (const g of parts) {
    const { position, normal, color } = g.attributes;
    const side = !!g.userData.joints;
    if (key === 'body' && position.count === 4 && Math.abs(position.getX(0)) > 2 && position.getY(0) < 0.18)
      continue;
    const vertices = [];
    for (let i = 0; i < position.count; i++) {
      let x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const nx = normal.getX(i),
        ny = normal.getY(i),
        nz = normal.getZ(i);
      if (key !== 'wheel') {
        // Slightly fuller rear roof, gentler belt rise, tucked mirror caps.
        const roof = Math.max(0, Math.min(1, (y - 0.98) / 0.48));
        x += roof * (0.105 * x - 0.031);
        y +=
          0.036 *
          Math.exp(-(((x - 0.4) / 1.35) ** 2)) *
          Math.sin(Math.PI * Math.min(1, Math.max(0, (y - 0.68) / 0.76)));
        if (y < 0.18 && Math.abs(x) > 2.04 && Math.abs(z) < 0.76) x *= 0.89;
        const width = Math.abs(z);
        z = Math.sign(z) * (width * 0.967 - Math.max(0, width - 0.895) * 0.83);
      }
      const rgb = color ? Array.from(color.array.slice(3 * i, 3 * i + 3)) : [1, 1, 1];
      vertices.push([x, y, z, nx, ny, nz, ...rgb]);
    }
    streams.push({ key, side, vertices, indices: Array.from(g.index.array) });
  }
}
process.stdout.write(JSON.stringify(streams));
