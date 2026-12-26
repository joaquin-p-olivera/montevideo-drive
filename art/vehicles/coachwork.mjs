/* global process */
// Reuse Buceo's parametric surfaces, with Prado-specific sampling and proportions.
// Emit indexed streams for the Python GLB writer, never touching the active models.
import { Workshop } from '../../web/tools/coachwork/mesh.mjs';
import { shell } from '../../web/tools/coachwork/shell.mjs';
import { wheel } from '../../web/tools/coachwork/finishes.mjs';
import { CAR_TYPES } from '../../web/src/carmodels.js';

import { fascia } from './fascia.mjs';
import { profiles } from '../../web/src/distant-cars.js';

const lod = Number(process.argv[2]);
class Prado extends Workshop {
  patch(key, color, u, v, out, surface) {
    const scale = [0.49, 0.66, 0.34][lod];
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
    // Carry the larger lamps around the front and rear corners. Reuse the
    // side surface to keep their tips flush with the fenders.
    if (this.buildingShell && ['body', 'front', 'rear'].includes(key) && !Array.isArray(u)) {
      const c = surface(0.5, 0.5);
      if (Math.abs(c.x) > 1.85 && c.y > 0.48 && Math.abs(c.z) > 0.65) {
        const sample = surface;
        const front = c.x > 0;
        surface = (a, b) => {
          const p = sample(a, b);
          const run = Math.max(0, 2.06 - Math.abs(p.x));
          const mid = front ? 0.6 + 0.28 * run : 0.815 + 0.19 * run;
          p.y = mid + (p.y - mid) * (front ? 1.63 : 1.29) + (front ? 0.003 : -0.039);
          if (front) {
            p.x -= run * 0.54;
            p.z += Math.sign(p.z) * 0.022 * Math.sin((Math.PI * run) / 0.23);
          } else {
            p.z += Math.sign(p.z) * 0.013 * Math.sin((Math.PI * run) / 0.24);
          }
          return p;
        };
      }
    }
    const result = super.patch(key, color, u, v, out, surface);
    // Identify the UV panel by its outward direction before rounding the corners.
    if (this.buildingShell && key === 'paint' && out[0] === -1 && out[1] === 0) result.userData.trunk = true;
    return result;
  }
  oval(key, color, p, x, y, z, angle = 0, n = 16) {
    if (lod === 2) return;
    return super.oval(key, color, p, x, y, z, angle, Math.min(n, lod ? 6 : 8));
  }
  tube(key, color, r, points) {
    if (lod === 2) return;
    // Stop the bonded glass gasket inside its painted header and cowl.
    if (r === 0.01 && points[0].y > 0.8 && points.at(-1).y - points[0].y > 0.3) points = points.slice(1, -1);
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
const foot = [-1.455, 1.125],
  crown = [-0.826, 0.322];
profiles.sedan = { ...original, foot, crown, slope: 0.016, rake: 0.226, waist: 0.933 };
shop.buildingShell = true;
const face = shell(shop, 'sedan', t);
shop.buildingShell = false;
profiles.sedan = original;

const clamp = (v) => Math.max(0, Math.min(1, v));
function profile(x, y, z) {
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
  const w = Math.abs(z);
  const tip = clamp((Math.abs(x) - 1.68) / 0.54);
  const nose = x > 0 ? tip : 0;
  const corner = tip ** 2 * (w / 0.8) ** 4;
  const rib = Math.exp(-(((w - 0.46 - 0.18 * hood) / 0.084) ** 2));
  const rise = clamp((-x - 0.24) / 1.28) * clamp((1.38 - y) / 0.32) * upper;
  return [
    x -
      0.045 * nose ** 2 +
      (x < 0 ? 0.058 * tip * clamp((0.44 - y) / 0.21) ** 2 : 0) -
      Math.sign(x) * 0.055 * corner -
      (2 * u - 1) * 0.037 * bow,
    y +
      0.032 * rise +
      0.016 * rib * Math.sin(Math.PI * hood) * clamp((y - 0.68) / 0.14) -
      0.023 * bow +
      0.088 * (u - 0.55) ** 2 * v ** 4 +
      upper *
        (0.049 * hood ** 3 +
          0.009 * hood ** 4 * Math.exp(-(((y - 0.59) / 0.112) ** 2)) -
          0.015 * Math.sin(Math.PI * hood) -
          0.017 * Math.sin(Math.PI * deck)),
    Math.sign(z) * (w * 0.967 - Math.max(0, w - 0.895) * 0.838 - 0.068 * corner),
  ];
}

fascia(shop, face, lod);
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
        const p = profile(x, y, z);
        const tangent = (q) => q.map((value, j) => (value - p[j]) / h);
        const dx = tangent(profile(x + h, y, z)),
          dy = tangent(profile(x, y + h, z)),
          dz = tangent(profile(x, y, z + h));
        const transformed = [0, 1, 2].map((i) => {
          const j = (i + 1) % 3,
            k = (i + 2) % 3;
          return (
            nx * (dy[j] * dz[k] - dy[k] * dz[j]) +
            ny * (dz[j] * dx[k] - dz[k] * dx[j]) +
            nz * (dx[j] * dy[k] - dx[k] * dy[j])
          );
        });
        const length = Math.hypot(...transformed) || 1;
        [nx, ny, nz] = transformed.map((v) => v / length);
        [x, y, z] = p;
        if (y < 0.18 && Math.abs(x) > 2.04 && Math.abs(z) < 0.74) x *= 0.89;
      }
      const rgb = color ? Array.from(color.array.slice(3 * i, 3 * i + 3)) : [1, 1, 1];
      vertices.push([x, y, z, nx, ny, nz, ...rgb]);
    }
    streams.push({ key, side, trunk: !!g.userData.trunk, vertices, indices: Array.from(g.index.array) });
  }
}
process.stdout.write(JSON.stringify(streams));
