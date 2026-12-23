// Mutable survey coordinates for the procedural builders. Use Babylon for
// rotations, projection and composition, without allocating scene nodes.
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { smoothstep } from '../light-profile.mjs';
import { linear } from '../linear-color.mjs';
export const scalar = {
  smoothstep,
  ceilPowerOfTwo: (x) => 2 ** Math.ceil(Math.log2(x)),
  lerp: (a, b, t) => a + (b - a) * t,
  clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
  degToRad: (x) => (x * Math.PI) / 180,
  radToDeg: (x) => (x * 180) / Math.PI,
};
export class UV {
  constructor(x = 0, y = 0) {
    this.set(x, y);
  }
  set(x, y) {
    this.x = x;
    this.y = y;
    return this;
  }
  copy(v) {
    return this.set(v.x, v.y);
  }
  clone() {
    return new UV(this.x, this.y);
  }
  toArray(a = [], i = 0) {
    a[i] = this.x;
    a[i + 1] = this.y;
    return a;
  }
  fromArray(a, i = 0) {
    return this.set(a[i], a[i + 1]);
  }
  distanceTo(q) {
    return Math.hypot(q.x - this.x, q.y - this.y);
  }
  distanceToSquared(q) {
    return (this.x - q.x) ** 2 + (this.y - q.y) ** 2;
  }
  cross(q) {
    return this.x * q.y - this.y * q.x;
  }
  lerp(v, t) {
    return this.set(scalar.lerp(this.x, v.x, t), scalar.lerp(this.y, v.y, t));
  }
  addScaledVector(v, t) {
    this.x += v.x * t;
    this.y += v.y * t;
    return this;
  }
  add(v) {
    return this.addScaledVector(v, 1);
  }
  sub(v) {
    return this.addScaledVector(v, -1);
  }
  multiplyScalar(t) {
    return this.set(this.x * t, this.y * t);
  }
  dot(v) {
    return this.x * v.x + this.y * v.y;
  }
  length() {
    return Math.hypot(this.x, this.y);
  }
  normalize() {
    const n = this.length() || 1;
    return this.set(this.x / n, this.y / n);
  }
}
export class Point {
  constructor(x = 0, y = 0, z = 0) {
    this.set(x, y, z);
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  *[Symbol.iterator]() {
    yield this.x;
    yield this.y;
    yield this.z;
  }
  setScalar(s) {
    return this.set(s, s, s);
  }
  copy(p) {
    return this.set(p.x, p.y, p.z);
  }
  clone() {
    return new Point(this.x, this.y, this.z);
  }
  fromArray(a, i = 0) {
    return this.set(a[i], a[i + 1], a[i + 2]);
  }
  fromBufferAttribute(a, i) {
    return this.set(a.getX(i), a.getY(i), a.getZ(i));
  }
  toArray(a = [], i = 0) {
    a[i] = this.x;
    a[i + 1] = this.y;
    a[i + 2] = this.z;
    return a;
  }
  addScaledVector(q, s) {
    this.x += s * q.x;
    this.y += s * q.y;
    this.z += s * q.z;
    return this;
  }
  add(p) {
    return this.addScaledVector(p, 1);
  }
  sub(p) {
    return this.addScaledVector(p, -1);
  }
  subVectors(a, b) {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  addVectors(a, b) {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z);
  }
  multiplyScalar(t) {
    return this.set(this.x * t, this.y * t, this.z * t);
  }
  negate() {
    return this.multiplyScalar(-1);
  }
  dot(p) {
    return this.x * p.x + this.y * p.y + this.z * p.z;
  }
  cross(p) {
    return this.crossVectors(this, p);
  }
  crossVectors(a, b) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  lengthSq() {
    return this.dot(this);
  }
  length() {
    return Math.sqrt(this.lengthSq());
  }
  normalize() {
    return this.multiplyScalar(1 / (this.length() || 1));
  }
  distanceToSquared(p) {
    return (this.x - p.x) ** 2 + (this.y - p.y) ** 2 + (this.z - p.z) ** 2;
  }
  distanceTo(p) {
    return Math.sqrt(this.distanceToSquared(p));
  }
  lerpVectors(a, b, t) {
    return this.set(scalar.lerp(a.x, b.x, t), scalar.lerp(a.y, b.y, t), scalar.lerp(a.z, b.z, t));
  }
  lerp(p, t) {
    return this.lerpVectors(this, p, t);
  }
  equals(p) {
    return this.x === p.x && this.y === p.y && this.z === p.z;
  }
  project(camera) {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  }
  transformDirection(m) {
    const a = m.elements,
      { x, y, z } = this;
    return this.set(
      a[0] * x + a[4] * y + a[8] * z,
      a[1] * x + a[5] * y + a[9] * z,
      a[2] * x + a[6] * y + a[10] * z
    ).normalize();
  }
  applyMatrix4(m) {
    Vector3.TransformCoordinatesFromFloatsToRef(this.x, this.y, this.z, m.native, this);
    return this;
  }
  applyEuler(v) {
    return this.applyQuaternion(new Rotation().setFromEuler(v));
  }
  applyQuaternion(q) {
    return this.applyMatrix4(new Pose().compose(origin, q, unit));
  }
  setFromMatrixPosition(m) {
    return this.fromArray(m.elements, 12);
  }
  setFromMatrixColumn(m, i) {
    return this.fromArray(m.elements, i * 4);
  }
  copyFromFloats(x, y, z) {
    return this.set(x, y, z);
  }
  get _x() {
    return this.x;
  }
  set _x(v) {
    this.x = v;
  }
  get _y() {
    return this.y;
  }
  set _y(v) {
    this.y = v;
  }
  get _z() {
    return this.z;
  }
  set _z(v) {
    this.z = v;
  }
}
const origin = new Point(),
  unit = new Point(1, 1, 1);
export class Angles extends Point {
  constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
    super(x, y, z);
    this.order = order;
  }
  set(x, y, z, order) {
    super.set(x, y, z);
    if (order) this.order = order;
    return this;
  }
}
export class Rotation extends Quaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) {
    super(x, y, z, w);
  }
  *[Symbol.iterator]() {
    yield this.x;
    yield this.y;
    yield this.z;
    yield this.w;
  }
  angleTo(other) {
    return 2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(this, other))));
  }
  setFromAxisAngle(axis, a) {
    const s = Math.sin(a / 2);
    return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(a / 2));
  }
  setFromUnitVectors(a, b) {
    Quaternion.FromUnitVectorsToRef(new Vector3(a.x, a.y, a.z), new Vector3(b.x, b.y, b.z), this);
    return this;
  }
  setFromEuler(v) {
    this.set(0, 0, 0, 1);
    const part = new Rotation();
    for (const k of v.order || 'XYZ') {
      const a = v[k.toLowerCase()] / 2,
        s = Math.sin(a);
      this.multiply(part.set(k === 'X' ? s : 0, k === 'Y' ? s : 0, k === 'Z' ? s : 0, Math.cos(a)));
    }
    return this;
  }
  multiply(q) {
    this.multiplyToRef(q, this);
    return this;
  }
  premultiply(q) {
    q.multiplyToRef(this, this);
    return this;
  }
  copy(q) {
    return this.copyFrom(q);
  }
  identity() {
    return this.set(0, 0, 0, 1);
  }
  clone() {
    return new Rotation(this.x, this.y, this.z, this.w);
  }
}
export class Pose {
  constructor() {
    this.native = Matrix.Identity();
    this.isMatrix4 = true;
  }
  get elements() {
    return this.native.m;
  }
  decompose(pos, rotation, scale) {
    const p = Vector3.Zero(),
      v = Vector3.One();
    this.native.decompose(v, rotation, p);
    pos.copy(p);
    scale.copy(v);
    return this;
  }
  identity() {
    Matrix.IdentityToRef(this.native);
    return this;
  }
  clone() {
    return new Pose().copy(this);
  }
  copy(a) {
    return this.fromArray(a.elements);
  }
  set(...rows) {
    this.native = Matrix.FromArray(rows).transpose();
    return this;
  }
  fromArray(a, i = 0) {
    Matrix.FromArrayToRef(a, i, this.native);
    return this;
  }
  toArray(a = [], i = 0) {
    this.native.copyToArray(a, i);
    return a;
  }
  compose(p, q, s) {
    Matrix.ComposeToRef(s, q, p, this.native);
    return this;
  }
  makeRotationFromQuaternion(q) {
    return this.compose(origin, q, unit);
  }
  makeRotationFromEuler(e) {
    return this.compose(origin, new Rotation().setFromEuler(e), unit);
  }
  makeRotationX(a) {
    Matrix.RotationXToRef(a, this.native);
    return this;
  }
  makeRotationY(a) {
    Matrix.RotationYToRef(a, this.native);
    return this;
  }
  makeRotationZ(a) {
    Matrix.RotationZToRef(a, this.native);
    return this;
  }
  scale(v) {
    return this.multiply(new Pose().makeScale(v.x, v.y, v.z));
  }
  makeScale(x, y, z) {
    Matrix.ScalingToRef(x, y, z, this.native);
    return this;
  }
  makeTranslation(x, y, z) {
    this.identity();
    return this.setPosition(x, y, z);
  }
  makeShear(xy, xz, yx, yz, zx, zy) {
    return this.set(1, yx, zx, 0, xy, 1, zy, 0, xz, yz, 1, 0, 0, 0, 0, 1);
  }
  setPosition(x, y, z) {
    if (typeof x === 'object') ({ x, y, z } = x);
    this.native.setTranslationFromFloats(x, y, z);
    return this;
  }
  multiplyMatrices(a, b) {
    b.native.multiplyToRef(a.native, this.native);
    return this;
  }
  premultiply(a) {
    return this.multiplyMatrices(a, this);
  }
  multiply(b) {
    return this.multiplyMatrices(this, b);
  }
  invert() {
    this.native.invert();
    return this;
  }
  determinant() {
    return this.native.determinant();
  }
  equals(a) {
    return this.native.equals(a.native);
  }
}
export class Pigment extends Color3 {
  constructor(r = 0xffffff, g, b) {
    super();
    if (g === undefined) this.set(r);
    else this.setRGB(r, g, b);
  }
  set(c) {
    if (typeof c === 'object') return this.copy(c);
    return this.setHex(typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
  }
  setHex(v) {
    return this.setRGB(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 'srgb');
  }
  setRGB(r, g, b, encoding) {
    if (encoding === 'srgb') {
      r = linear(r);
      g = linear(g);
      b = linear(b);
    }
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
  copy(c) {
    return this.setRGB(c.r, c.g, c.b);
  }
  clone() {
    return new Pigment(this.r, this.g, this.b);
  }
  getHex(space = 'srgb') {
    const c = space === 'srgb' ? this.toGammaSpace(true) : this;
    return parseInt(c.toHexString().slice(1), 16);
  }
  multiplyScalar(t) {
    return this.scaleInPlace(t);
  }
  multiply(c) {
    return this.multiplyInPlace(c);
  }
  lerp(c, t) {
    return this.lerpColors(this, c, t);
  }
  lerpColors(a, b, t) {
    return this.setRGB(scalar.lerp(a.r, b.r, t), scalar.lerp(a.g, b.g, t), scalar.lerp(a.b, b.b, t));
  }
  fromBufferAttribute(a, i) {
    return this.setRGB(a.getX(i), a.getY(i), a.getZ(i));
  }
  fromArray(a, i = 0) {
    return this.setRGB(a[i], a[i + 1], a[i + 2]);
  }
  toArray(a = [], i = 0) {
    a[i] = this.r;
    a[i + 1] = this.g;
    a[i + 2] = this.b;
    return a;
  }
}
import { Vector4 } from '@babylonjs/core/Maths/math.vector.js';
export class Tuple extends Vector4 {
  fromBufferAttribute(a, i) {
    return this.set(a.getX(i), a.getY(i), a.getZ(i), a.getW(i));
  }
}
export class Volume {
  setFromProjectionMatrix(m) {
    const e = m.elements;
    this.planes = [];
    for (const i of [0, 1, 2])
      for (const side of [-1, 1]) {
        const p = [0, 4, 8, 12].map((k) => e[k + 3] + side * e[k + i]),
          l = Math.hypot(...p.slice(0, 3));
        const plane = p.map((x) => x / l);
        plane.distanceToPoint = (v) => plane[0] * v.x + plane[1] * v.y + plane[2] * v.z + plane[3];
        this.planes.push(plane);
      }
    return this;
  }
  intersectsSphere(s) {
    const p = s.center;
    return this.planes.every(([x, y, z, d]) => p.x * x + p.y * y + p.z * z + d >= -s.radius);
  }
  intersectsBox(b) {
    return this.planes.every(
      ([x, y, z, d]) =>
        b[x < 0 ? 'min' : 'max'].x * x +
          b[y < 0 ? 'min' : 'max'].y * y +
          b[z < 0 ? 'min' : 'max'].z * z +
          d >=
        0
    );
  }
}
export class Triangle {
  constructor(a, b, c) {
    Object.assign(this, { a, b, c });
  }
  closestPointToPoint(p, out) {
    const { a, b, c } = this;
    const u = b.clone().sub(a),
      v = c.clone().sub(a),
      r = p.clone().sub(a);
    const s = u.dot(u),
      t = v.dot(v),
      k = u.dot(v),
      det = s * t - k * k;
    const x = (r.dot(u) * t - r.dot(v) * k) / det,
      y = (r.dot(v) * s - r.dot(u) * k) / det;
    if (x >= 0 && y >= 0 && x + y <= 1) return out.copy(a).addScaledVector(u, x).addScaledVector(v, y);
    let min = Infinity;
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const d = to.clone().sub(from),
        w = p.clone().sub(from);
      const q = from.clone().addScaledVector(d, scalar.clamp(d.dot(w) / (d.lengthSq() || 1), 0, 1));
      const gap = q.distanceToSquared(p);
      if (gap < min) {
        min = gap;
        out.copy(q);
      }
    }
    return out;
  }
}

// CPU frustum and sight line used by streaming, culling and camera tests.
export class View {
  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    Object.assign(this, { fov, aspect, near, far });
    this.isPerspectiveCamera = true;
    this.position = new Point();
    this.target = new Point(0, 0, -1);
    this.up = new Point(0, 1, 0);
    this.rotation = new Angles();
    this.matrixWorld = new Pose();
    this.matrixWorldInverse = new Pose();
    this.projectionMatrix = new Pose();
    this.updateProjectionMatrix();
    this.updateMatrixWorld();
  }
  updateProjectionMatrix() {
    this.projectionMatrix.native = Matrix.PerspectiveFovRH(
      scalar.degToRad(this.fov),
      this.aspect,
      this.near,
      this.far
    );
  }
  lookAt(x, y, z) {
    if (typeof x === 'number') this.target.set(x, y, z);
    else this.target.copy(x);
    this.directed = true;
    this.updateMatrixWorld();
  }
  get quaternion() {
    const r = new Rotation();
    Quaternion.FromRotationMatrixToRef(this.matrixWorld.native, r);
    return r;
  }
  clone() {
    const v = new View(this.fov, this.aspect, this.near, this.far);
    v.position.copy(this.position);
    v.rotation.copy(this.rotation);
    if (this.directed) v.lookAt(this.target);
    v.updateMatrixWorld();
    return v;
  }
  getWorldDirection(out) {
    return out.setFromMatrixColumn(this.matrixWorld, 2).negate().normalize();
  }
  updateMatrixWorld() {
    if (!this.directed) {
      this.matrixWorld.compose(this.position, new Rotation().setFromEuler(this.rotation), unit);
      this.matrixWorldInverse.copy(this.matrixWorld).invert();
      return;
    }
    const asVector = (p) => new Vector3(p.x, p.y, p.z);
    const up = asVector(this.up);
    if (this.position.x === this.target.x && this.position.z === this.target.z) up.set(0, 0, -1);
    this.matrixWorldInverse.native = Matrix.LookAtRH(asVector(this.position), asVector(this.target), up);
    this.matrixWorld.copy(this.matrixWorldInverse).invert();
  }
}

export class ParallelView extends View {
  constructor(left, right, top, bottom, near, far) {
    super(50, 1, near, far);
    Object.assign(this, { left, right, top, bottom });
    this.updateProjectionMatrix();
  }
  updateProjectionMatrix() {
    if (this.left !== undefined)
      this.projectionMatrix.native = Matrix.OrthoOffCenterRH(
        this.left,
        this.right,
        this.bottom,
        this.top,
        this.near,
        this.far
      );
  }
}
