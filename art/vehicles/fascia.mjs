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
      // Radiused chrome surround, inset black grille and recessed lower intake.
      const grille = (color, inset, depth) =>
        patch('body', color, near ? 36 : 16, near ? 16 : 6, (u, v) => {
          const f = 2 * u - 1;
          const span = 0.455 + 0.068 * v - 0.041 * (2 * v - 1) ** 4 - inset;
          return [f * span, 0.555 + inset + (0.354 - 2 * inset) * v + 0.043 * f * f, depth];
        });
      grille(chrome, 0, 0.018);
      grille(0x111619, 0.025, 0.024);
      strip(0x101416, 0.61, 0.116, 0.278, 0.018, -0.202, 0.035);
      if (lod < 2) {
        for (let i = 0; i < 5; i++)
          strip(0x50565b, 0.404 + 0.009 * i, 0.606 + i * 0.057, 0.013, 0.029, 0, 0.034);
        for (let i = 0; i < 3; i++)
          strip(0x363d42, 0.613 - 0.027 * i, 0.153 + i * 0.065, 0.013, 0.023, 0, 0.03);
        strip(satin, 0.65, 0.112, 0.014, 0.025, 0, 0.04);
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
      const lamp = (key, color, start, stop, lo, hi, depth) =>
        patch(key, color, near ? 22 : 8, hi - lo > 0.45 ? 5 : 1, (u, v) => {
          const t = mix(start, stop, u);
          const edge = front ? 0.5 : 0.531;
          const bottom = front ? 0.61 + 0.017 * t + 0.049 * t * t : 0.63 + 0.035 * t;
          const height = front
            ? 0.222 + 0.052 * Math.sin(Math.PI * t) - 0.018 * t
            : 0.206 + 0.047 * Math.sin(Math.PI * t);
          const q = mix(lo, hi, v);
          return [side * mix(edge + 0.068 * (1 - q) ** 3, 1, t), bottom + height * q, depth];
        });
      lamp('body', seal, 0, 1, 0, 1, 0.013);
      lamp('body', front ? 0x98a5aa : 0x85091a, 0.025, 1, 0.073, 0.94, 0.019);
      if (front) {
        lamp('front', 0xe9f2fe, 0.045, 1, 0.79, 0.9, 0.027);
        if (lod < 2) {
          lamp('body', 0x1e2730, 0.065, 0.823, 0.125, 0.774, 0.024);
          lamp('body', 0xf7a233, 0.827, 0.976, 0.166, 0.65, 0.029);
          // Shallow concentric reflector bowls sit behind the eyelid.
          // Work in bumper coordinates so the outboard lamp follows its rake.
          for (const t of [0.25, 0.593]) {
            const ring = (key, color, inner, outer, depth) => {
              patch(key, color, near ? 32 : 14, 1, (u, v) => {
                const angle = u * 2 * Math.PI;
                const r = mix(inner, outer, v);
                return [
                  side * (0.5 + 0.5 * t + r * 0.068 * Math.cos(angle)),
                  0.72 + 0.041 * t + r * 0.085 * Math.sin(angle),
                  depth - 0.005 * v,
                ];
              });
            };
            ring('body', chrome, 0.59, 1, 0.034);
            ring('front', 0x395369, 0.035, 0.6, 0.037);
            if (near) ring('front', 0xb5c6cc, 0.028, 0.31, 0.039);
          }
        }
        patch('body', seal, 12, 6, (u, v) => [
          side * (0.684 + 0.245 * u + 0.03 * (2 * v - 1) ** 4 - 0.046 * v),
          0.177 + 0.246 * v + 0.038 * u,
          0.018,
        ]);
        if (lod < 2) {
          patch('body', chrome, 10, 1, (u, v) => [
            side * (0.663 + 0.227 * u),
            0.369 + 0.029 * v + 0.041 * u,
            0.026,
          ]);
          const p = face(1, side * 0.79, 0.287, 0.019);
          shop.oval('body', satin, p, 0.012, 0.034, 0.045);
          p.x += 0.006;
          shop.oval('front', 0x86929d, p, 0.009, 0.023, 0.031);
        }
      } else {
        lamp('rear', 0xdf1018, 0.045, 1, 0.73, 0.91, 0.026);
        lamp('body', 0xd5d6cc, 0.052, 0.532, 0.17, 0.39, 0.028);
        if (lod < 2) {
          for (const t of [0.591, 0.722, 0.853]) lamp('rear', 0xf92023, t, t + 0.077, 0.148, 0.69, 0.03);
          patch('body', 0xa21916, 12, 1, (u, v) => [
            side * (0.68 + 0.231 * u),
            0.174 + 0.036 * v + 0.025 * u,
            0.02,
          ]);
        }
      }
    }
    // Independent badge and plate frame. Keep the ID readable on the far mesh.
    const p = face(end, 0, front ? 0.742 : 0.774, front ? 0.034 : 0.009);
    shop.oval('body', chrome, p, front ? 0.015 : 0.018, 0.048, 0.048);
    p.x += end * (front ? 0.007 : 0.009);
    shop.oval('body', dark, p, 0.014, 0.036, 0.036);
    const mount = face(end, 0, front ? 0.41 : 0.46, front ? 0.038 : 0.024);
    shop.add('body', Geo.box(0.017, 0.148, 0.536).translate(mount.x, mount.y, 0), seal);
    shop.add(
      'plate',
      Geo.quad(0.511, 0.12)
        .rotateY((end * Math.PI) / 2)
        .translate(mount.x + end * 0.009, mount.y, 0)
    );
  }
}
