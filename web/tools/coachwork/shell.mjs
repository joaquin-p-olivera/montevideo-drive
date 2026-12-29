import { mix, steps, vec, PI, sin, cos, abs, exp, dark, seal, chrome, satin } from './mesh.mjs';
import { openBed, cargoSide, cargoDoors, slider } from './utility.mjs';
import { profiles as designs } from '../../src/distant-cars.js';

export function shell(shop, type, t) {
  const { hero } = shop,
    { foot, crown, post, slope, rake, waist } = designs[type];
  const pickup = type === 'pickup',
    van = type === 'van',
    wagon = type === 'wagon';
  const fleet = pickup || van || wagon;
  const suv = type === 'suv' || pickup,
    sedan = type === 'sedan';
  const l = t.L / 2,
    w = t.W / 2,
    a = t.wb / 2,
    r = t.r,
    low = designs[type].low;
  const end = l - 0.165;
  const arch = r + (suv ? 0.062 : 0.054);
  const bottom = (x) => low + 0.053 * (x / end) ** 6;
  const top = (x) =>
    pickup && x < 0
      ? waist
      : waist -
        0.042 * x -
        0.122 * Math.max(0, x / end) ** 4 -
        0.063 * Math.max(0, -x / end) ** 4 +
        0.021 * exp(-(((x - a) / 0.35) ** 2));
  const flank = (x, y, normal = false) => {
    const h = (y - bottom(x)) / (top(x) - bottom(x));
    const d = abs(x) - a;
    const wheel = exp(-((d / 0.46) ** 2));
    const inset = 0.028 * exp(-(((h - 0.29) / 0.17) ** 2)) * (1 - wheel);
    if (normal) {
      // The narrow style lines below are smaller than the spacing of
      // normals on the street mesh. Smooth them in the reflection only.
      return (
        w - 0.085 * (x / end) ** 10 - 0.086 * (1 - h) ** 5 - 0.073 * h ** 8 + 0.021 * wheel - 0.33 * inset
      );
    }
    return (
      w -
      0.085 * (x / end) ** 10 -
      0.086 * (1 - h) ** 5 -
      0.073 * h ** 8 +
      0.021 * wheel -
      0.015 * exp(-(((h - 0.767 - 0.022 * x) / 0.049) ** 2)) -
      inset +
      0.009 * exp(-(((h - 0.185 - 0.047 * x) / 0.04) ** 2))
    );
  };
  const side = (x, y, s) => vec(x, y, s * flank(x, y));
  const crownLift = 0.037;
  // End panels bow in plan and tuck back under the bumper.
  const face = (s, f, h, raise = 0) => {
    const x = end * s,
      y = mix(bottom(x), top(x), h) + crownLift * (1 - f * f) * h;
    const shoulder = s < 0 ? 0.046 : 0.068;
    const scoop = s < 0 ? 0.038 * exp(-(((h - 0.46) / 0.17) ** 2)) : 0;
    const roll = 0.165 - 0.111 * (1 - h) ** 4 - shoulder * h ** 5 - scoop;
    return vec(x + s * (roll * (1 - f ** 4) + raise), y, f * flank(x, mix(bottom(x), top(x), h)));
  };
  const xs = [-end];
  for (const axle of [-a, a]) {
    const start = xs.at(-1);
    for (const f of steps(hero ? 14 : 6).slice(1)) xs.push(mix(start, axle - arch, f));
    for (const f of steps(hero ? 38 : 16).slice(1)) xs.push(axle - arch * cos(PI * f));
  }
  const stop = xs.at(-1);
  for (const f of steps(hero ? 14 : 6).slice(1)) xs.push(mix(stop, end, f));
  const base = (x) => {
    const d = abs(abs(x) - a);
    return d > arch + 0.00001 ? bottom(x) : r + Math.sqrt(Math.max(0, arch * arch - d * d));
  };
  const skirt = (x, f, s) => side(x, mix(base(x), top(x), f), s);
  const paint = 0xffffff;
  for (const s of [-1, 1]) {
    // Cut through the sheet at the wells. Connect the ends to the rocker
    // with short vertical sections so a steering tyre stays inside the liner.
    const X = xs.flatMap((x) => {
      const d = abs(x) - a;
      if (abs(abs(d) - arch) > 0.00001) return [[x, false]];
      // Ease the arch down to the rocker across a short bevel, not a
      // pair of overlapping columns of vertices on a single lateral plane.
      const stop = fleet ? x + Math.sign(d * x) * 0.016 : x;
      return d * x > 0
        ? [
            [stop, true],
            [x, false],
          ]
        : [
            [x, false],
            [stop, true],
          ];
    });
    const samples = X.map((_, i) => i / (X.length - 1));
    const sheet = shop.patch('paint', paint, samples, hero ? 22 : 8, s < 0, (u, v) => {
      const [x, down] = X[Math.round(u * (X.length - 1))];
      return down ? side(x, mix(bottom(x), top(x), v), s) : skirt(x, v, s);
    });
    const joints = [];
    const pos = sheet.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      // Sample the continuous panel normal, not the thin diagonal facets
      // joining the two ends of each wheel cutout. This keeps highlights
      // smooth along the shoulder even with the cheaper street tessellation.
      if (fleet) {
        const dx = flank(x + 0.001, y, true) - flank(x - 0.001, y, true);
        const dy = flank(x, y + 0.001, true) - flank(x, y - 0.001, true);
        const normal = vec(-dx, -dy, s * 0.002).normalize();
        sheet.attributes.normal.setXYZ(i, normal.x, normal.y, normal.z);
      }
      const rear = pickup ? x - foot[0] : van ? (s > 0 ? x + 1.184 : 10) : x + a + 0.023 - 0.3 * (1 - y) ** 2;
      joints.push(x - post + 0.033 * (1 - y), rear, x - foot[1] + 0.103 + 0.082 * (1 - y));
    }
    sheet.userData.joints = joints;
    for (const axle of [-a, a]) {
      const lip = (u, v) => {
        const angle = PI * u,
          R = arch + v * (suv ? 0.044 : 0.022);
        const x = axle + R * cos(angle),
          y = r + R * sin(angle);
        const p = side(x, y, s);
        p.z += s * (0.01 + 0.012 * sin(PI * v));
        return p;
      };
      if (pickup)
        for (const edge of [0, 1]) {
          const direction = edge ? -1 : 1;
          shop.patch('body', 0x26282c, 2, 2, [0, 0, s], (u, v) => {
            const p = lip(edge, u);
            const x = p.x + direction * (1 - v) * 0.014;
            const q = side(x, mix(bottom(x), p.y, v), s);
            q.z += s * (0.01 + 0.012 * sin(PI * u));
            return q;
          });
        }
      const n = hero ? 40 : 16;
      shop.patch(
        suv ? 'body' : 'paint',
        suv ? 0x26282c : paint,
        n,
        hero ? 5 : pickup ? 2 : 1,
        [0, 0, s],
        lip
      );
      shop.patch('body', dark, n, 1, [0, -1, 0], (u, v) => {
        const p = lip(u, 0);
        p.z -= s * 0.36 * v;
        return p;
      });
      shop.patch('body', seal, n, 1, [0, 0, s], (u, v) => {
        const p = lip(u, 0);
        return vec(p.x, mix(0.163, p.y, v), s * (w - 0.3));
      });
    }
    shop.patch('body', suv ? 0x222429 : dark, hero ? 18 : 4, 2, [0, 0, s], (u, v) => {
      const x = mix(-a + arch, a - arch, u),
        p = side(x, low + 0.009 + v * (suv ? 0.074 : 0.034), s);
      p.z += s * 0.018;
      return p;
    });
    // Bumper return, tapered tail-light wings and a rising sill. The
    // diffuser continues around both corners, into the rear wheel opening.
    for (const sign of [-1, 1]) {
      const band = sign === 1 ? 0.744 : suv ? 0.772 : 0.808;
      const thickness = 0.75 * (sedan ? 0.84 : 1) * (sign > 0 ? 0.202 : 0.229);
      const lens = sign === 1 ? 'front' : 'rear';
      const sweep = (u, v, offset) => {
        const x = sign * (end - u * (sign > 0 ? 0.194 : suv ? 0.32 : 0.24));
        const q = band + 0.064 * u + thickness * (v - 0.52) * (1 - 0.79 * u);
        const p = side(x, mix(bottom(x), top(x), q), s);
        p.z += s * offset;
        return p;
      };
      // Join the outward-facing lenses and skirt to the end panels.
      // Keep the bezel visible when looking along either side of the car.
      const corner = (key, color, depth, v0, v1, offset) => {
        shop.patch(key, color, 2, hero ? 6 : 3, [sign, 0, s], (u, v) => {
          const q = mix(v0, v1, v);
          const a = face(sign, s, q, depth);
          const b = side(sign * end, mix(bottom(end * sign), top(end * sign), q), s);
          b.z += s * offset;
          return a.lerp(b, u);
        });
      };
      corner('body', dark, 0.015, 0.002, suv ? 0.212 : 0.134, 0.011);
      corner('body', seal, 0.016, band - 0.52 * thickness, band + 0.48 * thickness, 0.009);
      corner(
        lens,
        sign > 0 ? 0xf7eed5 : 0xed1d25,
        0.031,
        band + 0.13 * thickness,
        band + 0.27 * thickness,
        0.014
      );
      shop.patch('body', sign > 0 ? 0x343638 : 0x630a0b, hero ? 13 : 5, 3, [0, 0, s], (u, v) =>
        sweep(u, v, 0.009)
      );
      shop.patch(lens, sign > 0 ? 0xf7eed5 : 0xed1d25, hero ? 13 : 5, 1, [0, 0, s], (u, v) =>
        sweep(0.9 * u, 0.65 + 0.14 * v, 0.014)
      );
      shop.patch('body', dark, hero ? 12 : 4, 2, [0, 0, s], (u, v) => {
        const x = sign * mix(end, a + arch, u);
        const p = side(x, bottom(x) + v * mix((top(x) - bottom(x)) * (suv ? 0.212 : 0.134), 0.026, u), s);
        p.z += 0.011 * s;
        return p;
      });
    }
    if (hero) {
      // Bevel the cladding at both ends of the rocker.
      shop.tube(
        'body',
        suv ? satin : dark,
        0.007,
        steps(18).map((u) => {
          const x = mix(-a + arch, a - arch, u);
          const p = side(x, low + (suv ? 0.061 : 0.036), s);
          p.z += s * 0.021;
          return p;
        })
      );
    }
    if (van) slider(shop, s, side, top, post);
    const handles = van
      ? s > 0
        ? [post + 0.16, post - 0.16]
        : [post + 0.16]
      : [post + 0.16, pickup ? foot[0] + 0.17 : -a + 0.24];
    for (const x of handles) {
      const y = top(x) - 0.125,
        p = side(x, y, s);
      shop.oval('body', dark, p, 0.092, 0.022, 0.014, -0.04, hero ? 16 : 6);
      p.z += s * 0.016;
      shop.oval(van ? 'body' : 'paint', van ? 0x363a3f : paint, p, 0.084, 0.014, 0.019, -0.04, hero ? 16 : 6);
    }
  }
  // Tuck the GT floor inside the rear valance. A full-width horizontal
  // sheet below the exhaust exposes its lit back face through the diffuser.
  shop.patch('body', dark, 2, 2, [0, -1, 0], (u, v) => {
    const rear = hero && sedan ? Math.max(0, 1 - 2 * u) : 0;
    return vec(end * (2 * u - 1) + 0.15 * rear, low + 0.11 * rear, w * (2 * v - 1) * (0.87 - 0.22 * rear));
  });
  // Each edge is shared by the roof, side daylight opening and windshield.
  const edge = (k, v) =>
    mix(foot[k], crown[k], v) + (k ? 1 : -1) * (!k && (pickup || van) ? 0.013 : 0.06) * sin(PI * v);
  const cabin = (u, v) => {
    const x = mix(edge(0, v), edge(1, v), u);
    const edgeHeight = t.H - 0.052 - (van ? 0.066 : sedan ? 0.194 : suv ? 0.106 : 0.176) * (u - 0.55) ** 2;
    const y = mix(top(x), edgeHeight, v) + 0.036 * sin(PI * v);
    // Round the roof shoulder over the last centimetres of the pillars.
    const z = mix(flank(x, top(x)), w - rake, v) + 0.036 * sin(PI * v) - (fleet ? 0.047 * v ** 16 : 0);
    return vec(x, y, z);
  };
  const wind = (k, f, v) => {
    const p = cabin(k, v);
    p.x += (k ? 1 : -1) * (0.118 - 0.056 * v) * (1 - f * f);
    if (fleet) p.x += (k ? 1 : -1) * 0.037 * (v - v ** 14) * (1 - f * f);
    p.z *= f;
    p.y += mix(crownLift, 0.052, v) * (1 - f * f);
    return p;
  };
  shop.patch('paint', paint, hero ? 26 : 8, hero ? 20 : 6, [0, 1, 0], (u, v) => {
    const f = 2 * v - 1,
      p = cabin(u, 1);
    p.x += (2 * u - 1) * 0.062 * (1 - f * f);
    p.z *= f;
    p.y += 0.052 * (1 - f * f);
    return p;
  });
  if (van && hero) {
    // Stiffening ribs pressed into the long cargo roof.
    for (const f of [-0.68, -0.34, 0, 0.34, 0.68]) {
      shop.patch('paint', paint, 16, 6, [0, 1, 0], (u, v) => {
        const z = f + 0.061 * (2 * v - 1);
        const p = cabin(0.041 + 0.716 * u, 1);
        p.z *= z;
        p.y += 0.052 * (1 - z * z) + 0.011 * sin(PI * v) * Math.min(1, 16 * u, 16 * (1 - u));
        return p;
      });
    }
  }
  for (const k of [0, 1]) {
    const s = k ? 1 : -1;
    const seg = hero ? 36 : 12;
    shop.patch('paint', paint, seg, hero ? 21 : 6, [s, 0, 0], (u, v) => face(s, u * 2 - 1, v));
    const deck = (u, v) => {
      const f = u * 2 - 1;
      const p = wind(k, f, 0).lerp(face(s, f, 1), v);
      const x = mix(foot[k], s * end, v);
      const curve = top(x) - mix(top(foot[k]), top(s * end), v);
      p.y += curve + sin(PI * v) * (0.019 * (1 - f * f) + 0.016 * exp(-(((abs(f) - 0.72) / 0.1) ** 2)));
      p.z += f * (flank(x, top(x)) - mix(flank(foot[k], top(foot[k])), flank(s * end, top(s * end)), v));
      return p;
    };
    if (pickup && !k) openBed(shop, deck);
    else shop.patch('paint', paint, seg, hero ? 14 : 6, [0, 1, 0], deck);
    if (!k && van) {
      cargoDoors(shop, wind, face, deck);
      continue;
    }
    if (fleet && !hero && k) {
      for (const f of [0.096, 0.904])
        shop.tube(
          'body',
          dark,
          0.004,
          steps(7).map((v) => deck(f, v))
        );
      for (const f of [-0.989, 0.989])
        shop.tube(
          'body',
          seal,
          0.012,
          steps(6).map((v) => wind(k, f, 0.986 * v))
        );
    }
    if (hero) {
      for (const f of [0.099, 0.901]) {
        shop.tube(
          'body',
          dark,
          0.003,
          steps(18).map((v) => deck(f, v))
        );
      }
      // Bonded glazing, edge seals and lower wiper blades.
      for (const f of [-0.989, 0.989]) {
        shop.tube(
          'body',
          seal,
          0.012,
          steps(16).map((v) => wind(k, f, v))
        );
      }
      for (const f of k ? [-0.33, 0.5] : [0.13]) {
        shop.tube(
          'body',
          dark,
          0.011,
          steps(14).map((u) => {
            const p = wind(k, f + (u - 0.5) * 0.76, 0.118 + 0.043 * u + 0.022 * sin(PI * u));
            p.x += s * 0.012;
            p.y += 0.008;
            return p;
          })
        );
      }
      shop.tube(
        'body',
        dark,
        0.004,
        steps(30).map((u) => deck(0.096 + 0.808 * u, 0.956))
      );
    }
    const panes = [0, 0.044, 0.079, 0.914, 0.962, 1];
    // Black frit, painted header and cowl around the compound-curved panes.
    for (let j = 0; j < 5; j++) {
      const key = ['paint', 'body', 'glass', 'body', 'paint'][j];
      shop.patch(
        key,
        key === 'paint' ? paint : key === 'glass' ? 0xb1bec6 : seal,
        hero ? 24 : 10,
        j === 2 ? (hero ? 14 : 6) : 1,
        [s, 1, 0],
        (u, v) => wind(k, 2 * u - 1, mix(panes[j], panes[j + 1], v))
      );
    }
    if (!k && !sedan && !pickup) {
      const foil = (u, v) => {
        const f = (2 * u - 1) * 0.99;
        const p = wind(0, f, 0.95 + 0.043 * v);
        p.x -= (0.145 - 0.031 * f * f) * sin((v * PI) / 2);
        p.y += 0.019 * sin(PI * v);
        return p;
      };
      const span = hero ? 28 : 10;
      shop.patch('paint', paint, span, 4, [-1, 1, 0], foil);
      shop.patch('body', dark, span, 2, [0, -1, 0], (u, v) => {
        const p = wind(0, (2 * u - 1) * 0.99, 0.908);
        return p.lerp(foil(u, 1), v);
      });
      for (const f of [0, 1])
        shop.patch('paint', paint, 4, 1, [0, 0, 2 * f - 1], (u, v) => {
          const p = wind(0, (2 * f - 1) * 0.99, 0.908 - 0.018 * u);
          return p.lerp(foil(f, u), v);
        });
      shop.tube(
        'rear',
        0xef1712,
        0.013,
        steps(8).map((f) => {
          const p = foil(0.25 + f * 0.5, 0.94);
          p.x -= 0.007;
          return p;
        })
      );
    }
  }
  for (const s of [-1, 1]) {
    const along = (u, v) => {
      const p = cabin(u, v);
      p.z *= s;
      return p;
    };
    if (van) cargoSide(shop, s, along, edge, post);
    else sideWindows(shop, s, along, edge, { suv, sedan, wagon, pickup, slope, post });
    const mirror = along(van ? 0.905 : 0.856, 0.155);
    mirror.z += s * 0.154;
    shop.tube('body', dark, 0.029, [
      along(van ? 0.899 : 0.83, 0.08),
      mirror.clone().add(vec(0.019, -0.032, 0)),
    ]);
    shop.oval('body', dark, mirror, 0.082, 0.066, 0.128);
    shop.oval('paint', paint, mirror.clone().add(vec(0.016, 0.019, 0)), 0.081, 0.053, 0.127);
    shop.oval('glass', chrome, mirror.clone().add(vec(-0.054, 0.004, 0)), 0.034, 0.048, 0.099);
    if ((suv && !pickup) || wagon)
      shop.tube(
        'body',
        satin,
        wagon ? 0.016 : 0.022,
        steps(hero ? 22 : 6).map((u) => {
          const p = along(0.04 + 0.92 * u, 1);
          p.z -= s * 0.055;
          p.y += wagon ? 0.017 + 0.027 * sin(PI * u) : 0.021 + 0.043 * sin(PI * u);
          return p;
        })
      );
  }
  return face;
}

function sideWindows(shop, s, along, edge, { suv, sedan, wagon, pickup, slope, post }) {
  const { hero } = shop,
    paint = 0xffffff;
  const bands = [0, 0.055, 0.103, 0.89, 0.94, 1];
  for (let j = 0; j < 5; j++) {
    // The centre band is divided at the B-post in metric space.
    const divisions =
      j === 2
        ? ['paint', 'body', 'glass', 'body', 'glass', 'body', 'paint']
        : [j === 0 || j === 4 ? 'paint' : 'body'];
    divisions.forEach((key, i) => {
      const color = key === 'paint' ? paint : key === 'glass' ? 0xb9c7cb : j === 1 ? chrome : seal;
      shop.patch(
        key,
        color,
        hero ? 16 : j === 2 ? 4 : 9,
        j === 2 ? (hero ? 14 : 6) : j === 4 && (pickup || wagon) ? 2 : 1,
        [0, 0, s],
        (u, q) => {
          const v = mix(bands[j], bands[j + 1], q);
          if (j !== 2) return along(u, v);
          const length = edge(1, v) - edge(0, v);
          const middle = (post - 0.056 * v - edge(0, v)) / length;
          const back =
            (wagon ? 0.063 : suv ? 0.068 : sedan ? 0.116 : 0.159) + 0.054 * (1 - v) + slope * (1 - v) ** 4;
          const b = [0, back - 0.023, back, middle - 0.058 / length, middle + 0.058 / length, 0.93, 0.95, 1];
          return along(mix(b[i], b[i + 1], u), v);
        }
      );
    });
  }
  if ((suv && !pickup) || wagon) {
    shop.patch('body', seal, 3, hero ? 16 : 4, [0, 0, s], (u, v) => {
      const p = along((wagon ? 0.215 : 0.226) + 0.056 * v + 0.018 * u, 0.102 + 0.79 * v);
      p.z += s * 0.014;
      return p;
    });
  }
  if (hero) {
    shop.tube(
      'body',
      seal,
      0.01,
      steps(22).map((u) => along(u, 0.892))
    );
    shop.tube(
      'body',
      dark,
      0.004,
      steps(22).map((u) => along(u, 0.04))
    );
  }
}
