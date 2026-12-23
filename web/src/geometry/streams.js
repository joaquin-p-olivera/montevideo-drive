import { Point, Pose, Rotation, Angles, Pigment, UV } from './spatial.js';
import { triangles } from '../babylon/surface-data.js';

export class Attribute {
  constructor(array, itemSize, normalized = false) {
    this.array = array;
    this.itemSize = itemSize;
    this.normalized = normalized;
    this.version = 0;
    this.updateRanges = [];
  }
  get count() {
    return this.array.length / this.itemSize;
  }
  copy(other) {
    this.array = other.array.slice();
    return this;
  }
  getComponent(i, k) {
    return this.array[i * this.itemSize + k];
  }
  getX(i) {
    return this.getComponent(i, 0);
  }
  getY(i) {
    return this.getComponent(i, 1);
  }
  getZ(i) {
    return this.getComponent(i, 2);
  }
  getW(i) {
    return this.getComponent(i, 3);
  }
  setX(i, v) {
    this.array[i * this.itemSize] = v;
    return this;
  }
  setY(i, v) {
    this.array[i * this.itemSize + 1] = v;
    return this;
  }
  setZ(i, v) {
    this.array[i * this.itemSize + 2] = v;
    return this;
  }
  setXY(i, x, y) {
    return this.setX(i, x).setY(i, y);
  }
  setXYZ(i, x, y, z) {
    return this.setXY(i, x, y).setZ(i, z);
  }
  setXYZW(i, x, y, z, w) {
    this.setXYZ(i, x, y, z);
    this.array[i * this.itemSize + 3] = w;
    return this;
  }
  set needsUpdate(v) {
    if (v) this.version++;
  }
  setUsage(usage) {
    this.usage = usage;
    return this;
  }
  addUpdateRange(start, count) {
    this.updateRanges.push({ start, count });
  }
  clearUpdateRanges() {
    this.updateRanges.length = 0;
  }
  clone() {
    return new Attribute(this.array.slice(), this.itemSize, this.normalized);
  }
}
export class Floats extends Attribute {
  constructor(a, ...args) {
    super(new Float32Array(a), ...args);
  }
}
export class Shorts extends Attribute {
  constructor(a, ...args) {
    super(new Int16Array(a), ...args);
  }
}
export class Ball {
  constructor(center = new Point(), radius = -1) {
    this.center = center;
    this.radius = radius;
  }
  clone() {
    return new Ball(this.center.clone(), this.radius);
  }
}
export class Bounds {
  constructor(min = new Point().setScalar(Infinity), max = new Point().setScalar(-Infinity)) {
    Object.assign(this, { min, max });
  }
  makeEmpty() {
    this.min.setScalar(Infinity);
    this.max.setScalar(-Infinity);
    return this;
  }
  expandByPoint(p) {
    for (const k of ['x', 'y', 'z']) {
      this.min[k] = Math.min(this.min[k], p[k]);
      this.max[k] = Math.max(this.max[k], p[k]);
    }
    return this;
  }
  expandByScalar(d) {
    for (const k of ['x', 'y', 'z']) {
      this.min[k] -= d;
      this.max[k] += d;
    }
    return this;
  }
  union(other) {
    return this.expandByPoint(other.min).expandByPoint(other.max);
  }
  getCenter(out) {
    return out.addVectors(this.min, this.max).multiplyScalar(0.5);
  }
  getSize(out) {
    return out.subVectors(this.max, this.min);
  }
  getBoundingSphere(out) {
    this.getCenter(out.center);
    out.radius = this.min.distanceTo(this.max) * 0.5;
    return out;
  }
  distanceToPoint(p) {
    return Math.hypot(...['x', 'y', 'z'].map((k) => Math.max(0, this.min[k] - p[k], p[k] - this.max[k])));
  }
  clone() {
    return new Bounds(this.min.clone(), this.max.clone());
  }
}
let serial = 0;
export class Streams {
  constructor() {
    this.attributes = {};
    this.index = null;
    this.groups = [];
    this.userData = {};
    this.id = ++serial;
    this.drawRange = { start: 0, count: Infinity };
  }
  setIndex(a) {
    if (Array.isArray(a)) a = a.some((x) => x >= 65535) ? new Uint32Array(a) : new Uint16Array(a);
    this.index = ArrayBuffer.isView(a) ? new Attribute(a, 1) : a;
    return this;
  }
  getIndex() {
    return this.index;
  }
  setAttribute(k, a) {
    this.attributes[k] = a;
    return this;
  }
  getAttribute(k) {
    return this.attributes[k];
  }
  deleteAttribute(k) {
    delete this.attributes[k];
    return this;
  }
  setDrawRange(start, count) {
    this.drawRange = { start, count };
  }
  addGroup(start, count, materialIndex = 0) {
    this.groups.push({ start, count, materialIndex });
  }
  clearGroups() {
    this.groups = [];
  }
  clone() {
    const g = new Streams();
    for (const [k, v] of Object.entries(this.attributes)) g.setAttribute(k, v.clone());
    g.setIndex(this.index?.clone() ?? null);
    g.groups = this.groups.map((a) => ({ ...a }));
    g.userData = { ...this.userData };
    return g;
  }
  toNonIndexed() {
    if (!this.index) return this;
    const g = new Streams();
    for (const [k, a] of Object.entries(this.attributes)) {
      const s = a.itemSize,
        out = new a.array.constructor(this.index.count * s);
      let j = 0;
      for (const i of this.index.array) for (let c = 0; c < s; c++) out[j++] = a.array[i * s + c];
      g.setAttribute(k, new Attribute(out, s, a.normalized));
    }
    g.groups = this.groups.slice();
    return g;
  }
  computeVertexNormals() {
    const n = triangles(this.attributes.position.array, this.index?.array).attributes.normal.array;
    this.setAttribute('normal', new Attribute(n, 3));
    return this;
  }
  computeBoundingBox() {
    const b = (this.boundingBox = new Bounds()),
      p = this.attributes.position,
      v = new Point();
    for (let i = 0; i < p.count; i++) b.expandByPoint(v.fromBufferAttribute(p, i));
  }
  computeBoundingSphere() {
    this.computeBoundingBox();
    const c = this.boundingBox.getCenter(new Point()),
      p = this.attributes.position,
      v = new Point();
    let r = 0;
    for (let i = 0; i < p.count; i++) r = Math.max(r, c.distanceToSquared(v.fromBufferAttribute(p, i)));
    this.boundingSphere = new Ball(c, Math.sqrt(r));
  }
  applyMatrix4(pose) {
    const { position: p, normal: n } = this.attributes;
    const q = new Point();
    const inv = n && pose.clone().invert().elements;
    for (let i = 0; i < p.count; i++) {
      q.fromBufferAttribute(p, i).applyMatrix4(pose);
      p.setXYZ(i, q.x, q.y, q.z);
      if (n) {
        const x = n.getX(i),
          y = n.getY(i),
          z = n.getZ(i);
        q.set(
          inv[0] * x + inv[1] * y + inv[2] * z,
          inv[4] * x + inv[5] * y + inv[6] * z,
          inv[8] * x + inv[9] * y + inv[10] * z
        ).normalize();
        n.setXYZ(i, q.x, q.y, q.z);
      }
    }
    if (this.boundingBox) this.computeBoundingBox();
    if (this.boundingSphere) this.computeBoundingSphere();
    return this;
  }
  lookAt(forward) {
    const z = forward.clone().normalize(),
      x = new Point(0, 1, 0).cross(z);
    if (!x.length()) x.x = 1;
    x.normalize();
    const y = z.clone().cross(x);
    return this.applyMatrix4(
      new Pose().set(x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0, 0, 0, 0, 1)
    );
  }
  translate(...v) {
    return this.applyMatrix4(new Pose().makeTranslation(...v));
  }
  scale(...v) {
    return this.applyMatrix4(new Pose().makeScale(...v));
  }
  rotateX(a) {
    return this.applyMatrix4(new Pose().makeRotationX(a));
  }
  rotateY(a) {
    return this.applyMatrix4(new Pose().makeRotationY(a));
  }
  rotateZ(a) {
    return this.applyMatrix4(new Pose().makeRotationZ(a));
  }
  applyQuaternion(q) {
    return this.applyMatrix4(new Pose().compose(new Point(), q, new Point(1, 1, 1)));
  }
  dispose() {}
}
export function concatenate(attrs) {
  const a = attrs[0],
    data = new a.array.constructor(attrs.reduce((s, x) => s + x.array.length, 0));
  let start = 0;
  for (const other of attrs) {
    data.set(other.array, start);
    start += other.array.length;
  }
  return new Attribute(data, a.itemSize, a.normalized);
}
export function combine(parts, groups = false) {
  const g = new Streams();
  if (!parts.length) return g;
  if (parts.some((p) => !p.index)) parts = parts.map((p) => p.toNonIndexed());
  const indices = [];
  let offset = 0;
  for (const [j, p] of parts.entries()) {
    if (groups)
      g.addGroup(p.index ? indices.length : offset, p.index?.count ?? p.attributes.position.count, j);
    if (p.index) for (const k of p.index.array) indices.push(k + offset);
    offset += p.attributes.position.count;
  }
  if (indices.length) g.setIndex(indices);
  for (const key of Object.keys(parts[0].attributes))
    if (parts.every((p) => p.attributes[key]))
      g.setAttribute(key, concatenate(parts.map((p) => p.attributes[key])));
  return g;
}
// CPU-only descriptors. The Babylon batcher chooses the actual GPU materials.
export class Finish {
  constructor(opts = {}) {
    this.id = ++serial;
    this.name = '';
    this.userData = {};
    this.defines = {};
    this.roughness = 1;
    this.metalness = 0;
    this.opacity = 1;
    this.emissiveIntensity = 1;
    Object.assign(this, opts);
    this.color = new Pigment(opts.color ?? 0xffffff);
    this.emissive = new Pigment(opts.emissive ?? 0);
  }
  clone() {
    return new Finish({ ...this, userData: { ...this.userData } });
  }
  dispose() {}
}
export class Raster {
  constructor(image, width, height, format) {
    this.image = width ? { data: image, width, height } : image;
    this.format = format;
    this.repeat = new UV(1, 1);
    this.offset = new UV();
    this.userData = {};
    this.id = ++serial;
  }
  clone() {
    return Object.assign(new Raster(), this);
  }
  dispose() {}
}
export class ImageSource {
  setPath(path) {
    this.path = path;
    return this;
  }
  loadAsync(url) {
    return new Promise((resolve, reject) => this.load(url, resolve, null, reject));
  }
  load(src, ready, progress, fail) {
    const image =
        typeof Image === 'function'
          ? new Image()
          : document.createElementNS('http://www.w3.org/1999/xhtml', 'img'),
      out = new Raster(image);
    image.onload = () => ready?.(out);
    image.onerror = fail;
    image.src = (this.path || '') + src;
    return out;
  }
}
export class Assembly {
  constructor() {
    this.id = ++serial;
    this.name = '';
    this.visible = true;
    this.userData = {};
    this.children = [];
    this.position = new Point();
    this.scale = new Point(1, 1, 1);
    this.rotation = new Angles();
    this._orientation = new Rotation();
    this.matrix = new Pose();
    this.matrixWorld = new Pose();
  }
  getWorldPosition(out) {
    let root = this;
    while (root.parent) root = root.parent;
    root.updateMatrixWorld();
    return out.setFromMatrixPosition(this.matrixWorld);
  }
  get quaternion() {
    const r = this.rotation;
    if (r.x || r.y || r.z) this._orientation.setFromEuler(r);
    return this._orientation;
  }
  add(...parts) {
    for (const p of parts) {
      p.parent?.remove(p);
      p.parent = this;
      this.children.push(p);
    }
    return this;
  }
  remove(p) {
    const i = this.children.indexOf(p);
    if (i >= 0) {
      p.parent = null;
      this.children.splice(i, 1);
    }
    return this;
  }
  traverse(cb) {
    cb(this);
    for (const p of this.children) p.traverse(cb);
  }
  getObjectByName(name) {
    if (this.name === name) return this;
    for (const c of this.children) {
      const found = c.getObjectByName(name);
      if (found) return found;
    }
  }
  updateMatrix() {
    this.matrix.compose(this.position, this.quaternion, this.scale);
  }
  updateMatrixWorld() {
    if (this.matrixAutoUpdate !== false) this.updateMatrix();
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    for (const c of this.children) c.updateMatrixWorld();
  }
}
export class Part extends Assembly {
  constructor(geometry = new Streams(), material = new Finish()) {
    super();
    this.geometry = geometry;
    this.material = material;
    this.isMesh = true;
  }
}
export class Batch extends Part {
  constructor(g, m, count) {
    super(g, m);
    this.count = count;
    this.isInstancedMesh = true;
    this.instanceMatrix = new Floats(count * 16, 16);
    this.instanceColor = null;
    for (let i = 0; i < count * 16; i += 16)
      for (let j = i; j <= i + 15; j += 5) this.instanceMatrix.array[j] = 1;
  }
  setColorAt(i, c) {
    this.instanceColor ??= new Floats(this.instanceMatrix.count * 3, 3);
    this.instanceColor.setXYZ(i, c.r, c.g, c.b);
  }
  getColorAt(i, c) {
    return c.fromArray(this.instanceColor.array, i * 3);
  }
  setMatrixAt(i, m) {
    m.toArray(this.instanceMatrix.array, 16 * i);
  }
  getMatrixAt(i, m) {
    return m.fromArray(this.instanceMatrix.array, 16 * i);
  }
}
export class Levels extends Assembly {
  constructor() {
    super();
    this.levels = [];
  }
  addLevel(object, distance = 0, hysteresis = 0) {
    this.levels.push({ object, distance, hysteresis });
    this.add(object);
    return this;
  }
}
export class Billboard extends Assembly {
  constructor(material) {
    super();
    this.material = material;
    this.isSprite = true;
    this.center = new UV(0.5, 0.5);
  }
}
export class Segments extends Part {
  constructor(...args) {
    super(...args);
    this.isLineSegments = true;
  }
}
export class LayerMap extends Raster {
  constructor(data, width, height, depth) {
    super(data, width, height);
    this.image.depth = depth;
  }
}
