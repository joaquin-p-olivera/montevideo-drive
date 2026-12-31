import { entrances } from './bus-doors.js';
import * as Geo from './geometry/index.js';

// Stations estimated from the supplied front and three-quarter fleet photos.
// Keep the running gear and contact rectangle common to the Rivera service.
const black = 0x10151d,
  red = 0xdb1720,
  steel = 0xabb6bf,
  amber = 0xff8c19;
const lerp = Geo.scalar.lerp;
export function nose(electric, z, y, d = 0) {
  const rake = Math.max(0, y - 1.08) * (electric ? 0.074 : 0.062);
  // The LED cassette is flat. Blend the curved lower windscreen into
  // its mounting plane, turning the last few centimetres into the pillar.
  const header = Geo.scalar.clamp((y - 1.52) / 0.946, 0, 1);
  const edge = Math.max(0, (Math.abs(z) - 0.98) / 0.08);
  const bow = lerp((electric ? 0.15 : 0.142) * z * z, 0.064 + 0.071 * edge, header);
  return [
    5.926 -
      rake -
      bow -
      0.078 * Math.max(0, (0.48 - y) / 0.19) ** 1.6 -
      0.082 * Math.max(0, (y - 2.95) / 0.29) ** 2 +
      d,
    y,
    z,
  ];
}
export const flank = (y) =>
  1.247 - 0.021 * Math.max(0, y - 1.28) - 0.144 * Math.max(0, (y - 2.74) / 0.5) ** 1.55;
export function cutcsaShell({ near, electric: e, patch: grid, add, box, steps }) {
  // All panels, including the corner returns, share the same transverse
  // roof section. Start the roll above the flat passenger display.
  const patch = (us, vs, point, ...finish) =>
    grid(
      us,
      vs,
      (u, v) => {
        const p = point(u, v);
        if (p[1] > 2.97) {
          const roll = Math.min(1, (p[1] - 2.97) / 0.27);
          const width = Math.min(1, Math.abs(p[2]) / 1.06);
          p[1] -= roll * (0.06 * width ** 2 + 0.093 * width ** 8);
        }
        return p;
      },
      ...finish
    );
  const navy = e ? 0x132956 : 0x192644,
    paint = e ? 0xb1d7f1 : 0xe6e8e4;
  const unit = [0, 1],
    sides = [-1, 1],
    zs = [-1.06, ...steps(near ? 10 : 4, -0.98, 0.98), 1.06];
  const face = (z, y, d) => nose(e, z, y, d);
  const sill = (z) => (e ? 1.018 : 1.213) + (e ? 0.115 : 0.127) * z ** 4;
  const shoulder = (z) => (e ? 0.726 + 0.125 * z ** 4 : 0.762 + 0.043 * z * z);
  const strip = (a, b, color, d = 0, key = 'body', xs = zs) =>
    patch(xs, unit, (z, t) => face(z, lerp(a(z), b(z), t), d), true, color, key);
  const row = (y1, y2, color, d = 0, key = 'body') =>
    strip(
      () => y1,
      () => y2,
      color,
      d,
      key
    );
  row(0.29, 0.348, 0x10192b);
  row(0.348, 0.48, navy);
  row(0.48, 0.573, navy);
  strip(() => 0.573, shoulder, e ? 0x111e3a : navy);
  strip(shoulder, sill, paint);
  if (near) {
    // Recessed cooling slot, bumper reveal and rolled insert below the grille.
    const slot = (z) => 0.518 + 0.069 * z * z;
    strip(slot, (z) => slot(z) + 0.023, 0x090f1b, 0.021, 'body', steps(10, -0.796, 0.796));
    strip((z) => slot(z) - 0.008, slot, 0x394b65, 0.022, 'body', steps(10, -0.796, 0.796));
    for (const side of sides) {
      patch(
        [0.38, 0.46, 0.55, 0.7, 0.88, 1],
        [0, 0.009],
        (y, t) => face(side * (0.53 + 0.053 * y + t), y, 0.023),
        side < 0,
        0x424c5e
      );
    }
  }
  strip(sill, (z) => sill(z) + 0.052, black, 0.004);
  strip(
    (z) => sill(z) + 0.052,
    () => 2.484,
    0xffffff,
    0.004,
    'glass'
  );
  const crown = () => (e ? 2.951 : 2.97);
  strip(() => 2.484, crown, black);
  for (const side of sides) {
    // Painted pillars taper around the straight top edge of the sign.
    patch(
      [0, 1],
      [2.484, 2.89, crown()],
      (t, y) => face(side * lerp((e ? 1.025 : 1.043) - 0.081 * (y - 2.484), 1.06, t), y, 0.009),
      side > 0,
      paint
    );
  }
  strip(crown, () => 3.08, paint);

  row(3.08, 3.174, paint);
  row(3.174, 3.24, paint);
  // Red arc narrows into the posts. The diesel has a straight centre section.
  const line = (z) =>
    e ? 0.838 + 0.193 * z * z : 0.901 + 0.317 * Math.max(0, (Math.abs(z) - 0.41) / 0.65) ** 1.4;
  strip(line, (z) => line(z) + 0.047 * (1 - (0.94 * z ** 4) / 1.27), red, 0.014);
  if (!e) {
    strip(
      () => 0.73,
      () => 0.786,
      steel,
      0.018
    );
    patch([-0.019, 0.019], [1.24, 2.49], (z, y) => face(z, y, 0.018), true, black);
  }
  const badge = (z, y, r, tint, depth, key = 'body', scale = 1) => {
    const projector = key === 'front' || key === 'main';
    const disc = Geo.disc(r, near ? (projector ? 18 : 10) : 6);
    if (near && projector) {
      disc.attributes.position.array[2] = 0.008;
      disc.computeVertexNormals();
    }
    add(
      disc
        .scale(scale, 1, 1)
        .rotateY(Math.PI / 2 - Math.atan((e ? 0.3 : 0.284) * z))
        .translate(...face(z, y, depth)),
      tint,
      key
    );
  };
  if (near) {
    // Recessed sign housing with a lower gasket and an overhanging visor.
    row(2.476, 2.503, 0x06090e, 0.025);
    strip(
      () => 2.504,
      () => 2.514,
      0x49525c,
      0.024,
      'body',
      steps(8, -1.03, 1.03)
    );
    strip(
      () => 2.884,
      () => 2.913,
      0x070a10,
      0.018,
      'body',
      steps(8, -0.967, 0.967)
    );
    for (const side of sides) {
      // Moulded rubber corners, ceramic border and stainless belt trim.
      const lip = (z) => sill(z) + 0.05 + 0.13 * Math.abs(z) ** 12;
      strip(sill, lip, black, 0.013, 'body', steps(5, side * 0.72, side * 1.06));
      strip(
        (z) => 2.49 - 0.134 * Math.abs(z) ** 12,
        () => 2.5,
        black,
        0.013,
        'body',
        steps(5, side * 0.72, side * 1.06)
      );
      patch([side * 1.018, side * 1.06], [sill(1.05), 2.484], (z, y) => face(z, y, 0.016), true, black);
    }
    strip((z) => shoulder(z) - 0.025, shoulder, 0x060f19, 0.024);
    strip((z) => sill(z) - 0.014, sill, steel, 0.014);
    badge(0, e ? 0.68 : 0.775, 0.075, steel, 0.029, 'body', e ? 1.34 : 1);
    badge(0, e ? 0.68 : 0.775, 0.065, black, 0.035, 'body', e ? 1.34 : 1);
    patch(steps(6, -0.278, 0.278), [0.348, 0.511], (z, y) => face(z, y, 0.025), true, black);
  }
  for (const s of sides) {
    const curve = (a, b, c, d, tint, depth, key = 'body') =>
      patch(
        steps(near ? 5 : 2, a, b),
        unit,
        (z, t) => face(s * z, lerp(c(z), d(z), t), depth),
        s > 0,
        tint,
        key
      );
    if (!e) {
      const low = (z) => 0.637 + 0.034 * ((z - 0.53) / 0.52) + 0.23 * ((z - 0.53) / 0.52) ** 3;
      const high = (z) => 0.667 + 0.387 * Math.sin((z - 0.53) * 3.14);
      curve(0.53, 1.056, low, high, black, 0.022);
      curve(
        0.57,
        1.036,
        (z) => low(z) + 0.014,
        (z) => high(z) - 0.017,
        0x626c73,
        0.028
      );
    }
    const lamps = e
      ? [
          [0.638, 0.634, 'main'],
          [0.782, 0.646],
          [0.93, 0.665],
        ]
      : [
          [0.733, 0.787],
          [0.9, 0.89],
        ];
    for (const [x, y, group = 'front'] of lamps) {
      if (near) {
        badge(s * x, y, 0.068, e ? 0x030815 : 0x44474b, 0.034);
      }
      badge(s * x, y, near ? 0.061 : 0.058, 0xffffff, 0.044, group);
    }
    if (e) badge(s * 1.034, 0.69, 0.043, amber, 0.045, s < 0 ? 'left' : 'right', 0.76);
    if (!e) badge(s * 0.973, 0.982, 0.029, amber, 0.038, 'body', 1.55);
    if (near) {
      badge(s * 0.918, 2.913, 0.024, 0xdd8132, 0.029, 'body', 1.37);
      badge(s * 0.839, 0.439, 0.064, black, 0.036);
      badge(s * 0.839, 0.439, 0.051, 0xffffff, 0.044, 'front');
      // Roof-mounted parallel arms on the Torino, low pivots on the BYD.
      const arm = (x0, y0, x1, y1, w, d) =>
        patch(
          steps(5, 0, 1),
          [0, w],
          (t, h) => face(s * lerp(x0, x1, t) + h, lerp(y0, y1, t) + h, d),
          s > 0,
          black
        );
      if (e) {
        // Narrow corner posts follow the painted upper surround on the BYD.
        patch([1.032, 1.061], [1.168, 2.484], (z, y) => face(s * z, y, 0.028), s > 0, paint);
        arm(0.69, 1.071, 0.37, 1.298, 0.014, 0.032);
        arm(0.055, 1.204, 0.86, 1.37, 0.022, 0.039);
      } else {
        arm(0.49, 2.48, 0.208, 1.936, 0.017, 0.035);
        arm(0.433, 2.48, 0.174, 1.958, 0.016, 0.035);
        arm(0.082, 1.61, 0.348, 2.287, 0.024, 0.042);
      }
    }
  }
  // A continuous rounded crown hides the electric roof packs.
  const roofY = e ? 3.36 : 3.24;
  const back = (z, y, d = 0) => [
    -5.903 +
      0.064 * z * z +
      0.194 * Math.max(0, (y - 2.63) / 0.61) ** 2 +
      0.089 * Math.max(0, (0.68 - y) / 0.39) ** 2 -
      d,
    y,
    z,
  ];

  for (const s of sides) {
    for (const end of sides) {
      // Share the stations of the end panel. A single chord from the lip
      // to the headlamps leaves a wedge of daylight in the bumper return.
      const rings =
        end === 1
          ? [0.29, 0.348, 0.48, 0.573, shoulder(1.06), sill(1.06), 2.63, 2.96, 3.105, 3.24]
          : [0.29, 0.59, 0.76, 1.49, 2.63, 2.96, 3.105, 3.24];
      const at = end === 1 ? face : back;
      for (let i = 1; i < rings.length; i++) {
        const y = rings[i];
        const color =
          y <= (end === 1 ? shoulder(1.06) : 0.76) ? navy : y === 2.63 && end === 1 && e ? black : paint;
        if (near && !e && end === 1 && y === 2.63) {
          // Quarter light beyond the narrow Marcopolo A-pillar.
          patch(
            [0.63, 1, 1.38, Math.PI / 2],
            [1.38, 2.58],
            (a, h) => [
              lerp(5.53, face(1.06, h)[0], Math.cos(a)) + 0.007,
              h,
              s * (lerp(1.06, flank(h), Math.sin(a)) + 0.008),
            ],
            s > 0,
            black
          );
        }
        patch(
          steps(near ? 4 : 2, 0, Math.PI / 2),
          [rings[i - 1], y],
          (a, h) => [lerp(end * 5.53, at(1.06, h)[0], Math.cos(a)), h, s * lerp(1.06, flank(h), Math.sin(a))],
          s === end,
          color
        );
      }
    }
    const wall = (x, y, d = 0) => [x, y, s * (flank(y) + d)];
    const gaps = s > 0 ? entrances[e ? 'electric' : 'diesel'] : [];
    const panel = (a, b, y, h, color, d = 0, key = 'body', clip = near && y < 2.64) => {
      if (clip)
        for (const [left, right] of gaps) {
          if (b <= left || a >= right) continue;
          if (a < left) panel(a, left, y, h, color, d, key);
          if (b > right) panel(right, b, y, h, color, d, key);
          return;
        }
      patch([a, b], [y, h], (x, v) => wall(x, v, d), s < 0, color, key);
      if (near && !e && s > 0 && y === 0.29 && d === 0)
        patch([a, b], [0.235, 1.22], (x, z) => [x, 0.728, z], true, 0x343b40);
    };
    const skirt = e ? 0.456 : 0.839,
      window = e ? 1.265 : 1.507;
    for (const [a, b] of [
      [-5.53, -3.55],
      [-2.45, 2.45],
      [3.55, 5.53],
    ]) {
      panel(a, b, 0.29, skirt, navy);
      panel(a, b, skirt, 1.08, paint);
      if (e) panel(a, b, 0.51, 0.631, red, 0.006);
    }
    for (const x of [-3, 3]) {
      const angles = steps(near ? 15 : 7, 0, Math.PI);
      const arch = (a, r, d) => wall(x + r * Math.cos(a), 0.48 + r * Math.sin(a), d);
      patch(
        angles,
        unit,
        (a, t) => wall(x + 0.55 * Math.cos(a), lerp(0.48 + 0.55 * Math.sin(a), 1.08, t)),
        s > 0,
        paint
      );
      patch(angles, unit, (a, t) => arch(a, 0.55, -0.34 * t), s > 0, black);
      patch(angles, unit, (a, t) => arch(a, 0.517 + 0.033 * t, 0.008 + 0.015 * t), s > 0, e ? paint : navy);
      if (near)
        patch(angles, unit, (a, t) => arch(a, 0.55 + 0.026 * t, 0.023 - 0.021 * t), s > 0, e ? paint : navy);
    }
    panel(-5.53, 5.53, 1.08, window, paint);
    if (!e) {
      panel(-5.53, 1.48, 1.322, 1.399, red, 0.007);
      panel(2.46, 4.27, 1.322, 1.399, red, 0.007);
    }
    panel(-5.53, 5.53, 2.64, 2.96, paint);
    panel(-5.53, 5.53, 2.96, 3.105, paint);
    panel(-5.53, 5.53, 3.105, 3.24, paint);
    if (near) panel(-5.53, 5.53, 0.308, 0.335, 0x0c1423, 0.011);
    if (near) {
      panel(-5.53, 5.53, 2.638, 2.658, black, 0.008);
      panel(-5.53, 5.53, 2.659, 2.671, steel, 0.012);
      panel(-5.53, 5.53, window - 0.027, window - 0.011, 0x4b5864, 0.011);
    }
    const openings = e
      ? s > 0
        ? [-5.53, ...gaps[2], -2.39, ...gaps[1], 2.29, ...gaps[0]]
        : [-5.53, -4.19, -2.39, -0.66, 0.66, 2.29, 4.21, 5.53]
      : s > 0
        ? [
            -5.53,
            ...gaps[1],
            ...Array.from({ length: 4 }, (_, i) => lerp(gaps[1][1], gaps[0][0], (i + 1) / 5)),
            ...gaps[0],
          ]
        : [-5.53, -4.24, -2.54, -0.84, 0.86, 2.57, 4.27, 5.53];
    for (let i = 0; i < openings.length - 1; i++) {
      const a = openings[i],
        b = openings[i + 1],
        m = (a + b) / 2;
      const first = i === openings.length - 2;
      if (e && s > 0 && i === 0) {
        panel(a, b, window, 2.64, black);
        continue;
      }
      const entrance = gaps.findIndex(([left]) => left === a);
      if (entrance >= 0) {
        if (!near) {
          // Average the glazing and frame into the existing opaque far panels.
          // The electric doors meet at a rubber seal instead of a bright rail.
          panel(a, b, 0.29, 2.64, e ? 0x202d35 : 0x303d44, 0.018);
          panel(m - 0.02, m + 0.02, 0.32, 2.62, e ? black : steel, 0.03);
        } else {
          // Fixed header, reveals and anti-slip treads remain in the aperture.
          panel(a, b, 2.627, 2.673, black, 0.028, 'body', false);
          for (const x of [a, b])
            patch([0.99, 1.242], [0.307, 2.634], (z, h) => [x, h, z], x === a, 0x222731);
          // The lower seal passes over this sill with 9 mm of clearance.
          box(m, 0.266, 1.217, b - a, 0.06, 0.065, steel);
          const stripe = (y, z, width, tint) =>
            patch([a, b], [z, z + width], (x, v) => [x, y, v], true, tint);
          stripe(0.297, 1.161, 0.046, 0xe6b633);
          for (const z of [0.92, 1, 1.08]) stripe(0.295, z, 0.014, 0x161c21);
          if (!e) {
            box(m, 0.4, 0.359, b - a, 0.216, 0.248, 0x272e34);
            stripe(0.509, 0.427, 0.051, 0xf2bf37);
            stripe(0.73, 0.184, 0.049, 0xf2bf37);
          }
        }
        continue;
      }
      const lo = first ? 1.112 : window,
        gap = e ? 0.016 : 0.064,
        frame = e ? black : paint;
      panel(a, a + gap, lo, 2.64, frame, 0.009);
      panel(b - gap, b, lo, 2.64, frame, 0.009);
      if (!e) {
        panel(a + gap, b - gap, lo, lo + 0.044, black, 0.009);
        panel(a + gap, b - gap, 2.594, 2.64, black, 0.009);
      }
      const bottom = lo + (e ? 0 : 0.043),
        top = e ? 2.64 : 2.595;
      const ys = near
        ? [bottom, bottom + 0.026, bottom + 0.092, top - 0.092, top - 0.026, top]
        : [bottom, top];
      const corner = (y) =>
        e || !near
          ? 0
          : 0.092 -
            Math.sqrt(Math.max(0, 0.092 ** 2 - Math.max(0, 0.092 - Math.min(y - bottom, top - y)) ** 2));
      patch(
        unit,
        ys,
        (t, y) => wall(lerp(a + gap + corner(y), b - gap - corner(y), t), y, 0.014),
        s < 0,
        0xffffff,
        'glass'
      );
      if (near) {
        if (!e)
          for (const sign of sides)
            patch(
              [0, 1],
              ys,
              (t, y) => wall(m + sign * ((b - a) / 2 - gap - lerp(-0.018, corner(y) + 0.012, t)), y, 0.018),
              s === sign,
              black
            );
        if (!e || i % 2 === 1) panel(a + gap, b - gap, e ? 2.399 : 2.025, e ? 2.419 : 2.052, black, 0.022);
        if (!e) panel(m - 0.014, m + 0.014, 2.033, top, black, 0.023);
      }
    }
    if (near) {
      for (const x of [-4.22, -1.63, 1.63, 4.22]) {
        panel(x - 0.071, x + 0.071, 0.706, 0.741, steel, 0.014);
      }
      for (const x of [-3.79, 3.773])
        panel(x - 0.058, x + 0.058, 0.724, 0.77, amber, 0.015, e ? (s < 0 ? 'left' : 'right') : 'body');
      if (!e)
        for (let j = 0; j < 8; j++) panel(-5.39, -4.75, 0.915 + j * 0.046, 0.937 + j * 0.046, black, 0.018);
    }
    box(5.51, 2.543, s * 1.39, 0.065, 0.044, 0.41, black);
    box(5.58, 2.425, s * 1.559, 0.048, 0.267, 0.047, black);
    box(5.61, 2.243, s * 1.56, 0.114, 0.435, 0.215, black, near ? 0.044 : 0);
    if (near) box(5.548, 2.244, s * 1.56, 0.014, 0.379, 0.168, 0x97abba, 0, 'glass');
  }
  // Close the crown on the same stations as the end panels. The raised
  // electric fairing sweeps in from both ends instead of sitting on a box.
  patch(
    zs,
    e ? [0, 0.045, 0.125, 0.875, 0.955, 1] : [0, 0.125, 0.875, 1],
    (z, t) => {
      const lift = Math.min(1, t * 8, (1 - t) * 8);
      return [
        lerp(back(z, 3.24)[0], face(z, 3.24)[0], t),
        3.24 + (roofY - 3.24 + 0.026) * lift * (1 - (z / 1.06) ** 4),
        z,
      ];
    },
    false,
    paint
  );
  if (!e && near) for (const x of [-3.89, 2.98]) box(x, roofY + 0.018, 0, 1.08, 0.065, 0.92, paint, 0.027);
  patch(zs, [0.29, 0.59, 0.76], backSurface, false, navy);
  patch(zs, [0.76, 1.49], backSurface, false, paint);
  patch(zs, [1.49, 2.63], backSurface, false, 0xededee, 'glass');
  patch(zs, [2.63, 2.96, 3.105, 3.24], backSurface, false, paint);
  function backSurface(z, y) {
    return back(z, y);
  }

  const tail = (a, b, y, h, color, d = 0.013) => patch([a, b], [y, h], (z, v) => back(z, v, d), false, color);
  if (!e) {
    patch(zs, [1.388, 1.446], (z, y) => back(z, y, 0.009), false, red);
    tail(-0.022, 0.022, 1.49, 2.63, black);
    patch(zs, unit, (z, t) => back(z, lerp(1.467 + 0.156 * (z / 1.06) ** 4, 1.689, t), 0.009), false, black);
  }
  if (near) {
    for (const sign of sides) {
      patch(
        [0, 1],
        [1.49, 1.53, 1.64, 2.49, 2.59, 2.63],
        (t, y) => {
          const r = Math.max(0, 1 - Math.min(y - 1.49, 2.63 - y) / 0.15);
          return back(sign * (1.06 - t * (0.024 + 0.112 * r * r)), y, 0.014);
        },
        sign > 0,
        paint
      );
      patch([0.82, 0.964], [2.737, 2.783], (z, y) => back(sign * z, y, 0.02), sign < 0, 0x9e2119, 'rear');
    }
    const across = [-1.06, -0.8, -0.4, 0, 0.4, 0.8, 1.06];
    patch(across, [2.58, 2.646], (z, y) => back(z, y, 0.012), false, black);
    patch(across, [0.54, 0.61], (z, y) => back(z, y, 0.02), false, 0x141d29);
    if (e) patch(across, [1.49, 1.55], (z, y) => back(z, y, 0.012), false, black);
  }
  for (const s of sides) {
    if (e) {
      patch([0.78, 0.98], [0.66, 1.29], (z, y) => back(s * z, y, 0.011), s < 0, black);
      for (const [y, c, part] of [
        [0.72, steel, 'reverse'],
        [0.91, 0xb01413, 'rear'],
        [1.1, amber, s < 0 ? 'left' : 'right'],
      ])
        patch([0.798, 0.962], [y, y + 0.13], (z, h) => back(s * z, h, 0.023), s < 0, c, part);
    } else {
      if (near)
        patch(
          [-0.118, 0.118],
          [0.77, 0.88, 1.22, 1.366],
          (z, y) => back(s * (0.74 + 0.43 * (y - 0.77) + z), y, 0.014),
          s < 0,
          0x828891
        );
      for (const [z, y, c] of [
        [0.958, 1.222, amber],
        [0.889, 1.031, 0xc42719],
        [0.784, 0.868, steel],
      ]) {
        add(
          Geo.disc(0.075, near ? 10 : 6)
            .rotateY(-Math.PI / 2)
            .translate(...back(s * z, y, 0.024)),
          c,
          c === 0xc42719 ? 'rear' : 'body'
        );
      }
    }
  }
}
