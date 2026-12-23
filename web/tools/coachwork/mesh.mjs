import * as Geo from '../../src/geometry/index.js';
// Offline modelling helpers. All dimensions in metres. Forward +X, up +Y.

export const { PI, sin, cos, abs, sqrt, exp } = Math;
export const mix = (a, b, t) => a + (b - a) * t;
export const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);
export const dark = 0x14181c,
  seal = 0x080a0d,
  satin = 0x687178,
  chrome = 0xc4cbd0;
export const vec = (x, y, z) => new Geo.Point(x, y, z);

// Use a single indexed primitive per finish. Never bake a transform into a
// node, so the game can reuse these buffers with its instancing code.
export class Workshop {
  constructor(hero) {
    this.hero = hero;
    this.parts = new Map();
  }

  add(key, g, color) {
    if (!this.parts.has(key)) this.parts.set(key, []);
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (key !== 'plate') g.deleteAttribute('uv');
    if (!g.attributes.color && key !== 'plate') {
      const c = new Geo.Pigment(color);
      const rgb = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
      g.setAttribute('color', new Geo.Attribute(rgb, 3));
    }
    this.parts.get(key).push(g);
    return g;
  }

  // Parametric sheet. Pick winding from the intended outward direction at
  // its centre. A separate sheet on a folded edge gives a hard crease.
  patch(key, color, nu, nv, out, surface) {
    const us = Array.isArray(nu) ? nu : steps(nu),
      vs = Array.isArray(nv) ? nv : steps(nv);
    const xyz = [],
      idx = [],
      stride = us.length;
    const center = surface(0.5, 0.5);
    const flip =
      typeof out === 'boolean'
        ? out
        : surface(0.501, 0.5)
            .sub(center)
            .cross(surface(0.5, 0.501).sub(center))
            .dot(vec(...out)) < 0;
    for (const [j, v] of vs.entries())
      for (const [i, u] of us.entries()) {
        const p = surface(u, v);
        xyz.push(p.x, p.y, p.z);
        if (i && j) {
          const d = j * stride + i,
            a = d - stride - 1,
            b = a + 1,
            c = d - 1;
          if (flip) idx.push(a, c, b, b, c, d);
          else idx.push(a, b, c, b, d, c);
        }
      }
    const g = new Geo.Streams();
    g.setAttribute('position', new Geo.Floats(xyz, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return this.add(key, g, color);
  }

  oval(key, color, p, x, y, z, angle = 0, n = this.hero ? 16 : 8) {
    const g = Geo.globe(1, n, n / 2)
      .scale(x, y, z)
      .rotateZ(angle);
    return this.add(key, g.translate(p.x, p.y, p.z), color);
  }

  tube(key, color, r, points, n = this.hero ? 8 : 4) {
    const curve = new Geo.Path(points);
    this.add(key, Geo.tube(curve, points.length - 1, r, n, false), color);
  }

  finish() {
    const root = new Geo.Assembly();
    for (const [key, parts] of this.parts) {
      const g = Geo.combine(parts);
      if (key === 'paint') {
        const joints = parts.flatMap(
          (p) => p.userData.joints ?? Array(p.attributes.position.count * 3).fill(10)
        );
        g.setAttribute('_doorjoints', new Geo.Floats(joints, 3));
      }
      const color = g.attributes.color;
      if (color) {
        // Linear RGB. Preserve dark trim values in the lower bits.
        g.setAttribute(
          'color',
          new Geo.Attribute(
            Uint16Array.from(color.array, (x) => Math.round(65535 * x)),
            3,
            true
          )
        );
      }
      const mat = new Geo.Finish({
        vertexColors: !!color,
        color: key === 'paint' ? 0xb14929 : key === 'glass' ? 0x1c303f : 0xffffff,
        metalness: key === 'paint' ? 0.45 : 0.19,
        roughness: key === 'glass' ? 0.12 : 0.32,
      });
      mat.name = key;
      const mesh = new Geo.Part(g, mat);
      mesh.name = key;
      root.add(mesh);
    }
    return root;
  }
}
