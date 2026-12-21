import * as T from 'three';
import { mix, steps, vec, PI, sin, cos, dark, seal, chrome, satin } from './mesh.mjs';

export function fascia(shop, type, face) {
  const { hero } = shop,
    suv = type === 'suv',
    sedan = type === 'sedan';
  const pickup = type === 'pickup',
    van = type === 'van',
    wagon = type === 'wagon';
  for (const s of [-1, 1]) {
    const nose = s > 0;
    // Outline a trapezoid on the actual bumper, including the return on
    // the quarter panel. Each layer follows the same crown as the skin.
    function panel(key, color, x0, x1, y0, y1, depth, lean = 0, sweep = 0, n = hero ? 24 : 8, m = 2) {
      shop.patch(key, color, n, m, [s, 0, 0], (u, v) =>
        face(s, mix(x0, x1, u) * (1 + lean * (v - 0.5)), mix(y0, y1, v) + u * sweep, depth)
      );
    }
    panel('body', dark, -1, 1, 0.002, suv || pickup ? 0.212 : 0.134, 0.015, 0, 0, hero ? 44 : 18, 5);
    panel('body', satin, -0.55, 0.55, 0.028, 0.064, 0.024, 0.068);
    if (nose) {
      const grille = (y0, y1, bottom, top, count) => {
        const lean = (2 * (top - bottom)) / (bottom + top),
          extent = (top + bottom) / 2;
        panel('body', suv ? 0x3e4144 : chrome, -extent, extent, y0, y1, 0.013, lean, 0, hero ? 26 : 12, 5);
        panel(
          'body',
          seal,
          -extent + 0.018,
          extent - 0.018,
          y0 + 0.016,
          y1 - 0.016,
          0.018,
          lean,
          0,
          hero ? 26 : 12,
          5
        );
        for (let j = 0; j < count; j++) {
          const v = (j + 0.5) / count,
            y = mix(y0 + 0.025, y1 - 0.034, v),
            reach = mix(bottom, top, v) - 0.026;
          panel(
            'body',
            j === count - 1 ? chrome : 0x42464c,
            -reach,
            reach,
            y,
            y + 0.014,
            0.024,
            0,
            0,
            hero ? 16 : 6,
            1
          );
        }
      };
      if (pickup) {
        grille(0.257, 0.863, 0.477, 0.527, 5);
        // Deep-slotted radiator with a satin lower guard and tow openings.
        for (let i = -4; i <= 4; i++) {
          const x = i * 0.089;
          panel('body', 0x494d50, x - 0.012, x + 0.012, 0.536, 0.826, 0.028, 0, 0, 1, 3);
        }
        panel('body', satin, -0.634, 0.634, 0.047, 0.195, 0.029, 0.202);
        for (const f of [-0.45, 0.45])
          panel('body', seal, f - 0.07, f + 0.07, 0.089, 0.14, 0.038, 0, 0, 3, 1);
        panel('body', chrome, -0.508, 0.508, 0.659, 0.711, 0.03);
        for (const f of [-0.49, 0.49])
          panel('body', chrome, f - 0.028, f + 0.028, 0.257, 0.863, 0.027, 0.098);
      } else if (van) {
        grille(0.195, 0.531, 0.598, 0.533, hero ? 8 : 3);
        grille(0.621, 0.748, 0.439, 0.493, 2);
      } else if (wagon) {
        grille(0.165, 0.364, 0.57, 0.52, 3);
        grille(0.531, 0.801, 0.315, 0.485, 4);
      } else if (suv) grille(0.19, 0.818, 0.377, 0.563, hero ? 12 : 5);
      else if (sedan) {
        grille(0.162, 0.406, 0.58, 0.493, hero ? 5 : 2);
        grille(0.614, 0.81, 0.347, 0.479, hero ? 4 : 2);
      } else {
        grille(0.122, 0.556, 0.431, 0.587, hero ? 7 : 4);
        grille(0.686, 0.753, 0.47, 0.5, 1);
      }
    } else if (van || pickup) {
      const split = van ? 0.705 : 0.753;
      panel('body', seal, -split, split, 0.259, 0.27, 0.016);
      for (const side of [-1, 1]) {
        panel('body', seal, side * split, side * (split + 0.016), 0.26, 1, 0.016, 0, 0, 1, hero ? 15 : 6);
      }
      if (van) {
        panel('body', dark, -0.416, -0.272, 0.47, 0.561, 0.022);
        for (const y of [0.53, 0.894])
          for (const f of [-0.715, 0.715]) panel('body', satin, f - 0.049, f + 0.049, y, y + 0.043, 0.024);
      } else {
        panel('body', dark, -0.171, 0.171, 0.816, 0.887, 0.024);
        panel('body', satin, -0.119, 0.119, 0.859, 0.878, 0.029);
        panel('body', satin, -0.9, 0.9, 0.118, 0.176, 0.032);
      }
    } else {
      panel('body', seal, -0.68, 0.68, 0.268, 0.282, 0.014);
      // Tailgate shut line descends beside the lamps and the licence recess.
      for (const side of [-1, 1]) {
        shop.tube(
          'body',
          0x2c2d2c,
          0.004,
          steps(hero ? 20 : 7).map((v) =>
            face(-1, side * (0.68 + 0.04 * v - 0.15 * sin(v * PI)), 0.27 + 0.72 * v, 0.004)
          )
        );
      }
      if (hero) {
        shop.patch('paint', 0xffffff, 36, 6, [-1, 1, 0], (u, v) => {
          const f = (2 * u - 1) * 0.92;
          return face(-1, f, 0.948 + 0.04 * v, 0.007 + 0.036 * sin(v * PI) * (1 - f * f));
        });
      }
      panel('body', 0x272b30, -0.55, 0.55, 0.622, 0.672, 0.019);
      panel('body', chrome, -0.52, 0.52, 0.64, 0.661, 0.023);
      if (hero)
        for (let i = -3; i <= 3; i++) {
          const p = face(-1, i * 0.052, 0.573, 0.013);
          shop.add('body', new T.BoxGeometry(0.01, 0.018, 0.025).translate(p.x, p.y, p.z), chrome);
        }
    }
    for (const sign of [-1, 1]) {
      if (!nose && (pickup || van)) {
        // Stacked tail lamps leave room for a full-width tailgate.
        const tail = (key, c, y, h, d) =>
          panel(key, c, 0.787 * sign, 0.991 * sign, y, y + h, d, 0, 0, hero ? 12 : 5, hero ? 8 : 3);
        tail('body', seal, 0.455, 0.465, 0.017);
        tail('body', 0x7c1015, 0.473, 0.426, 0.021);
        tail('rear', 0xf32922, 0.677, 0.171, 0.031);
        tail('body', 0xebe7d6, 0.588, 0.064, 0.031);
        tail('rear', 0xdc291c, 0.496, 0.07, 0.031);
        continue;
      }
      const lo = nose ? (suv || pickup ? 0.536 : sedan ? 0.426 : 0.49) : sedan ? 0.376 : 0.455;
      const sweep = nose ? 0.084 : suv ? 0.072 : 0.108;
      const lobe = (key, c, l, r, y0, y1, d, n = hero ? 22 : 6, m = 2) => {
        shop.patch(key, c, n, m, [s, 0, 0], (u, v) => {
          const f = mix(l, r, u),
            v1 = mix(y0, y1, v);
          const extent = (0.75 + 0.36 * sin(f * PI)) * (sedan ? 0.84 : 1);
          const height = (nose ? 0.66 : 0.7) + sweep * f - 0.022 * sin(f * PI);
          return face(s, sign * mix(lo, 1, f), height + (v1 - 0.52) * extent * (nose ? 0.202 : 0.229), d);
        });
      };
      lobe('body', seal, 0, 1, 0, 1, 0.016);
      lobe('body', nose ? 0x46525c : 0x750816, 0.038, 0.968, 0.092, 0.9, 0.022);
      const key = nose ? 'front' : 'rear';
      lobe(key, nose ? 0xf1faff : 0xf61c19, 0.055, 1, 0.65, 0.79, 0.031);
      lobe(key, nose ? 0xbacedd : 0xcb0719, 0.17, 0.854, 0.165, 0.274, 0.03);
      lobe('body', nose ? 0xf89c34 : 0xe4d4b3, 0.805, 0.945, 0.234, 0.53, 0.033, hero ? 10 : 3, 1);
      if (!hero && (pickup || wagon || van) && nose) {
        const p = face(1, sign * mix(lo, 1, 0.44), 0.663, 0.03);
        shop.oval('front', 0xfff2de, p, 0.017, 0.028, 0.048, 0, 8);
      }
      if (hero) {
        for (const u of [0.29, 0.565]) {
          const p = face(
            s,
            sign * mix(lo, 1, u),
            (nose ? 0.626 : 0.663) + sweep * u - 0.022 * sin(u * PI),
            0.023
          );
          shop.oval('body', nose ? chrome : 0x9d1120, p, 0.013, 0.027, 0.049, 0, 16);
          p.x += s * 0.005;
          shop.oval(key, nose ? 0xb4cce1 : 0xb30d12, p, 0.013, 0.02, 0.036, 0, 16);
        }
        lobe('body', chrome, 0.05, 0.92, 0.82, 0.861, 0.031);
      }
      if (nose) {
        panel('body', dark, 0.65 * sign, 0.9 * sign, 0.223, 0.46, 0.019, 0.012, 0.04, hero ? 14 : 5);
        if (hero) {
          for (const y of [0.259, 0.393])
            panel('body', 0x52575e, 0.668 * sign, 0.868 * sign, y, y + 0.017, 0.028, 0, 0.04, 10, 1);
        }
        panel('body', chrome, 0.683 * sign, 0.846 * sign, 0.316, 0.353, 0.032, 0, 0.041, hero ? 12 : 5);
      } else {
        panel('body', 0xa00609, 0.708 * sign, 0.895 * sign, 0.184, 0.23, 0.02, 0, 0.045, hero ? 14 : 5);
        if (hero) {
          const p = face(s, sign * 0.69, 0.094, 0.034);
          shop.oval('body', satin, p, 0.042, 0.033, 0.08);
          p.x -= 0.013;
          shop.oval('body', seal, p, 0.039, 0.025, 0.068);
        }
      }
    }
    const badge = face(s, 0, nose ? 0.714 : pickup ? 0.643 : 0.754, 0.026);
    shop.oval('body', chrome, badge, 0.019, 0.044, 0.06, 0, hero ? 22 : 8);
    shop.oval('body', dark, badge.add(vec(0.007 * s, 0, 0)), 0.016, 0.032, 0.046, 0, hero ? 16 : 8);
    const p = face(s, van && !nose ? 0.258 : 0, nose ? 0.438 : 0.453, nose || van ? 0.035 : 0.021);
    shop.add('body', new T.BoxGeometry(0.017, 0.148, 0.536).translate(p.x, p.y, p.z), seal);
    shop.add(
      'plate',
      new T.PlaneGeometry(0.511, 0.12).rotateY((s * PI) / 2).translate(p.x + s * 0.009, p.y, p.z)
    );
  }
}

// One removable wheel in local coordinates. Tyre shoulders, lip and brake
// rotor are concentric so the contact patch stays at the simulation radius.
export function wheel(shop, type, r) {
  const { hero } = shop;
  const width = type === 'pickup' ? 0.117 : type === 'suv' ? 0.112 : 0.103;
  const alloy =
    type === 'sedan'
      ? 0.696
      : type === 'hatch'
        ? 0.656
        : type === 'pickup'
          ? 0.596
          : type === 'van'
            ? 0.634
            : 0.684;
  function ring(color, a, b, count = hero ? 80 : 24) {
    const out = [a[1] - b[1], 0, a[0] - b[0]];
    shop.patch('wheel', color, count, 1, out, (u, v) => {
      const radius = r * mix(a[0], b[0], v);
      return vec(radius * cos(2 * PI * u), radius * sin(2 * PI * u), width * mix(a[1], b[1], v));
    });
  }
  const profile = hero
    ? [
        [alloy, -0.84],
        [0.87, -0.96],
        [0.959, -0.886],
        [0.99, -0.763],
        [1, -0.58],
        [1, 0.58],
        [0.99, 0.763],
        [0.959, 0.886],
        [0.88, 0.975],
        [0.845, 0.991],
        [0.81, 0.959],
        [alloy, 0.865],
      ]
    : [
        [alloy, -0.86],
        [1, -0.71],
        [1, 0.73],
        [0.916, 0.94],
        [alloy, 0.878],
      ];
  for (let j = 1; j < profile.length; j++) ring(0x1d1f22, profile[j - 1], profile[j]);
  const rotor = (radius, z, c, n = hero ? 48 : 12) => {
    shop.add('wheel', new T.CircleGeometry(radius * r, n).translate(0, 0, width * z), c);
  };
  ring(chrome, [alloy, 0.865], [alloy - 0.047, 0.91]);
  ring(0x474b50, [alloy - 0.047, 0.91], [alloy - 0.047, 0.36]);
  rotor(alloy, 0.38, 0x292a2e);
  const utility = type === 'pickup' || type === 'wagon';
  rotor(0.532, 0.42, utility ? 0x343b41 : satin);
  if (hero) {
    ring(0x969b9f, [0.471, 0.431], [0.467, 0.431]);
    ring(0x484c50, [0.395, 0.431], [0.388, 0.431]);
    rotor(0.31, 0.466, dark);
    for (const i of steps(20).slice(1)) {
      const theta = 2 * PI * i;
      shop.add(
        'wheel',
        new T.CircleGeometry(0.004, 6).translate(
          0.438 * r * cos(theta),
          0.438 * r * sin(theta),
          width * 0.44
        ),
        dark
      );
    }
  }
  if (type === 'van') {
    // Pressed-steel disc with vent holes and a projecting centre cap.
    ring(0x9c9fa4, [alloy - 0.046, 0.53], [0.39, 0.86]);
    rotor(0.394, 0.866, 0xb2b6bd);
    rotor(0.215, 0.882, dark);
    rotor(0.145, 0.894, satin);
    for (let i = 0; i < 12; i++) {
      const theta = (i * PI) / 6;
      shop.add(
        'wheel',
        new T.CircleGeometry(0.016, hero ? 16 : 6).translate(
          0.487 * r * cos(theta),
          0.487 * r * sin(theta),
          0.835 * width
        ),
        dark
      );
    }
    return;
  }
  const count = type === 'hatch' || type === 'pickup' ? 6 : type === 'wagon' ? 8 : 5;
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * PI) / count;
    for (const sign of hero ? [-1, 1] : [0]) {
      const point = (u, v, depth) => {
        const rad = r * mix(0.116, alloy - 0.028, u);
        const theta =
          angle +
          sign * (0.1 + 0.128 * u) +
          (v - 0.5) * mix(hero ? 0.45 : 0.515, hero ? 0.104 : type === 'pickup' ? 0.274 : 0.181, u) +
          u * 0.095;
        return vec(rad * cos(theta), rad * sin(theta), width * (0.93 - 0.25 * sin(PI * u) + depth));
      };
      shop.patch('wheel', chrome, hero ? 6 : 1, 1, [0, 0, 1], (u, v) => point(u, v, 0));
      if (hero)
        for (const edge of [0, 1]) {
          const normal = angle + ((edge ? 1 : -1) * PI) / 2;
          shop.patch('wheel', 0x454c55, 6, 1, [cos(normal), sin(normal), 0], (u, v) =>
            point(u, edge, -0.21 * v)
          );
        }
    }
    if (utility) {
      shop.add(
        'wheel',
        new T.CircleGeometry(0.012, 6).translate(
          0.138 * r * cos(angle),
          0.138 * r * sin(angle),
          0.975 * width
        ),
        dark
      );
    }
    if (hero)
      shop.oval(
        'wheel',
        dark,
        vec(0.137 * r * cos(angle), 0.137 * r * sin(angle), width * 0.962),
        0.008,
        0.008,
        0.005,
        0,
        8
      );
  }
  rotor(0.19, 0.95, 0x939a9e);
  rotor(0.087, 0.965, 0x282f36);
}
