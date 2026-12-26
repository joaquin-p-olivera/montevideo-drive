/* global process */
// Reuse Buceo's parametric surfaces, with Prado-specific sampling and proportions.
// Emit indexed streams for the Python GLB writer, never touching the active models.
import { Workshop } from '../../web/tools/coachwork/mesh.mjs';
import { shell } from '../../web/tools/coachwork/shell.mjs';
import { wheel } from '../../web/tools/coachwork/finishes.mjs';
import { CAR_TYPES } from '../../web/src/carmodels.js';

import { glazing } from './glazing.mjs';
import { fascia } from './fascia.mjs';
import { profiles } from '../../web/src/distant-cars.js';

const lod = Number(process.argv[2]);
class Prado extends Workshop {
  patch(key, color, u, v, out, surface) {
    if (this.buildingShell && out[0] === 0 && out[1] === 0 && Math.abs(out[2]) === 1) {
      const mid = surface(0.5, 0.5);
      if (mid.y > 0.86 && Math.abs(mid.x) < 1.65 && Math.abs(mid.z) > 0.5) return;
    }
    // Keep the deck patches at the shared screen sill. Upper panels are
    // generated together in glazing.mjs with their own section curves.
    if (this.buildingShell && out[1] === 1 && (out[0] !== 0 || surface(0.5, 0.5).y > 1.25)) return;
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
    // The new integrated lamp runs from the face to the fender in one patch.
    if (this.buildingShell && ['body', 'front', 'rear'].includes(key) && !Array.isArray(u)) {
      const center = surface(0.5, 0.5);
      if (Math.abs(center.x) > 1.85 && center.y > 0.48 && Math.abs(center.z) > 0.65) return;
    }
    // Store the actual sampled wing, including LOD simplifications. The
    // wraparound lamps can then follow the metal instead of floating beside it.
    if (this.buildingShell && Array.isArray(u) && out === false) {
      const sections = u.map((station) => {
        const rows = Array.from({ length: v + 1 }, (_, i) => surface(station, i / v));
        return { x: rows[0].x, rows };
      });
      this.wing = (x, y) => {
        const right = sections.findIndex((s) => s.x >= x);
        const b = sections[Math.max(1, right < 0 ? sections.length - 1 : right)];
        const a = sections[Math.max(0, right < 0 ? sections.length - 2 : right - 1)];
        const sample = ({ rows }) => {
          const i = Math.min(v - 1, Math.max(0, rows.filter((p) => p.y < y).length - 1));
          const l = rows[i],
            h = rows[i + 1];
          return l.z + (h.z - l.z) * clamp((y - l.y) / (h.y - l.y));
        };
        const z = sample(a);
        return z + (sample(b) - z) * clamp((x - a.x) / (b.x - a.x));
      };
    }
    if (!this.buildingShell && (key === 'rear' || key === 'front' || key === 'body') && out[0] && out[2])
      u = Math.max(3, Math.round(u / 3) * 3);
    const result = super.patch(key, color, u, v, out, surface);
    // Identify the UV panel by its outward direction before rounding the corners.
    if (this.buildingShell && key === 'paint' && out[0] === -1 && out[1] === 0) result.userData.trunk = true;
    return result;
  }
  oval(key, color, p, x, y, z, angle = 0, n = 16) {
    if (lod === 2) return;
    if (this.buildingShell && p.y > 0.96 && p.x > 0.45) {
      // Broad, slim mirror housings instead of spherical caps.
      x *= 1.34;
      y *= 1.04;
      p.x += 0.062;
      p.z -= Math.sign(p.z) * 0.043;
      n = 12;
    }
    if (this.buildingShell && p.y < 0.96 && x < 0.1 && x > 0.08) {
      // Raise the grips clear of the fleet stripe.
      p = p.clone();
      p.y += 0.019;
      p.z += Math.sign(p.z) * 0.015;
    }
    return super.oval(
      key,
      color,
      p,
      x,
      y,
      z,
      angle,
      Math.min(n, lod ? 6 : p.y > 0.96 && p.x > 0.45 ? 12 : 8)
    );
  }
  tube(key, color, r, points) {
    if (lod === 2) return;
    if (
      this.buildingShell &&
      points[0].y > 0.84 &&
      Math.abs(points[0].z) > 0.5 &&
      points.at(-1).x - points[0].x > 1
    )
      return;
    if (this.buildingShell && (r === 0.012 || r === 0.011) && points[0].y > 0.8) return;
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
const studies = {
  A: {
    front: 0.19,
    rear: -0.75,
    half: 0.685,
    bend: 8,
    bottom: 0.068,
    header: 0.817,
    width: 0.955,
    lift: 0.022,
  },
  B: {
    front: 0.153,
    rear: -0.721,
    half: 0.654,
    bend: 4,
    bottom: 0.078,
    header: 0.771,
    width: 0.918,
    lift: 0.041,
  },
  C: {
    front: 0.016,
    rear: -0.532,
    half: 0.651,
    bend: 4,
    bottom: 0.104,
    header: 0.664,
    width: 0.898,
    lift: 0.07,
  },
};
const design = studies[process.argv[3] ?? 'B'];
const foot = [-1.584, 1.093],
  crown = [design.rear, design.front];
profiles.sedan = { ...original, foot, crown, slope: 0.016, rake: 0.207, waist: 0.933 };
shop.buildingShell = true;
const face = shell(shop, 'sedan', t);
shop.buildingShell = false;
glazing(shop, profiles.sedan, t, lod, design);
profiles.sedan = original;

function clamp(v) {
  return Math.max(0, Math.min(1, v));
}
function profile(x, y, z) {
  const cowl =
    design.lift *
    Math.exp(-(((x - 1.04) / 0.82) ** 2)) *
    clamp((y - 0.55) / 0.34) *
    clamp((1.393 - y) / 0.35);
  const hood = clamp((x - foot[1]) / 1.04);
  const deck = clamp((foot[0] - x) / 0.76);
  const upper = clamp((y - 0.37) / 0.35);
  const w = Math.abs(z);
  const tip = clamp((Math.abs(x) - 1.68) / 0.54);
  const nose = x > 0 ? tip : 0;
  const corner = tip ** 2 * (w / 0.8) ** 4;
  const rib = Math.exp(-(((w - 0.577 + 0.23 * hood) / 0.084) ** 2));
  const rise = clamp((-x - 0.24) / 1.28) * clamp((1.38 - y) / 0.32) * upper;
  const door = clamp((1.8 - Math.abs(x)) / 0.53) * clamp((w - 0.64) / 0.12);
  const shoulder = 0.836 - 0.055 * x;
  const crease =
    0.016 * Math.exp(-(((y - shoulder) / 0.055) ** 2)) -
    0.012 * Math.exp(-(((y - shoulder + 0.103) / 0.083) ** 2)) -
    0.021 * Math.exp(-(((y - 0.395 + 0.021 * x) / 0.12) ** 2));
  return [
    x -
      0.045 * nose ** 2 -
      0.068 * nose * clamp((0.43 - y) / 0.233) ** 2 +
      (x < 0 ? 0.058 * tip * clamp((0.44 - y) / 0.21) ** 2 : 0) -
      Math.sign(x) * 0.118 * corner,
    y +
      0.028 * rise +
      0.015 * rib * Math.sin(Math.PI * hood) * clamp((y - 0.68) / 0.14) +
      cowl +
      upper *
        (-0.022 * hood ** 3 +
          0.009 * hood ** 4 * Math.exp(-(((y - 0.59) / 0.112) ** 2)) +
          0.014 * Math.sin(Math.PI * hood) -
          0.006 * Math.sin(Math.PI * deck)),
    Math.sign(z) * (w * 0.967 - Math.max(0, w - 0.895) * 0.838 - 0.131 * corner + door * crease),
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
        // Blend the bumper return into the quarter panel. A separate
        // normal on each patch otherwise leaves a razor edge in reflection.
        if (key === 'paint' && Math.abs(x) > 1.91 && Math.abs(z) > 0.57 && y < 1.04) {
          const weight =
            clamp((Math.abs(x) - 1.91) / 0.15) * clamp((Math.abs(z) - 0.57) / 0.16) * (1 - Math.abs(ny));
          const contour = Math.hypot(nx, nz);
          nx += weight * (Math.sign(x) * 0.59 * contour - nx);
          nz += weight * (Math.sign(z) * 0.808 * contour - nz);
        }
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
    streams.push({
      key,
      side,
      trunk: !!g.userData.trunk,
      lens: g.userData.lens,
      vertices,
      indices: Array.from(g.index.array),
    });
  }
}
process.stdout.write(JSON.stringify(streams));
