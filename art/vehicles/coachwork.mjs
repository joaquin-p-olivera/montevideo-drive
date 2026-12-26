/* global process */
// Reuse Buceo's parametric surfaces, with Prado-specific sampling and proportions.
// Emit indexed streams for the Python GLB writer, never touching the active models.
import { Workshop } from '../../web/tools/coachwork/mesh.mjs';
import { shell } from '../../web/tools/coachwork/shell.mjs';
import { fascia, wheel } from '../../web/tools/coachwork/finishes.mjs';
import { CAR_TYPES } from '../../web/src/carmodels.js';

import { profiles } from '../../web/src/distant-cars.js';

const lod = Number(process.argv[2]);
class Prado extends Workshop {
  patch(key, color, u, v, out, surface) {
    const scale = [0.53, 0.77, 0.34][lod];
    const reduce = (n) => Math.max(1, Math.round(n * scale));
    if (Array.isArray(u)) {
      // At each wheel opening the vertical return must face the rocker.
      // Keep both samples of the cut even on the distant mesh.
      const samples = [...u];
      const cuts = new Set();
      for (let i = 1; i < samples.length; i++) {
        const a = surface(samples[i - 1], 0),
          b = surface(samples[i], 0);
        if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) > 0.1) {
          cuts.add(i - 1);
          cuts.add(i);
          [samples[i - 1], samples[i]] = [samples[i], samples[i - 1]];
        }
      }
      u = samples.filter((_, i) => lod !== 2 || i % 2 === 0 || cuts.has(i));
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
    // Stop the bonded glass gasket inside its painted header and cowl.
    if (r === 0.01 && points.length === 17 && points[0].y > 0.8) points = points.slice(1, -1);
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
// This exporter runs in a dedicated process. Set the glass boundaries before
// sampling so seals, wipers, door frames and deck panels share the same edges.
const original = profiles.sedan;
const foot = [-1.39, 1.04],
  crown = [-0.86, 0.34];
profiles.sedan = { ...original, foot, crown, slope: -0.019, rake: 0.215, waist: 0.933 };
const face = shell(shop, 'sedan', t);
profiles.sedan = original;

const clamp = (v) => Math.max(0, Math.min(1, v));
function profile(x, y) {
  // Reduce the bow of both pillars, keeping a radius at the roof joint.
  const belt = 0.933 - 0.042 * x;
  const v = clamp((y - belt) / (t.H - 0.052 - belt));
  const back = foot[0] + v * (crown[0] - foot[0]);
  const front = foot[1] + v * (crown[1] - foot[1]);
  const u = clamp((x - back) / (front - back));
  const bow = Math.sin(Math.PI * v);
  const hood = clamp((x - foot[1]) / 1.04);
  const deck = clamp((foot[0] - x) / 0.76);
  const upper = clamp((y - 0.37) / 0.35);
  return [
    x - (2 * u - 1) * 0.037 * bow,
    y -
      0.023 * bow +
      0.088 * (u - 0.55) ** 2 * v ** 4 +
      upper *
        (0.067 * hood ** 3 +
          0.042 * hood ** 4 * Math.exp(-(((y - 0.59) / 0.112) ** 2)) -
          0.029 * Math.sin(Math.PI * hood) -
          0.017 * Math.sin(Math.PI * deck)),
  ];
}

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
      let nx = normal.getX(i),
        ny = normal.getY(i),
        nz = normal.getZ(i);
      if (key !== 'wheel') {
        // Transform smoothed panel normals by the inverse transpose of the local
        // profile derivative. Recomputing by triangle would reveal the patch seams.
        const h = 0.0001;
        const [xx, xy] = profile(x + h, y),
          [yx, yy] = profile(x, y + h);
        const [px, py] = profile(x, y);
        const width = Math.abs(z);
        const dz = width > 0.895 ? 0.129 : 0.967;
        const a = ((yy - py) * nx - (xy - py) * ny) * dz;
        const b = ((xx - px) * ny - (yx - px) * nx) * dz;
        const c = (((xx - px) * (yy - py) - (xy - py) * (yx - px)) * nz) / h;
        const length = Math.hypot(a, b, c) || 1;
        nx = a / length;
        ny = b / length;
        nz = c / length;
        x = px;
        y = py;
        if (y < 0.18 && Math.abs(x) > 2.04 && width < 0.76) x *= 0.89;
        z = Math.sign(z) * (width * 0.967 - Math.max(0, width - 0.895) * 0.838);
      }
      const rgb = color ? Array.from(color.array.slice(3 * i, 3 * i + 3)) : [1, 1, 1];
      vertices.push([x, y, z, nx, ny, nz, ...rgb]);
    }
    streams.push({ key, side, vertices, indices: Array.from(g.index.array) });
  }
}
process.stdout.write(JSON.stringify(streams));
