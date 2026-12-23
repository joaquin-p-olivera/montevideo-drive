import earcut from 'earcut';
import { Point, UV } from './spatial.js';
import { Streams, Floats, combine } from './streams.js';
const tau = 2 * Math.PI;
function surface(pos, uv, indices, normals) {
  const g = new Streams()
    .setAttribute('position', new Floats(pos, 3))
    .setAttribute('uv', new Floats(uv, 2))
    .setIndex(indices);
  return normals ? g.setAttribute('normal', new Floats(normals, 3)) : g.computeVertexNormals();
}
// Generate UV grids with explicit seam vertices. Faces use right-handed
// winding throughout the survey, including rotations into the Y-up frame.
function grid(cols, rows, sample, flip = false) {
  const p = [],
    n = [],
    uv = [],
    idx = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows,
        [pt, normal, tex] = sample(u, v, i, j);
      p.push(...pt);
      if (normal) n.push(...normal);
      uv.push(...(tex || [u, 1 - v]));
      if (i && j) {
        const d = p.length / 3 - 1,
          c = d - 1,
          b = d - cols - 1,
          a = b - 1;
        idx.push(...(flip ? [a, b, c, c, b, d] : [a, c, b, c, d, b]));
      }
    }
  return surface(p, uv, idx, n.length ? n : null);
}
export function quad(w = 1, h = 1, cols = 1, rows = 1) {
  const g = grid(cols, rows, (u, v) => [
    [(u - 0.5) * w, (0.5 - v) * h, 0],
    [0, 0, 1],
  ]);
  g.parameters = { width: w, height: h };
  return g;
}
export function box(w = 1, h = 1, d = 1, nx = 1, ny = 1, nz = 1) {
  const faces = [];
  for (const s of [1, -1])
    faces.push(
      grid(nz, ny, (u, v) => [
        [(s * w) / 2, (0.5 - v) * h, s * (0.5 - u) * d],
        [s, 0, 0],
      ])
    );
  for (const s of [1, -1])
    faces.push(
      grid(nx, nz, (u, v) => [
        [(u - 0.5) * w, (s * h) / 2, s * (v - 0.5) * d],
        [0, s, 0],
      ])
    );
  for (const s of [1, -1])
    faces.push(
      grid(nx, ny, (u, v) => [
        [s * (u - 0.5) * w, (0.5 - v) * h, (s * d) / 2],
        [0, 0, s],
      ])
    );
  const shape = combine(faces, true);
  shape.parameters = { width: w, height: h, depth: d };
  return shape;
}
export function bevel(w, h, d, steps = 2, r = 0.1) {
  const k = 2 * steps + 1;
  r = Math.min(r, w / 2, h / 2, d / 2);
  const g = box(1, 1, 1, k, k, k).toNonIndexed(),
    { position: p, normal: n } = g.attributes;
  const v = new Point(),
    edge = new Point(),
    half = [w / 2 - r, h / 2 - r, d / 2 - r];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    edge.set(...v.toArray().map((x) => Math.sign(x) * (0.5 - 0.5 / k)));
    const dirs = edge.toArray().map((x, j) => Math.sign(x) * half[j]);
    v.sub(edge).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(r).add(edge.fromArray(dirs));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
export function disc(r = 1, segments = 32, start = 0, span = tau) {
  const p = [0, 0, 0],
    uv = [0.5, 0.5],
    idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = start + (span * i) / segments,
      x = Math.cos(t),
      y = Math.sin(t);
    p.push(x * r, y * r, 0);
    uv.push(0.5 + 0.5 * x, 0.5 + 0.5 * y);
    if (i) idx.push(0, i, i + 1);
  }
  return surface(p, uv, idx);
}
export function annulus(a, b, n = 32, m = 1, start = 0, span = tau) {
  return grid(n, m, (u, v) => {
    const t = start + u * span,
      r = a + v * (b - a),
      x = Math.cos(t) * r,
      y = Math.sin(t) * r;
    return [
      [x, y, 0],
      [0, 0, 1],
      [0.5 + (0.5 * x) / b, 0.5 + (0.5 * y) / b],
    ];
  });
}
export function cylinder(
  top = 1,
  base = 1,
  h = 1,
  sides = 32,
  bands = 1,
  open = false,
  start = 0,
  span = tau
) {
  const slope = (base - top) / h,
    len = Math.hypot(1, slope);
  const body = grid(sides, bands, (u, v) => {
    const a = start + u * span,
      x = Math.sin(a),
      z = Math.cos(a),
      r = top + (base - top) * v;
    return [
      [r * x, h * (0.5 - v), r * z],
      [x / len, slope / len, z / len],
    ];
  });
  if (open) return body;
  const parts = [body];
  for (const sign of [1, -1]) {
    const r = sign > 0 ? top : base;
    if (r <= 0) continue;
    const p = [],
      uv = [],
      idx = [];
    for (let i = 0; i < sides; i++) {
      p.push(0, (sign * h) / 2, 0);
      uv.push(0.5, 0.5);
    }
    for (let i = 0; i <= sides; i++) {
      const t = start + (span * i) / sides,
        x = Math.sin(t),
        z = Math.cos(t);
      p.push(x * r, (sign * h) / 2, z * r);
      uv.push(0.5 + 0.5 * z, 0.5 + sign * 0.5 * x);
      const k = i + sides;
      if (i < sides) idx.push(...(sign > 0 ? [i, k, k + 1] : [i, k + 1, k]));
    }
    parts.push(surface(p, uv, idx));
  }
  return combine(parts, true);
}
export function globe(r = 1, lon = 32, lat = 16, start = 0, span = tau, polar = 0, range = Math.PI) {
  const geo = grid(lon, lat, (u, v) => {
    const t = start + u * span,
      a = polar + v * range,
      n = [-Math.cos(t) * Math.sin(a), Math.cos(a), Math.sin(t) * Math.sin(a)];
    return [n.map((x) => x * r), n];
  });
  const idx = [];
  for (let j = 0; j < lat; j++)
    for (let i = 0; i < lon; i++) {
      const a = j * (lon + 1) + i,
        b = a + lon + 1;
      if (j || polar > 0) idx.push(a + 1, a, b);
      if (j < lat - 1 || polar + range < Math.PI) idx.push(a + 1, b, b + 1);
    }
  return geo.setIndex(idx);
}
export function hoop(radius, tube, sides = 12, segments = 48, angle = tau) {
  return grid(
    segments,
    sides,
    (u, v) => {
      const x = Math.cos(u * angle),
        y = Math.sin(u * angle),
        c = Math.cos(tau * v),
        s = Math.sin(tau * v),
        r = radius + tube * c;
      return [
        [r * x, r * y, tube * s],
        [x * c, y * c, s],
      ];
    },
    true
  );
}
export function lathe(points, n = 12, start = 0, span = tau) {
  return grid(
    points.length - 1,
    n,
    (u, v, i) => {
      const a = start + v * span,
        p = points[i],
        before = points[Math.max(0, i - 1)],
        after = points[Math.min(points.length - 1, i + 1)],
        s = Math.sin(a),
        c = Math.cos(a),
        r = after.y - before.y;
      return [
        [s * p.x, p.y, c * p.x],
        new Point(s * r, before.x - after.x, c * r).normalize().toArray(),
        [v, u],
      ];
    },
    true
  );
}
export function capsule(r, h, bands = 4, n = 8) {
  const p = [];
  for (const sign of [-1, 1])
    for (let i = 0; i <= bands; i++) {
      const a = ((i / bands + (sign < 0 ? -1 : 0)) * Math.PI) / 2;
      p.push(new UV(r * Math.cos(a), (sign * h) / 2 + r * Math.sin(a)));
    }
  return lathe(p, n);
}
export class Outline {
  constructor(points = []) {
    this.points = points;
  }
  moveTo(x, y) {
    this.points = [new UV(x, y)];
    return this;
  }
  lineTo(x, y) {
    this.points.push(new UV(x, y));
    return this;
  }
}
export const polygons = {
  isClockWise(p) {
    return (
      p.reduce((a, v, i) => {
        const q = p[(i + 1) % p.length];
        return a + v.x * q.y - v.y * q.x;
      }, 0) < 0
    );
  },
  triangulateShape(points, holes = []) {
    const { vertices, holes: offsets } = earcutData(points, holes);
    const ids = earcut(vertices, offsets),
      out = [];
    for (let i = 0; i < ids.length; i += 3) out.push(ids.slice(i, i + 3));
    return out;
  },
};
function earcutData(points, holes) {
  const vertices = [],
    offsets = [];
  for (const ring of [points, ...holes]) {
    if (vertices.length) offsets.push(vertices.length / 2);
    for (const p of ring) vertices.push(p.x, p.y);
  }
  return { vertices, holes: offsets };
}
export function polygon(shape) {
  const { vertices } = earcutData(shape.points, []);
  return surface(
    shape.points.flatMap((p) => [p.x, p.y, 0]),
    vertices,
    earcut(vertices)
  );
}
export function extrude(shape, { depth = 1 } = {}) {
  const points = shape.points.slice();
  if (polygons.isClockWise(points)) points.reverse();
  const top = polygon(new Outline(points)).translate(0, 0, depth),
    bottom = top.clone().translate(0, 0, -depth);
  bottom.index.array.reverse();
  bottom.computeVertexNormals();
  const walls = points.map((p, i) => {
    const b = points[(i + 1) % points.length];
    return grid(
      1,
      1,
      (u, v) => {
        const q = u ? b : p;
        return [[q.x, q.y, v * depth]];
      },
      true
    );
  });
  return combine([bottom, top, ...walls]).toNonIndexed();
}
// Arc length lookup for curved balconies and swept accessories.
export class Path {
  constructor(points) {
    this.samples = [];
    this.lengths = [];
    let length = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[Math.max(0, i - 1)],
        b = points[i],
        c = points[i + 1],
        d = points[Math.min(i + 2, points.length - 1)];
      for (let j = i ? 1 : 0; j <= 48; j++) {
        const t = j / 48,
          v = new Point();
        for (const k of ['x', 'y', 'z'])
          v[k] =
            b[k] +
            t *
              ((c[k] - a[k]) * 0.5 +
                t *
                  (a[k] -
                    2.5 * b[k] +
                    2 * c[k] -
                    0.5 * d[k] +
                    t * (1.5 * (b[k] - c[k]) + 0.5 * (d[k] - a[k]))));
        if (this.samples.length) length += this.samples.at(-1).distanceTo(v);
        this.samples.push(v);
        this.lengths.push(length);
      }
    }
  }
  getPointAt(t, out = new Point()) {
    return out.copy(this.sample(t));
  }
  getTangentAt(t, out = new Point()) {
    return out.subVectors(this.sample(t + 0.0001), this.sample(t - 0.0001)).normalize();
  }
  getLength() {
    return this.lengths.at(-1);
  }
  sample(t) {
    const d = this.lengths.at(-1) * Math.max(0, Math.min(1, t));
    const i = Math.max(
      1,
      this.lengths.findIndex((x) => x >= d)
    );
    return new Point().lerpVectors(
      this.samples[i - 1],
      this.samples[i],
      (d - this.lengths[i - 1]) / (this.lengths[i] - this.lengths[i - 1] || 1)
    );
  }
  getSpacedPoints(n) {
    return Array.from({ length: n + 1 }, (_, i) => this.sample(i / n));
  }
}
export function tube(path, steps, r, sides) {
  const rings = [];
  let axis = new Point(0, 0, 1);
  for (let i = 0; i <= steps; i++) {
    const dir = path.getTangentAt(i / steps);
    if (Math.abs(dir.dot(axis)) > 0.999) axis = new Point(0, 1, 0);
    const other = dir.clone().cross(axis).normalize();
    axis = other.clone().cross(dir).normalize();
    rings.push([path.sample(i / steps), axis, other]);
  }
  return grid(
    sides,
    steps,
    (u, v, j, i) => {
      const [center, a, b] = rings[i],
        normal = a
          .clone()
          .multiplyScalar(Math.cos(u * tau))
          .addScaledVector(b, Math.sin(u * tau));
      return [center.clone().addScaledVector(normal, r).toArray(), normal.toArray()];
    },
    true
  );
}
