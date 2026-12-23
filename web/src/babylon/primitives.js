// Manufacture indexed, right-handed surface streams directly in model space.
// The district batcher consumes the streams without allocating scene nodes.
import { Vector3, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { triangles } from './surface-data.js';

const tau = 2 * Math.PI;

export function segmentMatrix(a, b) {
  const axis = b.subtract(a);
  const length = axis.length();
  const q = Quaternion.Identity();
  if (length) Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis.scale(1 / length), q);
  return Matrix.Compose(new Vector3(1, length, 1), q, Vector3.Center(a, b));
}

export function dome(radius, lon = 64, lat = 32) {
  const p = [],
    normals = [],
    uv = [],
    idx = [];
  for (let j = 0; j <= lat; j++) {
    const v = j / lat,
      a = Math.PI * v;
    for (let i = 0; i <= lon; i++) {
      const u = i / lon;
      const x = -Math.cos(tau * u) * Math.sin(a),
        y = Math.cos(a),
        z = Math.sin(tau * u) * Math.sin(a);
      p.push(radius * x, radius * y, radius * z);
      normals.push(x, y, z);
      uv.push(u + (j === 0 ? 0.5 : j === lat ? -0.5 : 0) / lon, 1 - v);
      const k = j * (lon + 1) + i;
      if (i < lon && j < lat) {
        if (j) idx.push(k + 1, k, k + lon + 2);
        if (j + 1 < lat) idx.push(k, k + lon + 1, k + lon + 2);
      }
    }
  }
  return triangles(p, idx, null, uv, Float32Array.from(normals));
}

export function cylinder(radius, height, steps, closed = true) {
  const p = [],
    normals = [],
    idx = [];
  for (let i = 0; i <= steps; i++) {
    const a = (tau * i) / steps,
      x = Math.sin(a),
      z = Math.cos(a);
    for (const sign of [-1, 1]) {
      p.push(x * radius, (sign * height) / 2, z * radius);
      normals.push(x, 0, z);
    }
    const k = 2 * i;
    if (i < steps) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  if (closed)
    for (const sign of [-1, 1]) {
      const center = p.length / 3;
      p.push(0, (sign * height) / 2, 0);
      normals.push(0, sign, 0);
      for (let i = 0; i <= steps; i++) {
        const a = (tau * i) / steps;
        p.push(radius * Math.sin(a), (sign * height) / 2, radius * Math.cos(a));
        normals.push(0, sign, 0);
        if (i) idx.push(center, center + i + (sign < 0 ? 1 : 0), center + i + (sign < 0 ? 0 : 1));
      }
    }
  return triangles(p, idx, null, null, Float32Array.from(normals));
}

export function ringSurface(r, t, sides, steps) {
  const p = [],
    normals = [],
    idx = [];
  for (let j = 0; j <= sides; j++)
    for (let i = 0; i <= steps; i++) {
      const a = (tau * i) / steps,
        b = (tau * j) / sides,
        x = Math.cos(a),
        y = Math.sin(a),
        c = Math.cos(b),
        z = Math.sin(b);
      p.push(x * (r + t * c), y * (r + t * c), z * t);
      normals.push(c * x, c * y, z);
      const k = j * (steps + 1) + i;
      if (j < sides && i < steps) idx.push(k, k + 1, k + steps + 1, k + 1, k + steps + 2, k + steps + 1);
    }
  return triangles(p, idx, null, null, Float32Array.from(normals));
}

// Six bevel patches share the same inner box and radius. A five-interval
// edge leaves two samples on each rounded side and one flat centre span.
export function cushion(w, h, d, r) {
  const p = [],
    normals = [],
    idx = [];
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...half);
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const u = (axis + 1) % 3,
        v = (axis + 2) % 3;
      for (let j = 0; j <= 5; j++)
        for (let i = 0; i <= 5; i++) {
          const n = [],
            base = [],
            k = p.length / 3;
          base[axis] = sign * (half[axis] - r);
          n[axis] = sign;
          for (const [a, t] of [
            [u, i],
            [v, j],
          ]) {
            base[a] = (t < 3 ? -1 : 1) * (half[a] - r);
            n[a] = t < 3 ? t / 2 - 1 : (t - 3) / 2;
          }
          const len = Math.hypot(...n);
          for (let a = 0; a < 3; a++) {
            normals.push(n[a] / len);
            p.push(base[a] + (n[a] * r) / len);
          }
          if (i < 5 && j < 5) {
            const b = sign > 0 ? k + 1 : k + 6,
              c = sign > 0 ? k + 6 : k + 1;
            idx.push(k, b, c, b, k + 7, c);
          }
        }
    }
  return triangles(p, idx, null, null, Float32Array.from(normals));
}

export function transform(g, matrix) {
  const { position, normal } = g.attributes;
  const n = new Matrix();
  matrix.toNormalMatrix(n);
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    Vector3.TransformCoordinatesFromFloatsToRef(
      position.getX(i),
      position.getY(i),
      position.getZ(i),
      matrix,
      v
    );
    position.setXYZ(i, v.x, v.y, v.z);
    Vector3.TransformNormalFromFloatsToRef(normal.getX(i), normal.getY(i), normal.getZ(i), n, v);
    v.normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
