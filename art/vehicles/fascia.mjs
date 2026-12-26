// Original compact saloon. Distances across each end are fractions of the
// section at the given height. All layers follow the bumper's compound curve.
import * as Geo from '../../web/src/geometry/index.js';
import { mix, chrome, seal, dark, satin, steps } from '../../web/tools/coachwork/mesh.mjs';

export function fascia(shop, face, lod) {
  const near = lod === 0;
  for (const end of [-1, 1]) {
    const front = end > 0;
    const patch = (key, color, n, m, fn) =>
      shop.patch(key, color, n, m, [end, 0, 0], (u, v) => face(end, ...fn(u, v)));
    const strip = (color, w, y, h, depth, lean = 0, curve = 0) =>
      patch('body', color, near ? 32 : 12, h > 0.1 ? 6 : 1, (u, v) => {
        const f = 2 * u - 1;
        return [f * (w + lean * (v - 0.5)), y + h * v + curve * f * f, depth];
      });
    strip(dark, 1, 0.003, 0.13, 0.015);
    if (front) {
      // Inset centre with a rolled perimeter and three floating louvres.
      // Width is a function of height so the corners turn in before the lip.
      const grille = (color, inset, depth) =>
        patch('body', color, near ? 24 : 9, near ? 10 : 5, (u, v) => {
          const t = 2 * u - 1,
            q = mix(inset, 1 - inset, v);
          const width = 0.366 + 0.141 * q - 0.066 * (1 - q) ** 8 - 0.038 * q ** 10;
          return [t * (width - inset * 0.4), 0.555 + 0.352 * q + 0.048 * t * t, depth];
        });
      grille(seal, 0, 0.013);
      grille(chrome, 0.025, 0.019);
      grille(0x11161a, 0.079, 0.023);
      if (lod < 2)
        for (let j = 0; j < 3; j++) {
          strip(satin, 0.351 + j * 0.033, 0.645 + j * 0.081, 0.014, 0.031, 0.006, 0.038);
        }
      strip(0x101417, 0.562, 0.071, 0.249, 0.018, 0.17, 0.028);
      strip(satin, 0.491, 0.072, 0.014, 0.027, 0, 0.024);
      if (lod < 2)
        for (let j = 0; j < 3; j++)
          strip(0x30353b, 0.494 + j * 0.037, 0.126 + j * 0.071, 0.012, 0.026, 0, 0.026);
    } else {
      strip(seal, 0.642, 0.298, 0.011, 0.012);
      strip(chrome, 0.51, 0.63, 0.025, 0.021, 0, 0.012);
      for (const side of [-1, 1]) {
        shop.tube(
          'body',
          0x363333,
          0.004,
          steps(20).map((v) =>
            face(-1, side * (0.641 - 0.091 * Math.sin(Math.PI * v) + 0.042 * v), 0.3 + 0.694 * v, 0.006)
          )
        );
      }
    }
    for (const side of [-1, 1]) {
      const lamp = (key, color, margin, depth) => {
        const uv = [];
        // The last third turns onto the wing. Use a common seam station
        // for bezel, glass and reflector so no daylight shows at the corner.
        const lens = shop.patch(key, color, [42, 15, 9][lod], near ? 7 : 3, [end, 0, side], (u, v) => {
          const seam = 2 / 3;
          const t = mix(margin, 1, Math.min(1, u / seam));
          const q = mix(margin * 1.55, 1 - margin * 1.55, v);
          const low = front
            ? 0.662 + 0.033 * t + 0.027 * Math.exp(-(((t - 0.406) / 0.139) ** 2))
            : 0.566 + 0.07 * t;
          const high = front ? 0.864 + 0.077 * t - 0.056 * (1 - t) ** 4 : 0.853 + 0.056 * t;
          const f = mix((front ? 0.472 : 0.519) + 0.074 * (1 - q) ** 3 + 0.025 * q ** 9, 1, t);
          const p = face(end, side * f, mix(low, high, q), depth + 0.004 * Math.sin(Math.PI * q));
          const run = Math.max(0, (u - seam) / (1 - seam));
          uv.push([u <= seam ? (0.816 * u) / seam : 0.816 + 0.184 * run, v]);
          if (run) {
            const reach = (front ? 0.339 : 0.292) * (1 - margin) * run;
            const lift = front ? 0.123 : 0.081;
            p.x = end * (2.06 - reach * (0.689 + 0.311 * q - 0.049 * q ** 9));
            p.y += run * (lift - (front ? 0.082 : 0.081) * q);
            p.z = side * (shop.wing(p.x, p.y) + depth * 0.68);
          }
          return p;
        });
        // Surface sampling for winding precedes the indexed grid.
        if (margin) lens.userData.lens = uv.slice(-lens.attributes.position.count);
      };
      lamp('body', seal, 0, 0.012);
      lamp(front ? 'front' : 'rear', 0xffffff, 0.042, 0.02);
      if (front) {
        // Separate recessed fog pockets with a rising daytime strip.
        const pocket = (color, d, w) =>
          patch('body', color, 10, 6, (u, v) => [
            side * (0.773 + 0.082 * v + (u - 0.5) * w * (1 - 0.39 * (2 * v - 1) ** 4)),
            0.115 + 0.251 * v + 0.025 * u,
            d,
          ]);
        pocket(satin, 0.013, 0.304);
        pocket(seal, 0.021, 0.266);
        if (lod < 2) {
          patch('body', chrome, 12, 1, (u, v) => [
            side * (0.657 + 0.311 * u),
            0.35 + 0.029 * v + 0.069 * u - 0.067 * (1 - u) ** 5,
            0.029,
          ]);
          const p = face(1, side * 0.812, 0.233, 0.024);
          shop.oval('body', satin, p, 0.012, 0.034, 0.045);
          p.x += 0.006;
          shop.oval('front', 0x86929d, p, 0.009, 0.023, 0.031);
        }
      } else {
        if (lod < 2) {
          patch('body', 0xa21916, 12, 1, (u, v) => [
            side * (0.68 + 0.231 * u),
            0.174 + 0.036 * v + 0.025 * u,
            0.02,
          ]);
        }
      }
    }
    // Independent badge and plate frame. Keep the ID readable on the far mesh.
    const p = face(end, 0, front ? 0.753 : 0.774, front ? 0.034 : 0.009);
    shop.oval('body', chrome, p, front ? 0.015 : 0.018, 0.048, 0.048);
    p.x += end * (front ? 0.007 : 0.009);
    shop.oval('body', dark, p, 0.014, 0.036, 0.036);
    const mount = face(end, 0, front ? 0.465 : 0.46, front ? 0.038 : 0.024);
    shop.add('body', Geo.box(0.017, 0.148, 0.536).translate(mount.x, mount.y, 0), seal);
    shop.add(
      'plate',
      Geo.quad(0.511, 0.12)
        .rotateY((end * Math.PI) / 2)
        .translate(mount.x + end * 0.009, mount.y, 0)
    );
  }
}
