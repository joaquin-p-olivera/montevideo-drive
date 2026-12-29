// Each rail runs from the cowl/deck to a tangent on the crown. The same
// rail is the boundary of the side frame, screen and painted roof return.
import { mix, vec, chrome, seal, steps } from '../../web/tools/coachwork/mesh.mjs';

const paint = 0xffffff;
export function glazing(shop, spec, car, lod, design) {
  const { foot, crown, waist } = spec;
  const { H, L, W, wb } = car;
  const end = L / 2 - 0.165;
  const base = (x) =>
    waist -
    0.042 * x -
    0.122 * Math.max(0, x / end) ** 4 -
    0.063 * Math.max(0, -x / end) ** 4 +
    0.021 * Math.exp(-(((x - wb / 2) / 0.35) ** 2));
  const shoulder = (x) =>
    W / 2 - 0.085 * (x / end) ** 10 - 0.073 + 0.021 * Math.exp(-(((Math.abs(x) - wb / 2) / 0.46) ** 2));
  const edge = (k, v) => mix(foot[k], crown[k], v);
  const reach = (v) => v + 0.14 * v * (1 - v) + 0.8 * v ** design.bend * (1 - v);
  const height = (u) => H - 0.046 - 0.055 * (u - 0.56) ** 2;
  const rail = (x, v) => {
    const u = (x - edge(0, v)) / (edge(1, v) - edge(0, v));
    const h = reach(v);
    return vec(
      x,
      mix(base(x), height(u), h),
      mix(shoulder(x), design.half, h) + 0.013 * Math.sin(Math.PI * h) - 0.029 * v ** 9
    );
  };
  const ridge = (u, f) => {
    const p = rail(mix(crown[0], crown[1], u), 1);
    p.z *= f;
    p.y += 0.046 * (1 - f ** 2);
    return p;
  };
  const screen = (k, f, v) => {
    const p = rail(edge(k, v), v);
    p.x += (2 * k - 1) * 0.118 * (1 - v) * (1 - f * f);
    p.z *= f;
    p.y += mix(0.037, 0.046, reach(v)) * (1 - f * f);
    return p;
  };
  const n = [30, 13, 9][lod];
  shop.patch('paint', paint, [14, 6, 3][lod], n, [0, 1, 0], (u, v) => ridge(u, 2 * v - 1));
  for (const k of [0, 1]) {
    const s = 2 * k - 1;
    const bottom = k ? design.bottom : 0.063;
    const top = k ? design.header : 0.725;
    // Rounded corners are cut in the glass itself. The surrounding frit
    // and A/C pillars fill the remaining span out to the side rail.
    const pane = (q) =>
      k
        ? design.width - 0.021 * q - 0.065 * q ** 9 - 0.017 * (1 - q) ** 8
        : 0.938 - 0.055 * q - 0.055 * q ** 8;
    const strip = (key, color, v0, v1, left, right, cols, rows) =>
      shop.patch(key, color, cols, rows, [s, 1, 0], (u, q) =>
        screen(k, mix(left(q), right(q), u), mix(v0, v1, q))
      );
    const band = (key, color, start, stop, rows) =>
      strip(
        key,
        color,
        start,
        stop,
        () => -1,
        () => 1,
        n,
        rows
      );
    const surround = (v0, v1, bound) => {
      const sideWidth = pane(bound);
      strip(
        'body',
        seal,
        v0,
        v1,
        () => -sideWidth,
        () => sideWidth,
        n,
        1
      );
      for (const side of [-1, 1])
        strip(
          'paint',
          paint,
          v0,
          v1,
          () => side * sideWidth,
          () => side,
          1,
          1
        );
    };
    band('paint', paint, 0, bottom - 0.032, 1);
    surround(bottom - 0.032, bottom, 0);
    const rows = [18, 8, 4][lod];
    strip('glass', 0xb1bec6, bottom, top, (q) => -pane(q), pane, n, rows);
    for (const side of [-1, 1]) {
      strip(
        'body',
        seal,
        bottom,
        top,
        (q) => side * pane(q),
        (q) => side * (pane(q) + 0.026),
        1,
        rows
      );
      strip(
        'paint',
        paint,
        bottom,
        top,
        (q) => side * (pane(q) + 0.026),
        () => side,
        2,
        rows
      );
    }
    surround(top, top + 0.025, 1);
    band('paint', paint, top + 0.025, 1, [10, 5, 3][lod]);
    if (k && lod < 2) {
      const mount = screen(1, 0, top + 0.01);
      mount.x -= 0.009;
      shop.tube('body', seal, 0.012, [vec(0.285, 1.275, 0), mount]);
    }
    if (!lod)
      for (const offset of k ? [-0.33, 0.49] : [0.1]) {
        shop.tube(
          'body',
          seal,
          0.007,
          steps(12).map((u) => {
            const p = screen(
              k,
              offset + (u - 0.5) * 0.76,
              bottom + 0.023 + 0.035 * u + 0.02 * Math.sin(Math.PI * u)
            );
            p.x += s * 0.008;
            p.y += 0.006;
            return p;
          })
        );
      }
  }
  for (const side of [-1, 1]) {
    const span = (key, color, v0, v1, left, right, cols, rows, offset = 0) =>
      shop.patch(key, color, cols, rows, [0, 0, side], (u, q) => {
        const v = mix(v0, v1, q),
          p = rail(mix(left(v), right(v), u), v);
        p.z = (p.z + offset) * side;
        return p;
      });
    const a = (v) => edge(1, v),
      c = (v) => edge(0, v),
      b = (v) => -0.21 - 0.067 * v;
    const band = (key, color, start, stop, rows) => span(key, color, start, stop, c, a, n, rows);
    band('paint', paint, 0, 0.041, 1);
    band('body', chrome, 0.041, 0.059, 1);
    band('body', seal, 0.059, 0.082, 1);
    const upper = 0.836;
    const q = (v) => (v - 0.082) / (upper - 0.082);
    const rear = (v) => c(v) + 0.106 + 0.334 * (1 - q(v)) ** 2 + 0.021 * q(v) ** 5;
    const front = (v) => a(v) - 0.062 - 0.09 * q(v) ** 6;
    const pieces = [
      ['paint', paint, c, 4],
      ['body', seal, (v) => rear(v) - 0.022, 2],
      ['body', 0x212329, rear, 3],
      ['glass', 0xabc1c8, (v) => rear(v) + 0.022 + 0.012, 10],
      ['body', 0x141619, (v) => b(v) - 0.049, 3],
      ['glass', 0xabc1c8, (v) => b(v) + 0.049, 12],
      ['body', seal, (v) => front(v) - 0.025 - 0.111 * Math.max(0, 1 - 3 * q(v)), 4],
      ['paint', paint, front, 2],
    ];
    for (let i = 0; i < pieces.length; i++) {
      const [key, color, left, count] = pieces[i];
      span(key, color, 0.082, upper, left, pieces[i + 1]?.[2] ?? a, count, [18, 8, 4][lod]);
    }
    // Fixed rear quarter light, divided from the moving door glass.
    if (lod < 2)
      span(
        'body',
        seal,
        0.082,
        upper,
        (v) => -0.942 + 0.257 * q(v),
        (v) => -0.92 + 0.257 * q(v),
        1,
        8,
        0.005
      );
    if (!lod) {
      span(
        'body',
        chrome,
        0.082,
        upper,
        (v) => rear(v) - 0.038,
        (v) => rear(v) - 0.022,
        1,
        18,
        0.002
      );
      span('body', chrome, 0.082, upper, front, (v) => front(v) + 0.012, 1, 18, 0.002);
      span(
        'body',
        chrome,
        upper + 0.03,
        upper + 0.05,
        () => rear(upper) - 0.038,
        () => front(upper) + 0.012,
        22,
        1,
        0.002
      );
    }
    const left = rear(upper),
      right = front(upper);
    span('paint', paint, upper, upper + 0.03, c, () => left, 2, 1);
    span(
      'body',
      seal,
      upper,
      upper + 0.03,
      () => left,
      () => right,
      n,
      1
    );
    span('paint', paint, upper, upper + 0.03, () => right, a, 2, 1);
    band('paint', paint, upper + 0.03, 1, [8, 3, 2][lod]);
  }
}
