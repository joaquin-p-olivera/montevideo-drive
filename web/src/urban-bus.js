import * as Geo from './geometry/index.js';
import { RollingWheels } from './rolling-wheels.js';
import { carMaterials } from './cars.js';

// Original low-floor bus. Local +X forward, +Z kerb side, length ~12 m.
// Both LODs use the same stations, axle centres and destination panel.
const navy = 0x143659,
  blue = 0x166193,
  cyan = 0x42bbcb,
  ivory = 0xe2e4dc;
const trim = 0x1a222a,
  seal = 0x0e1318,
  alloy = 0xa4acaf,
  amber = 0xff992d;
const sideEnd = 5.5,
  half = 1.245,
  axle = 3,
  track = 1.09,
  tyre = 0.48;
const lerp = Geo.scalar.lerp;

// A raked front, shallower rear and rolled gutter. The windscreen, sign,
// headlamps and wipers all follow the same bowed surface as the shell.
const width = (y) => half - 0.033 * Math.max(0, y - 1.16) - 0.081 * Math.max(0, (y - 2.78) / 0.26) ** 2;
function face(end, z, y, d = 0) {
  const front = end > 0;
  const bow = (front ? 0.087 : 0.04) * (z / 0.95) ** 2;
  const rake = (front ? 0.106 : 0.037) * Math.max(0, y - 1.06);
  const tuck = 0.067 * Math.max(0, (0.55 - y) / 0.24) + 0.073 * Math.max(0, (y - 2.87) / 0.17) ** 2;
  return [end * ((front ? 5.96 : 5.91) - bow - rake - tuck + d), y, z];
}

// Leave room for the plate and wiper arms inside the 5.98 m front extent.
export function busFace(end, z, y, d = 0) {
  return face(end, z, y, d - (end > 0 ? 0.026 : 0));
}

// Keep only wheel state alive once the temporary authoring buffers
// have been combined and uploaded.
function bindWheels(wheels) {
  return (distance) => {
    wheels.place(0, distance, 0);
    wheels.commit(1);
  };
}

export function busModel(near, variant) {
  const cap = variant ? busFace : face;
  const cabin = near && variant;
  const electric = variant === 'electric';
  const skirt = variant ? (electric ? 0x086579 : 0x173f76) : navy;
  const enamel = variant ? 0xe8eae5 : blue;
  const belt = variant ? (electric ? 0x00a59b : 0x1a5a9e) : cyan;
  const sections = { body: [], glass: [], front: [], rear: [] };
  const steps = (n, a = 0, b = 1) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

  // Merge by finish, including the small fittings. Glass vertex values
  // encode a darker upper band for the fleet's shared reflection shader.
  function shade(key, y) {
    return key === 'glass' ? Geo.scalar.clamp(1.25 - y * 0.304, 0.43, 0.94) : 1;
  }
  function add(g, tint, key = 'body') {
    const color = new Geo.Pigment(tint);
    const p = g.attributes.position;
    const c = new Geo.Floats(new Float32Array(p.count * 3), 3);
    for (let i = 0; i < p.count; i++) {
      const f = shade(key, p.getY(i));
      c.setXYZ(i, color.r * f, color.g * f, color.b * f);
    }
    g.setAttribute('color', c);
    g.deleteAttribute('uv');
    sections[key].push(g.index ? g.toNonIndexed() : g);
  }
  function box(x, y, z, w, h, d, tint, r = 0, key = 'body') {
    const g = near && r ? Geo.bevel(w, h, d, 1, r) : Geo.box(w, h, d);
    add(g.translate(x, y, z), tint, key);
  }
  // Collect the grids by finish. Compute normals once per batch but
  // keep distinct samples across hard edges and colour boundaries.
  const grids = {};
  const ink = new Geo.Pigment();
  function patch(us, vs, point, reverse, tint, key = 'body') {
    const { points, indices, colors } = (grids[key] ??= { points: [], indices: [], colors: [] });
    const start = points.length / 3,
      n = us.length;
    ink.set(tint);
    for (const v of vs)
      for (const u of us) {
        const p = point(u, v);
        points.push(...p);
        const f = shade(key, p[1]);
        colors.push(ink.r * f, ink.g * f, ink.b * f);
      }
    for (let j = 0; j < vs.length - 1; j++)
      for (let i = 0; i < n - 1; i++) {
        const a = start + j * n + i,
          b = a + 1,
          c = a + n,
          d = c + 1;
        if (reverse) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
  }
  function batch(key) {
    const { points, indices, colors } = grids[key];
    const g = new Geo.Streams().setAttribute('position', new Geo.Floats(points, 3));
    g.setAttribute('color', new Geo.Floats(colors, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    const solid = g.toNonIndexed();
    return sections[key].length ? Geo.combine([...sections[key], solid]) : solid;
  }
  const unit = [0, 1];
  const bands = [0.31, 0.51, 1.06, 1.09, 1.16, 2.65, 2.78, 2.9, 3, 3.04];
  const finish = [skirt, enamel, ivory, belt, trim, skirt, ivory, ivory, ivory];
  const spans = steps(near ? 12 : 4, -0.95, 0.95);
  const turn = steps(near ? 6 : 2, 0, Math.PI / 2);
  for (const end of [-1, 1]) {
    for (let i = 0; i < finish.length; i++) {
      const ys = bands.slice(i, i + 2);
      if (cabin && ys[0] === 1.16) {
        const rim = (z, y) => cap(end, z, y);
        for (const side of [-1, 1]) patch([0.87, 0.95], ys, (z, y) => rim(z * side, y), end === side, seal);
        patch(spans, [end > 0 ? 2.37 : 2.46, 2.65], rim, end > 0, seal);
        if (end < 0) patch(spans, [1.16, 1.47], rim, false, seal);
      } else patch(spans, ys, (z, y) => cap(end, z, y), end > 0, finish[i]);
      for (const s of [-1, 1]) {
        patch(
          turn,
          ys,
          (a, y) => {
            const x = lerp(sideEnd, Math.abs(cap(end, 0.95, y)[0]), Math.cos(a));
            return [end * x, y, s * lerp(0.95, width(y), Math.sin(a))];
          },
          end === s,
          finish[i]
        );
      }
    }
  }
  // Fill the rounded ends of the roof with a flat centre and curved
  // shoulders. Do not span the wheel cutouts with a full-width box.
  patch([-sideEnd, sideEnd], [-width(3.04), width(3.04)], (x, z) => [x, 3.04, z], true, ivory);
  for (const end of [-1, 1]) {
    // Use identical edge samples to the top ring of the body.
    const points = spans.map((z) => cap(end, z, 3.04));
    for (const a of turn.slice(1)) {
      const x = lerp(sideEnd, Math.abs(cap(end, 0.95, 3.04)[0]), Math.cos(a));
      const z = lerp(0.95, width(3.04), Math.sin(a));
      points.push([end * x, 3.04, z]);
      points.unshift([end * x, 3.04, -z]);
    }
    const fan = [];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = end > 0 ? [i, i - 1] : [i - 1, i];
      fan.push(end * sideEnd, 3.04, 0, ...points[a], ...points[b]);
    }
    const g = new Geo.Streams().setAttribute('position', new Geo.Floats(fan, 3));
    g.computeVertexNormals();
    add(g, ivory);
  }
  box(0, 0.69, 0, 11.54, 0.72, 1.81, seal);
  if (electric) {
    // Roof battery fairings, separate from the condenser and escape hatches.
    for (const x of [-3.99, 3.68]) {
      box(x, 3.09, 0, 2.48, 0.12, 1.84, trim);
      box(x, 3.23, 0, 2.54, 0.26, 1.89, enamel, 0.09);
      if (near)
        for (const sign of [-1, 1])
          for (let j = 0; j < 3; j++) box(x, 3.17 + j * 0.045, sign * 0.947, 1.96, 0.02, 0.012, skirt);
    }
  }
  box(-0.34, 3.125, 0, 3.81, 0.22, 1.71, ivory, 0.085);
  if (near) {
    for (const x of [-1.26, 0.51]) {
      box(x, 3.245, 0, 1.43, 0.026, 1.35, trim);
      for (let i = -4; i <= 4; i++) box(x + i * 0.15, 3.263, 0, 0.069, 0.018, 1.34, alloy);
    }
    if (!electric) for (const x of [-3.86, 3.48]) box(x, 3.09, 0, 0.85, 0.1, 0.94, ivory, 0.042);
  }

  if (cabin) {
    // Seats stand clear of the centre aisle and the three door wells.
    const rail = 0xe8ae30,
      seat = electric ? 0x137776 : 0x284675;
    box(0, 0.68, 0, 11.25, 0.12, 2.43, 0x3b4143);
    box(0, 2.68, 0, 11.24, 0.09, 2.24, 0xbdbab0);
    for (const side of [-1, 1]) {
      box(0, 2.38, 0.57 * side, 10.25, 0.036, 0.036, rail);
      for (const x of [-4.21, -2.33, -0.68, 0.69, 2.36, 4.17]) {
        box(x, 1.56, 0.57 * side, 0.038, 1.69, 0.038, rail);
      }
      for (let i = -5; i <= 5; i++) {
        const x = i * 0.84;
        if (side > 0 && (i === 0 || Math.abs(i) === 5)) continue;
        const z = 0.89 * side,
          base = Math.abs(x) > 2.4 ? 1.29 : 1.11;
        box(x, base, z, 0.44, 0.11, 0.55, seat);
        box(x - 0.21, base + 0.275, z, 0.094, 0.59, 0.54, seat);
        box(x - 0.21, base + 0.59, z, 0.052, 0.052, 0.34, rail);
      }
    }
    box(5.37, 1.15, -0.38, 0.52, 0.18, 1.36, trim);
    box(4.51, 1.37, -0.65, 0.17, 0.89, 0.55, trim);
    // Seated driver, wheel and ticket validator share the opaque body batch.
    add(
      Geo.hoop(0.2, 0.021, 4, 12)
        .rotateX(-0.92)
        .rotateY(Math.PI / 2)
        .translate(5.035, 1.445, -0.65),
      seal
    );
    add(
      Geo.cylinder(0.194, 0.14, 0.54, 8, 1, true).scale(0.72, 1, 1).translate(4.675, 1.42, -0.65),
      0x293f56
    );
    add(Geo.globe(0.122, 8, 6).scale(0.92, 1.18, 0.84).translate(4.695, 1.829, -0.65), 0x925e42);
    add(
      Geo.globe(0.122, 8, 3, 0, Math.PI * 2, 0, 1.36)
        .scale(1, 1, 0.9)
        .translate(4.68, 1.872, -0.65),
      trim
    );
    for (const side of [-1, 1]) {
      add(
        Geo.cylinder(0.059, 0.047, 0.305, 6, 1, true)
          .rotateZ(0.46)
          .translate(4.74, 1.516, -0.65 + 0.197 * side),
        0x293f56
      );
      add(
        Geo.cylinder(0.045, 0.034, 0.25, 6, 1, true)
          .rotateZ(1.98)
          .translate(4.908, 1.413, -0.65 + 0.197 * side),
        0x925e42
      );
    }
    box(5.31, 1.37, 0.27, 0.25, 0.36, 0.18, 0xd9952c);
    box(5.305, 1.42, 0.365, 0.19, 0.14, 0.025, trim);
  }
  function wheelSet() {
    // One instanced mesh drives all four wheels. Keep their local axes
    // identical to the rolling cars so the same distance rule applies.
    sections.wheel = [];
    const point = (angle, radius, z) => [radius * Math.cos(angle), radius * Math.sin(angle), z - track];
    const angles = steps(near ? (variant ? 20 : 32) : 12, 0, Math.PI * 2);
    // Lathed radial sections. +Z outside, recessed wheel centre.
    const profile = near
      ? [
          [0.48, 0.935, 0x232425],
          [0.48, 1.202, 0x202123],
          [0.451, 1.239, 0x181b1f],
          [0.417, 1.248, 0x292b2f],
          [0.395, 1.25, 0x202226],
          [0.31, 1.243, seal],
          [0.302, 1.255, alloy],
          [0.28, 1.26, 0xd2d4d3],
          [0.249, 1.219, 0x63696b],
          [0.176, 1.212, 0x9ba1a1],
          [0.148, 1.233, alloy],
          [0.118, 1.269, 0x70797c],
        ]
      : [
          [0.48, 0.935, trim],
          [0.48, 1.227, 0x1f2123],
          [0.29, 1.227, trim],
          [0.25, 1.243, alloy],
        ];
    for (let i = 1; i < profile.length; i++) {
      const [r, z] = profile[i - 1],
        [r2, z2, color] = profile[i];
      patch(angles, unit, (a, t) => point(a, lerp(r, r2, t), lerp(z, z2, t)), false, color, 'wheel');
    }
    function disc(cx, cy, z, r, color, count) {
      const g = Geo.disc(r, count);
      add(g.translate(cx, cy, z - track), color, 'wheel');
    }
    const [r, z] = profile.at(-1);
    disc(0, 0, z, r, alloy, near ? 24 : 12);
    if (near) {
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5;
        const hole = point(a, 0.219, 1.221);
        disc(hole[0], hole[1], 1.221, 0.028, trim, variant ? 6 : 8);
        const bolt = point(a + 0.29, 0.143, 1.246);
        disc(bolt[0], bolt[1], 1.246, 0.014, 0x43484b, 6);
      }
    }
    const wheel = batch('wheel');
    if (near) {
      const p = wheel.attributes.position;
      const rubber = new Geo.Shorts(new Int16Array(3 * p.count), 3, true);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / tyre,
          y = p.getY(i) / tyre;
        if (x * x + y * y > 0.4) rubber.setXYZ(i, x, y, p.getZ(i) / 0.16);
      }
      wheel.setAttribute('rubberCoord', rubber);
    }
    delete sections.wheel;
    const model = { running: { wheel, radius: tyre }, axles: [axle, track] };
    return new RollingWheels(model, carMaterials.body, 1);
  }

  for (const s of [-1, 1]) {
    // Side panels with real arches and an inset dark return above each tyre.
    const wall = (x, y, d = 0) => [x, y, s * (width(y) + d)];
    // Sample the break at the start of the lean so the belt cannot
    // peek through a distant door when its corners are simplified.
    const lean = (lo, hi) => (lo < 1.16 && hi > 1.16 ? [lo, 1.16, hi] : [lo, hi]);
    const side = (a, b, c, d, h, color) => patch([a, b], lean(c, d), (x, y) => wall(x, y, h), s < 0, color);
    if (cabin) {
      side(-sideEnd, sideEnd, 1.16, 1.235, 0, seal);
      side(-sideEnd, sideEnd, 2.548, 2.65, 0, seal);
    }
    for (let i = 2; i < finish.length; i++)
      if (!cabin || bands[i] !== 1.16) side(-sideEnd, sideEnd, bands[i], bands[i + 1], 0, finish[i]);
    for (const [a, b] of [
      [-sideEnd, -3.56],
      [-2.44, 2.44],
      [3.56, sideEnd],
    ]) {
      side(a, b, 0.31, 0.51, 0, skirt);
      side(a, b, 0.51, 1.06, 0, enamel);
    }
    for (const x of [-axle, axle]) {
      const arc = steps(near ? 20 : 8, 0, Math.PI);
      const arch = (a, r, d) => wall(x + Math.cos(a) * r, tyre + Math.sin(a) * r, d);
      patch(
        arc,
        unit,
        (a, t) => wall(x + Math.cos(a) * 0.56, lerp(tyre + Math.sin(a) * 0.56, 1.06, t)),
        s > 0,
        enamel
      );
      patch(arc, unit, (a, t) => arch(a, 0.56, -0.34 * t), s > 0, seal);
      patch(arc, unit, (a, t) => arch(a, 0.534 + 0.026 * t, 0.004), s > 0, trim);
      for (const sign of [-1, 1]) {
        patch([0.31, tyre], [-0.34, 0], (y, d) => wall(x + sign * 0.56, y, d), s === sign, seal);
        side(x + sign * 0.547 - 0.013, x + sign * 0.547 + 0.013, 0.31, tyre, 0.004, trim);
      }
    }

    // Tilted window band, three double doors facing the kerb and
    // a continuous blue/cyan flank motif between the axles.
    function pane(a, b, lo, hi, d, r) {
      const ys = near ? [lo, lo + r * 0.3, ...lean(lo + r, hi - r), hi - r * 0.3, hi] : lean(lo, hi);
      patch(
        unit,
        ys,
        (u, y) => {
          const inset = near ? Math.max(0, r - Math.min(y - lo, hi - y)) : 0;
          const c = r - Math.sqrt(Math.max(0, r * r - inset * inset));
          return wall(lerp(a + c, b - c, u), y, d);
        },
        s < 0,
        0xffffff,
        'glass'
      );
    }
    for (let i = -4; i <= 4; i++) {
      const x = i * 1.215;
      if (cabin)
        for (const sign of [-1, 1]) {
          const post = x + sign * 0.585;
          side(post - 0.043, post + 0.043, 1.184, 2.59, 0.005, seal);
        }
      if (s > 0 && i % 4 === 0) {
        if (cabin) {
          side(x - 0.618, x + 0.618, 0.304, 1.16, 0.014, seal);
          side(x - 0.04, x + 0.04, 1.16, 2.56, 0.014, seal);
          side(x - 0.618, x + 0.618, 2.5, 2.618, 0.014, seal);
          for (const z of [-0.305, 0.305]) box(x + z, 1.53, s * 1.135, 0.037, 1.42, 0.037, 0xe8ae30);
        } else side(x - 0.618, x + 0.618, 0.304, 2.618, 0.014, seal);
        side(x - 0.575, x + 0.575, 1.068, 1.115, 0.026, trim);
        for (const center of [x - 0.294, x + 0.294]) {
          pane(center - 0.254, center + 0.254, 0.52, 2.543, 0.021, 0.081);
          if (near) {
            side(center - 0.255, center + 0.255, 0.689, 0.712, 0.026, alloy);
            side(center - 0.006, center + 0.006, 0.38, 0.456, 0.024, alloy);
          }
        }
        side(x - 0.56, x + 0.56, 0.329, 0.372, 0.024, 0xf5b530);
        if (near) {
          side(x - 0.578, x + 0.578, 0.403, 0.409, 0.028, alloy);
          side(x - 0.009, x + 0.009, 0.423, 2.523, 0.029, 0x45494a);
          side(x - 0.633, x - 0.62, 0.321, 2.54, 0.021, alloy);
        }
      } else {
        pane(x - 0.572, x + 0.572, 1.214, 2.576, 0.012, 0.085);
        if (near) {
          side(x - 0.575, x + 0.575, 2.257, 2.287, 0.018, trim);
          side(x + 0.061, x + 0.082, 2.28, 2.576, 0.018, seal);
          side(x - 0.54, x + 0.54, 1.183, 1.197, 0.008, 0x48555b);
        }
      }
    }
    if (variant) {
      for (const [a, b] of s > 0
        ? [
            [-4.22, -0.64],
            [0.64, 4.22],
          ]
        : [[-5.49, 5.49]]) {
        side(a, b, 1.026, 1.073, 0.006, skirt);
        side(a, b, 1.075, 1.093, 0.006, electric ? 0x8cd547 : 0xf2aa29);
      }
      if (electric)
        for (const dir of [-1, 1]) {
          const xs = steps(near ? 14 : 4, 0.65, 2.4);
          const ribbon = (x, t) => wall(dir * x, 0.49 + 0.36 * ((x - 0.65) / 1.75) ** 2 + t, 0.007);
          patch(xs, [0, 0.102], ribbon, s !== dir, belt);
          patch(xs, [0.112, 0.145], ribbon, s !== dir, 0x8cd547);
        }
    } else
      for (const dir of [-1, 1]) {
        const xs = steps(near ? 8 : 3, s > 0 ? 0.626 : 0, 2.401);
        const swoop = (x, t) =>
          wall(dir * x, 0.61 + 0.24 * Math.sin((Math.max(0.49, x) - 1.43) * 1.67) + t, 0.004);
        patch(xs, [0, 0.107], swoop, s !== dir, ivory);
        patch(xs, [0.123, 0.153], swoop, s !== dir, cyan);
      }
    if (near) {
      for (const x of [-4.037, -2.11, 2.11, 4.037]) {
        side(x - 0.063, x + 0.063, 0.397, 0.449, 0.012, amber);
        side(x - 0.11, x + 0.11, 0.379, 0.389, 0.012, seal);
      }
      for (const x of [-1.31, 1.31]) {
        side(x - 0.007, x + 0.007, 0.343, 1.019, 0.009, trim);
        side(x + 0.045, x + 0.155, 0.953, 0.98, 0.009, alloy);
      }
      for (let i = 0; i < 4; i++) box(-0.34, 3.077 + i * 0.036, s * 0.857, 3.35, 0.019, 0.012, trim);
      for (const x of [-4.75, -1.34, 1.34, 4.75]) side(x - 0.055, x + 0.055, 2.83, 2.875, 0.006, amber);
      if (s < 0 && !electric)
        for (let i = 0; i < 6; i++) side(-5.28, -4.03, 0.58 + i * 0.066, 0.616 + i * 0.066, 0.006, trim);
    }
    box(5.421, 2.686, s * 1.371, 0.119, 0.071, 0.48, trim);
    box(5.48, 2.439, s * 1.553, 0.149, 0.55, 0.248, trim, 0.064);
    if (near) {
      box(5.401, 2.49, s * 1.553, 0.019, 0.348, 0.192, 0xffffff, 0, 'glass');
      box(5.401, 2.26, s * 1.553, 0.019, 0.087, 0.192, 0xffffff, 0, 'glass');
    }
  }
  // Wrap the front and rear glazing, lamp clusters, grilles and wipers
  // around the end caps rather than drawing flat cards across the corners.
  for (const end of [-1, 1]) {
    const front = end > 0;
    const panel = (a, b, y0, y1, depth, color, key = 'body', n = 1) => {
      patch(steps(n, a, b), [y0, y1], (z, y) => cap(end, z, y, depth), front, color, key);
    };
    const rows = front ? [1.11, 1.19, 2.374, 2.424] : [1.392, 1.474, 2.469, 2.53];
    patch(
      spans,
      rows,
      (z, y) => {
        const edge = y === rows[0] || y === rows[3];
        return cap(end, z * (edge ? 0.909 : 0.987), y, 0.014);
      },
      front,
      0xffffff,
      'glass'
    );
    if (front) {
      if (cabin)
        for (const sign of [-1, 1]) {
          panel(sign * 0.46 - 0.19, sign * 0.46 + 0.19, 2.235, 2.36, 0.027, trim, 'body', 4);
        }
      panel(-0.95, 0.95, 2.44, 2.826, 0.013, seal, 'body', near ? 12 : 4);
      if (electric) {
        panel(-0.625, 0.625, 0.72, 0.93, 0.013, skirt, 'body', 8);
        panel(-0.62, 0.62, 0.89, 0.922, 0.019, alloy, 'body', 8);
      } else {
        panel(-0.58, 0.58, 0.607, 0.917, 0.01, trim, 'body', near ? 8 : 4);
        panel(-0.549, 0.549, 0.832, 0.859, 0.02, alloy, 'body', near ? 8 : 4);
        if (near) {
          for (let i = 0; i < 3; i++)
            panel(-0.547, 0.547, 0.641 + i * 0.061, 0.658 + i * 0.061, 0.018, 0x65717b, 'body', 8);
        }
      }
      if (near) {
        // A soft brow under the windscreen.
        patch(spans, unit, (z, t) => cap(1, z, 1.023 + 0.059 * z * z + 0.023 * t, 0.018), true, alloy);
        if (!electric) panel(-0.017, 0.017, 1.119, 2.42, 0.023, trim);
      }
    } else {
      if (!electric) panel(-0.601, 0.601, 0.578, 0.96, 0.014, trim, 'body', near ? 6 : 3);
      if (near) {
        if (!electric)
          for (let i = 0; i < 6; i++)
            panel(-0.586, 0.586, 0.601 + i * 0.061, 0.618 + i * 0.061, 0.023, 0x567385, 'body', 6);
        panel(-0.244, 0.244, 2.72, 2.784, 0.013, 0xed332d, 'rear', 3);
        for (let i = 0; i < 3; i++)
          panel(-0.91, 0.91, 1.206 + i * 0.054, 1.238 + i * 0.054, 0.011, seal, 'body', 8);
      }
    }
    panel(-0.233, 0.233, 0.354, 0.502, 0.037, ivory, 'body', 4);
    panel(-0.233, 0.233, 0.477, 0.502, 0.04, blue, 'body', 4);
    for (const s of [-1, 1]) {
      // Outboard lamps rise into the corner. Share the fleet's actual
      // night intensity, keeping the amber marker and bezel unlit.
      const light = front ? 'front' : 'rear';
      const cluster = (a, b, c, d, h, color, key) => {
        const rise = front && c > 0.5 && d < 1 ? 0.24 : 0;
        patch(
          steps(near ? 3 : 1, a, b),
          [c, d],
          (z, y) => cap(end, s * z, y + rise * (z - 0.625), h),
          front === s > 0,
          color,
          key
        );
      };
      if (cabin && front) {
        cluster(0.606, 0.95, 0.591, 0.93, 0.019, seal);
        for (const z of [0.693, 0.858]) {
          const y = (electric ? 0.742 : 0.768) + (z - 0.625) * 0.24;
          const lens = (radius, depth, color, key) =>
            add(
              Geo.disc(radius, 12)
                .rotateY(Math.PI / 2 - s * 0.15)
                .translate(...cap(1, s * z, y, depth)),
              color,
              key
            );
          lens(0.079, 0.028, alloy);
          lens(0.064, 0.032, 0xaeccdc, light);
        }
        cluster(0.62, 0.932, 0.87, 0.904, 0.029, electric ? 0xf4fcff : alloy, electric ? light : 'body');
      } else if (electric && front) {
        cluster(0.598, 0.95, 0.546, 0.937, 0.019, seal);
        for (const z of [0.634, 0.786]) cluster(z, z + 0.116, 0.647, 0.796, 0.026, 0xd7e8ed, light);
        cluster(0.617, 0.94, 0.862, 0.905, 0.028, 0xffffff, light);
      } else {
        cluster(0.625, 0.95, 0.598, 0.942, 0.019, seal);
        cluster(0.653, 0.921, 0.661, 0.783, 0.026, front ? 0xc9d5d3 : 0xa01811, light);
        cluster(0.652, 0.924, 0.811, 0.902, 0.028, front ? 0xf6f6eb : 0xf3381a, light);
      }
      cluster(0.647, 0.936, 0.611, 0.643, 0.028, amber);
      cluster(0.756, 0.887, 0.413, 0.457, 0.031, front ? 0xf7ecd9 : 0xb3150c, light);
      if (near) {
        cluster(0.626, 0.944, 0.954, 0.971, 0.019, alloy);
        cluster(0.762, 0.778, 0.648, 0.801, 0.032, trim);
        cluster(0.699, 0.79, 2.839, 2.882, 0.014, front ? amber : 0xd92b18);
        if (front) {
          patch(
            steps(5, 0.087, 0.868),
            [0, 0.025],
            (z, t) => cap(1, s * z, 1.255 + z * 0.077 + t, 0.036),
            s > 0,
            trim
          );
          patch(
            steps(4, 0.129, 0.532),
            [0, 0.02],
            (z, t) => cap(1, s * z, 1.046 + z * 0.427 + t, 0.041),
            s > 0,
            trim
          );
        }
      }
    }
  }

  const model = new Geo.Assembly();
  const wheels = wheelSet();
  model.add(wheels.mesh);
  model.userData.roll = bindWheels(wheels);
  model.userData.roll(0);
  for (const key of Object.keys(sections)) {
    const mesh = new Geo.Part(batch(key), carMaterials[key]);
    mesh.name = 'bus-' + key;
    mesh.castShadow = key === 'body';
    mesh.receiveShadow = true;
    model.add(mesh);
  }
  return model;
}

// PlaneGeometry's right hand side faces -Z when viewed head on. Reproject
// vertices onto the same end cap to maintain an even inset at every angle.
function destination() {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#101412';
  ctx.fillRect(0, 0, 384, 64);
  ctx.textAlign = 'center';
  ctx.font = 'bold 53px monospace';
  ctx.fillStyle = '#ffba42';
  ctx.fillText('RIVERA', 192, 52);
  const map = new Geo.Raster(c);
  map.colorSpace = Geo.srgb;
  const g = Geo.quad(1.79, 0.323, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...face(1, -p.getX(i), 2.63 + p.getY(i), 0.023));
  g.computeVertexNormals();
  return new Geo.Part(g, new Geo.Finish({ map }));
}

export function urbanBus() {
  const bus = new Geo.Levels();
  bus.name = 'urban-bus';
  const patch = Geo.quad(12.4, 3.16)
    .rotateX(-Math.PI / 2)
    .translate(0, 0.025, 0);
  patch.setAttribute('tyreCenter', new Geo.Floats([axle, track, axle, track, axle, track, axle, track], 2));
  const contact = new Geo.Part(patch, carMaterials.contact);
  contact.userData.noAO = true;
  bus.add(contact);
  const close = busModel(true),
    far = busModel(false);
  bus.addLevel(close, 0);
  bus.addLevel(far, 65, 0.1);
  let lastDistance = 0;
  bus.userData.roll = (distance) => {
    if (lastDistance === distance) return;
    lastDistance = distance;
    close.userData.roll(distance);
    far.userData.roll(distance);
  };
  bus.add(destination());
  bus.rotation.order = 'YZX';
  return bus;
}
