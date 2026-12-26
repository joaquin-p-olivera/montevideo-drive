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
      // A shallow upper slot links both lamp shoulders. The lower grille
      // carries most of the cooling opening below the licence plate.
      strip(seal, 0.546, 0.57, 0.284, 0.017, 0.067, 0.045);
      strip(dark, 0.525, 0.58, 0.242, 0.021, 0.063, 0.044);
      strip(chrome, 0.537, 0.774, 0.033, 0.028, 0.009, 0.043);
      strip(chrome, 0.524, 0.694, 0.018, 0.028, 0.006, 0.046);
      strip(0x0d1216, 0.651, 0.082, 0.271, 0.018, -0.113, 0.019);
      if (lod < 2) {
        for (let i = 0; i < 4; i++)
          strip(0x383e41, 0.652 - 0.013 * i, 0.124 + i * 0.061, 0.012, 0.023, 0, 0.012);
        strip(satin, 0.685, 0.084, 0.015, 0.025, 0, 0.024);
      }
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
        const lens = shop.patch(key, color, [42, 18, 9][lod], near ? 9 : 4, [end, 0, side], (u, v) => {
          const seam = 2 / 3;
          const t = mix(margin, 1, Math.min(1, u / seam));
          const q = mix(margin * 1.55, 1 - margin * 1.55, v);
          const low = front ? 0.617 + 0.049 * t - 0.021 * Math.sin(t * Math.PI) : 0.61 + 0.035 * t;
          const high = front ? 0.817 + 0.082 * t : 0.857 + 0.018 * t;
          const f = mix((front ? 0.516 : 0.542) + 0.078 * (1 - q) ** 4, 1, t);
          const p = face(end, side * f, mix(low, high, q), depth + 0.004 * Math.sin(Math.PI * q));
          const run = Math.max(0, (u - seam) / (1 - seam));
          uv.push([u <= seam ? (0.816 * u) / seam : 0.816 + 0.184 * run, v]);
          if (run) {
            const reach = (front ? 0.287 : 0.258) * (1 - margin) * run;
            const lift = front ? 0.101 : 0.057;
            p.x = end * (2.06 - reach * (0.81 + 0.19 * q));
            p.y += run * (lift - 0.078 * q);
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
        patch('body', seal, 12, 6, (u, v) => [
          side * (0.567 + 0.366 * u - 0.052 * u * (2 * v - 1) ** 4 + 0.067 * v * (1 - u)),
          0.091 + 0.3 * v + 0.041 * u,
          0.018,
        ]);
        if (lod < 2) {
          patch('body', chrome, 10, 1, (u, v) => [
            side * (0.677 + 0.199 * u),
            0.332 + 0.033 * v + 0.047 * u,
            0.026,
          ]);
          const p = face(1, side * 0.79, 0.237, 0.019);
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
