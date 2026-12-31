import * as Geo from './geometry/index.js';
import { CAR_TYPES, carContact } from './carmodels.js';

// Screen and roof endpoints, B-pillars, tumblehome and belt in metres.
// The offline GLB builder uses these same hard points for close vehicles.
export const profiles = {
  suv: {
    foot: [-1.96, 1.11],
    crown: [-1.58, 0.26],
    post: -0.26,
    slope: 0.094,
    rake: 0.18,
    waist: 1.047,
    low: 0.238,
  },
  sedan: {
    foot: [-1.6, 1.18],
    crown: [-0.79, 0.27],
    post: -0.21,
    slope: 0.078,
    rake: 0.24,
    waist: 0.918,
    low: 0.173,
  },
  hatch: {
    foot: [-1.731, 1.025],
    crown: [-1.205, 0.154],
    post: -0.29,
    slope: 0.115,
    rake: 0.2,
    waist: 0.887,
    low: 0.173,
  },
  van: {
    foot: [-2.015, 1.377],
    crown: [-1.889, 0.748],
    post: 0.04,
    slope: 0,
    rake: 0.104,
    waist: 1.046,
    low: 0.184,
  },
  pickup: {
    foot: [-0.965, 1.335],
    crown: [-0.785, 0.61],
    post: 0.092,
    slope: 0.039,
    rake: 0.148,
    waist: 1.166,
    low: 0.275,
  },
  wagon: {
    foot: [-2.061, 1.168],
    crown: [-1.748, 0.308],
    post: -0.199,
    slope: 0.071,
    rake: 0.192,
    waist: 0.937,
    low: 0.173,
  },
};

const { cos, sin, PI } = Math;
const mix = Geo.scalar.lerp;
const white = [1, 1, 1],
  trim = [0.014, 0.017, 0.022],
  dark = [0.005, 0.007, 0.009];
const glass = [0.48, 0.56, 0.6],
  alloy = [0.235, 0.25, 0.26];

// One indexed geometry per existing material. Share normals within a curved
// sheet, splitting only at panel folds. Each row runs from left to right.
class Sheet {
  xyz = [];
  rgb = [];
  indices = [];

  patch(rows, color, flip = false) {
    const stride = rows[0].length;
    for (const [j, row] of rows.entries())
      for (const [i, p] of row.entries()) {
        const d = this.xyz.length / 3;
        this.xyz.push(...p);
        this.rgb.push(...color);
        if (!i || !j) continue;
        const a = d - stride - 1,
          b = a + 1,
          c = d - 1;
        if (flip) this.indices.push(a, c, b, b, c, d);
        else this.indices.push(a, b, c, b, d, c);
      }
  }

  // Zip two rows with different numbers of points, in increasing X.
  bridge(lower, upper, color, flip) {
    const a = this.xyz.length / 3,
      b = a + lower.length;
    for (const p of [...lower, ...upper]) {
      this.xyz.push(...p);
      this.rgb.push(...color);
    }
    let i = 0,
      j = 0;
    while (i < lower.length - 1 || j < upper.length - 1) {
      const down = j === upper.length - 1 || (i < lower.length - 1 && lower[i + 1][0] < upper[j + 1][0]);
      const x = a + i,
        y = down ? x + 1 : b + j + 1,
        z = b + j;
      if (down) i++;
      else j++;
      if (flip) this.indices.push(x, z, y);
      else this.indices.push(x, y, z);
    }
  }

  geometry() {
    const g = new Geo.Streams();
    g.setAttribute('position', new Geo.Floats(this.xyz, 3));
    g.setAttribute('color', new Geo.Floats(this.rgb, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

const signs = [-1, 1];
const across = [-1, -0.72, 0, 0.72, 1];

// Twelve tread facets retain the contact point and a circular silhouette
// even in the closest frame of a distance transition. Wheels at this level
// are fixed to the chassis for both moving and parked batches.
function wheel(body, x, r, z, s) {
  const circle = (radius, offset) =>
    Array.from({ length: 13 }, (_, i) => {
      const a = (PI * i) / 6;
      return [x + radius * cos(a), r + radius * sin(a), z + s * offset];
    });
  body.patch([circle(r, -0.1), circle(r, 0.1)], trim, s < 0);
  body.patch([circle(r, 0.1), circle(0.66 * r, 0.112)], trim, s < 0);
  const hub = body.xyz.length / 3;
  body.xyz.push(x, r, z + s * 0.1);
  body.rgb.push(...trim);
  for (const [i, p] of circle(0.66 * r, 0.112).entries()) {
    body.xyz.push(...p);
    body.rgb.push(...alloy);
    if (i === 0) continue;
    if (s < 0) body.indices.push(hub, hub + i + 1, hub + i);
    else body.indices.push(hub, hub + i, hub + i + 1);
  }
}

export function distantCar(type, detail = false) {
  const t = CAR_TYPES[type],
    { foot, crown, post, rake, waist, low } = profiles[type];
  const { axles } = carContact(t),
    [a, track] = axles;
  const end = t.L / 2 - 0.165,
    w = t.W / 2,
    r = t.r,
    suv = type === 'suv' || t.bed;
  const arch = r + (suv ? 0.062 : 0.054);
  const bottom = (x) => low + 0.053 * (x / end) ** 6;
  const belt = (x) =>
    t.bed && x < 0
      ? waist
      : waist - 0.042 * x - 0.122 * Math.max(0, x / end) ** 4 - 0.063 * Math.max(0, -x / end) ** 4;
  const width = (x) => w - 0.085 * (x / end) ** 10;
  const paint = new Sheet(),
    panes = new Sheet(),
    body = new Sheet(),
    front = new Sheet(),
    rear = new Sheet();
  const plates = [];

  // Keep the tyre opening cut through the paint instead of overlapping the
  // silhouette with a black disc. The liner falls behind the tyre centre.
  const stations = [[-end, bottom(-end)]];
  for (const axle of [-a, a]) {
    const rim = Array.from({ length: 7 }, (_, i) => [
      axle - arch * cos((PI * i) / 6),
      r + arch * sin((PI * i) / 6),
    ]);
    stations.push([axle - arch - 0.025, bottom(axle - arch - 0.025)], ...rim, [
      axle + arch + 0.025,
      bottom(axle + arch + 0.025),
    ]);
    for (const s of signs) {
      const lower = rim.map(([x]) => [x, bottom(x), s * (w - 0.27)]);
      const upper = rim.map(([x, y]) => [x, y, s * (w - 0.27)]);
      // Spend five triangles per SUV liner on the mirrors instead. Only
      // the hidden lower edge is straightened, preserving the arch.
      if (type === 'suv') body.bridge([lower[0], lower.at(-1)], upper, dark, s < 0);
      else body.patch([lower, upper], dark, s < 0);
      body.patch(
        [w - 0.27, w - 0.025].map((d) => rim.map(([x, y]) => [x, y, d * s])),
        dark,
        s < 0
      );
      wheel(body, axle, r, s * track, s);
    }
  }
  stations.push([end, bottom(end)]);
  body.patch(
    signs.map((s) => signs.map((q) => [q * end, low, s * (w - 0.16)])),
    dark
  );

  // Match the street SUV's mirror span. The inner end sits inside the door.
  if (type === 'suv') {
    for (const s of signs) {
      const ring = (x, y, z, dx, dy) => [
        [x, y, s * z],
        [x + dx, y, s * z],
        [x + dx, y + dy, s * z],
        [x, y + dy, s * z],
        [x, y, s * z],
      ];
      const root = ring(0.58, 1.057, 0.78, 0.1, 0.088);
      const tip = ring(0.496, 1.074, 1.106, 0.14, 0.121);
      body.patch([root, tip], trim, s < 0);
      // Close the outer face with the existing tip vertices.
      const i = body.xyz.length / 3 - tip.length;
      if (s < 0) body.indices.push(i, i + 3, i + 1, i + 1, i + 3, i + 2);
      else body.indices.push(i, i + 1, i + 3, i + 1, i + 2, i + 3);
    }
  }

  // The screen, roof panel and side panes all meet at the same posts.
  const side = (u, v, s) => {
    const edge = (k) => mix(foot[k], crown[k], v) + (k ? 1 : -1) * 0.06 * sin(PI * v);
    const x = mix(edge(0), edge(1), u);
    const top = t.H - 0.052 - (type === 'sedan' ? 0.194 : suv ? 0.106 : 0.176) * (u - 0.55) ** 2;
    return [
      x,
      mix(belt(x), top, v) + 0.036 * sin(PI * v),
      s * (mix(width(x) - 0.073, w - rake, v) + 0.036 * sin(PI * v)),
    ];
  };
  const screen = (k, v) =>
    across.map((f) => {
      const [x, y, z] = side(k, v, 1);
      return [
        x + (k ? 1 : -1) * (0.118 - 0.056 * v) * (1 - f * f),
        y + mix(0.037, 0.052, v) * (1 - f * f),
        f * z,
      ];
    });
  let roofEdge;
  for (const s of signs) {
    const panel = (v, x) => {
      const u = (x - side(0, v, s)[0]) / (side(1, v, s)[0] - side(0, v, s)[0]);
      return side(u, v, s);
    };
    const row = (v) => {
      const x = post - 0.056 * v;
      return [
        side(0, v, s),
        side(t.box ? 0.13 : 0.16 - 0.06 * v, v, s),
        panel(v, x - 0.065),
        panel(v, x + 0.065),
        side(0.94, v, s),
        side(1, v, s),
      ];
    };
    const lo = row(0.08),
      mid = row(0.52),
      hi = row(0.91);
    paint.patch([row(0), lo], white, s < 0);
    paint.patch([hi, row(1)], white, s < 0);
    for (const [i, key] of [paint, t.box ? paint : panes, body, panes, paint].entries()) {
      const band = [lo, mid, hi].map((line) => line.slice(i, i + 2));
      key.patch(band, key === panes ? glass : key === paint ? white : dark, s < 0);
    }
    // Join fine arch stations to the same roof and glass vertices to
    // close subpixel cracks even when the car is viewed at road level.
    roofEdge = row(1);
    const flank = (x, h) => s * (width(x) - 0.073 * h ** 8 - 0.086 * (1 - h) ** 5);
    const edge = stations.map(([x, y]) => [x, y, flank(x, (y - bottom(x)) / (belt(x) - bottom(x)))]);
    const shoulder = stations.map(([x]) => [x, mix(bottom(x), belt(x), 0.84), flank(x, 0.84)]);
    const waistline = [[-end, belt(-end), flank(-end, 1)], ...row(0), [end, belt(end), flank(end, 1)]];
    paint.patch([edge, shoulder], white, s < 0);
    paint.bridge(shoulder, waistline, white, s < 0);
  }
  const roof = roofEdge.map(([x, y, z], i) => {
    const u = (x - crown[0]) / (crown[1] - crown[0]);
    if (i === 0 || i === roofEdge.length - 1) return screen(i ? 1 : 0, 1);
    return across.map((f) => [x + (2 * u - 1) * 0.062 * (1 - f * f), y + 0.052 * (1 - f * f), z * f]);
  });
  paint.patch(roof, white);
  if (detail && (type === 'suv' || type === 'wagon'))
    for (const s of signs) {
      const rail = (lift, offset) =>
        roofEdge.map(([x, y, z], i) => {
          const height = i === 0 || i === roofEdge.length - 1 ? 0.008 : 0.058;
          return [x, y + height + lift, s * (z - 0.055 + offset)];
        });
      body.patch([rail(-0.021, 0.021), rail(0.021, 0.021)], alloy, s < 0);
      body.patch([rail(0.021, 0.021), rail(0.021, -0.021)], alloy, s < 0);
    }

  for (const s of signs) {
    const k = s > 0 ? 1 : 0;
    const face = (f, h, offset = 0) => {
      const bow = 0.165 - 0.111 * (1 - h) ** 4 - (k ? 0.068 : 0.046) * h ** 5;
      return [
        s * (end + bow * (1 - f ** 4) + offset),
        mix(bottom(end * s), belt(end * s), h) + 0.037 * (1 - f * f) * h,
        f * (width(end * s) - 0.073 * h ** 8 - 0.086 * (1 - h) ** 5),
      ];
    };
    const bumper = (h) => across.map((f) => face(f, h));
    body.patch([bumper(0), bumper(suv ? 0.212 : 0.134)], trim, k === 1);
    paint.patch([bumper(suv ? 0.212 : 0.134), bumper(0.55), bumper(0.84), bumper(1)], white, k === 1);
    paint.patch([screen(k, 0), screen(k, 0.08)], white, k === 1);
    const solid = t.box && !k;
    (solid ? paint : panes).patch(
      [screen(k, 0.08), screen(k, 0.52), screen(k, 0.91)],
      solid ? white : glass,
      k === 1
    );
    paint.patch([screen(k, 0.91), screen(k, 1)], white, k === 1);
    if (solid) {
      // Tall lamps along the two cargo doors distinguish the van in traffic.
      for (const q of signs) {
        const strip = (f, v) => {
          const [x, y, z] = side(0, v, 1);
          return [x - (0.118 - 0.056 * v) * (1 - f * f) - 0.018, y + 0.016, q * z * f];
        };
        rear.patch(
          [0.08, 0.52, 0.82].map((v) => [strip(0.75, v), strip(0.88, v)]),
          [0.53, 0.012, 0.009],
          q < 0
        );
      }
    }
    if (t.bed && !k) {
      // Raised loading rails and a recessed liner visible from drone height.
      const lips = [bumper(1), screen(0, 0)];
      const floor = lips.map((row) => row.map(([x, , z]) => [x, waist - 0.29, z]));
      body.patch(floor, trim);
      for (const j of [0, 4]) {
        const inner = lips.map((row) => [row[j][0], row[j][1], Math.sign(row[j][2]) * 0.69]);
        paint.patch([lips.map((row) => row[j]), inner], white, j === 0);
        body.patch([inner, inner.map(([x, , z]) => [x, waist - 0.29, z])], dark, j === 0);
      }
      for (const j of [0, 1]) body.patch([floor[j], lips[j]], dark, j === 0);
      if (detail) {
        const steel = [0.075, 0.087, 0.095];
        for (const q of signs) {
          const hoop = [
            [-1.22, waist, q * 0.72],
            [-1.09, 1.65, q * 0.61],
          ];
          body.patch(
            signs.map((v) => hoop.map(([x, y, z]) => [x + 0.042 * v, y, z])),
            steel,
            q > 0
          );
          body.patch(
            signs.map((v) => hoop.map(([x, y, z]) => [x, y, z + 0.042 * v])),
            steel
          );
        }
        body.patch(
          signs.map((v) => signs.map((q) => [-1.09 + 0.042 * v, 1.65, q * 0.61])),
          steel
        );
        body.patch(
          signs.map((v) => signs.map((q) => [-1.13, 1.65 + 0.042 * v, q * 0.61])),
          steel
        );
      }
    } else paint.patch([screen(k, 0), bumper(1)], white, !k);

    // Grille and swept lamps follow the rounded front and rear valances.
    if (k)
      body.patch(
        [0.19, 0.55, 0.78].map((h) => [-0.5, 0, 0.5].map((f) => face(f, h, 0.029))),
        dark,
        true
      );
    for (const q of signs) {
      const band = (h, depth) => [0.5, 0.74, 1].map((f) => face(q * f, h + f * 0.085, depth));
      body.patch(
        [band(0.55, 0.023), band(0.774, 0.023)],
        k ? [0.052, 0.074, 0.091] : [0.24, 0.008, 0.012],
        q === s
      );
      (k ? front : rear).patch(
        [band(0.636, 0.035), band(0.734, 0.035)],
        k ? [0.81, 0.88, 0.95] : [0.76, 0.014, 0.012],
        q === s
      );
    }
    const [x, y] = face(0, 0.447, 0.043);
    plates.push(
      Geo.quad(0.511, 0.12)
        .rotateY((s * PI) / 2)
        .translate(x, y, 0)
    );
  }
  const model = {
    paint: paint.geometry(),
    body: body.geometry(),
    glass: panes.geometry(),
    front: front.geometry(),
    rear: rear.geometry(),
    plate: Geo.combine(plates),
  };
  const seams = new Float32Array(paint.xyz.length).fill(10);
  model.paint.setAttribute('doorJoints', new Geo.Attribute(seams, 3));
  Object.defineProperty(model, 'axles', { value: axles });
  return model;
}
