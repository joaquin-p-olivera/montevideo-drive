import { hedgeSprays } from './hedge-sprays.js';
import { boundaryFinish } from './masonry.js';
import { Joinery } from './joinery.js';
import { SHUTTER } from './exterior.js';
import { cullSurface } from './surface-cull.js';
// Front yards (pipeline/houses.py): fences along the parcel line where the house stands back, hedges where the
// photo shows greenery, gates at the street doors and driveways, roller garage doors on the facades.
import * as THREE from 'three';
import { toModel } from './model-space.js';

function barsTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 128);
  g.fillStyle = '#ffffff';
  for (let x = 4; x < 64; x += 16) g.fillRect(x, 0, 4, 128); // 4 bars per tile (tile = 0.5 m)
  g.fillRect(0, 0, 64, 6); // top rail
  g.fillRect(0, 122, 64, 6); // bottom rail
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shutterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  for (let y = 0; y < 512; y += 16) {
    const shade = g.createLinearGradient(0, y, 0, y + 16);
    shade.addColorStop(0, '#656567');
    shade.addColorStop(0.17, '#d3d1ca');
    shade.addColorStop(0.82, '#aba9a3');
    shade.addColorStop(1, '#76746f');
    g.fillStyle = shade;
    g.fillRect(0, y, 512, 16);
  }
  for (const x of [0, 498]) {
    g.fillStyle = '#55565a';
    g.fillRect(x, 0, 14, 512);
    g.fillStyle = '#92928d';
    g.fillRect(x + 3, 0, 6, 512);
  }
  const dust = g.createLinearGradient(0, 0, 0, 512);
  dust.addColorStop(0, 'rgba(20,18,17,.42)');
  dust.addColorStop(0.14, 'rgba(20,18,17,0)');
  dust.addColorStop(0.76, 'rgba(77,56,42,0)');
  dust.addColorStop(1, 'rgba(77,56,42,.38)');
  g.fillStyle = dust;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#525051';
  g.fillRect(0, 501, 512, 11);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hedgeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#27391b';
  g.fillRect(0, 0, 128, 128);
  let s = 3;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  // Layer leafy clusters across tile boundaries, then add small highlights.
  for (let i = 0; i < 1650; i++) {
    const broad = i < 160;
    const x = rnd() * 128,
      y = rnd() * 128,
      r = broad ? 5 + rnd() * 8 : 1 + rnd() * 2;
    const v = broad ? 39 + rnd() * 46 : 36 + rnd() * 80;
    const a = rnd() * Math.PI;
    g.fillStyle = `rgb(${Math.floor(v * 0.74)},${Math.floor(v)},${Math.floor(v * 0.37)})`;
    for (const dx of [0, x < 64 ? 128 : -128])
      for (const dy of [0, y < 64 ? 128 : -128]) {
        if (x + dx < -r || x + dx > 128 + r || y + dy < -r || y + dy > 128 + r) continue;
        g.beginPath();
        g.ellipse(x + dx, y + dy, r, r * 0.58, a, 0, Math.PI * 2);
        g.fill();
      }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// a vertical quad (or box faces) from a to b, between heights h0 and h1 above the ground at each end
class Builder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.col = [];
  }
  quad(a, b, za, zb, h0, h1, u1, color, off = [0, 0]) {
    const A0 = toModel(a[0] + off[0], a[1] + off[1], za + h0),
      A1 = toModel(a[0] + off[0], a[1] + off[1], za + h1);
    const B0 = toModel(b[0] + off[0], b[1] + off[1], zb + h0),
      B1 = toModel(b[0] + off[0], b[1] + off[1], zb + h1);
    const P = [A0, B0, B1, A0, B1, A1],
      U = [
        [0, 0],
        [u1, 0],
        [u1, 1],
        [0, 0],
        [u1, 1],
        [0, 1],
      ];
    P.forEach((p, i) => {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(...U[i]);
      this.col.push(...color);
    });
  }
  // box along a-b: thickness t (m), from h0 to h1
  slab(a, b, za, zb, h0, h1, t, color, uScale = 1) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      L = Math.hypot(dx, dy) || 1;
    const nx = ((-dy / L) * t) / 2,
      ny = ((dx / L) * t) / 2;
    this.quad(a, b, za, zb, h0, h1, L * uScale, color, [-nx, -ny]);
    this.quad(b, a, zb, za, h0, h1, L * uScale, color, [nx, ny]);
    // Close the exposed ends, including those next to entrances.
    this.quad([a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], za, za, h0, h1, t * uScale, color);
    this.quad([b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], zb, zb, h0, h1, t * uScale, color);
    // top
    const T = [
      [a[0] + nx, a[1] + ny, za + h1],
      [b[0] + nx, b[1] + ny, zb + h1],
      [b[0] - nx, b[1] - ny, zb + h1],
      [a[0] - nx, a[1] - ny, za + h1],
    ];
    for (const k of [0, 2, 1, 0, 3, 2]) {
      const p = toModel(...T[k]);
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(k === 1 || k === 2 ? L * uScale : 0, k >= 2 ? t : 0);
      this.col.push(...color);
    }
  }
  // A clipped hedge has a sunlit crown and a shaded foot. Preserve the
  // fence endpoints and ground slope, with a small bevel along both sides.
  hedge(a, b, za, zb, bottom, top, width) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy);
    if (length < 0.001) return;
    this.segments.push([a, b, za, zb, top, width]);
    const r = width / 2,
      bevel = width * 0.17;
    const section = [
      [-r, bottom, 0.42],
      [-r, top - bevel, 0.79],
      [-r + bevel, top, 1.12],
      [r - bevel, top, 1.12],
      [r, top - bevel, 0.79],
      [r, bottom, 0.42],
    ];
    // Vary the clipped crown without moving the footprint or gate ends.
    const spans = Math.ceil(length / 0.64);
    const vertex = (i, end, cap = false) => {
      const [off, h, shade] = section[i];
      const x = a[0] + dx * end,
        y = a[1] + dy * end;
      const growth = Math.sin(x * 1.84 + y * 2.37) + 0.55 * Math.sin(x * 4.23 - y * 3.27);
      const fixed = h === bottom || cap || end === 0 || end === 1;
      // Cut back alternate sides of a hedge without projecting beyond
      // its surveyed width. Both caps still share their end vertices.
      const tuft = Math.sin(x * 5.12 - y * 3.27 + off * 12);
      const spread = fixed ? off : off * (0.93 + 0.07 * tuft);
      const lift = fixed ? 0 : 0.026 * growth + 0.011 * tuft;
      const point = toModel(
        x - (dy * spread) / length,
        y + (dx * spread) / length,
        za + (zb - za) * end + h + lift
      );
      this.pos.push(point.x, point.y, point.z);
      this.uv.push(cap ? (off + r) * 0.8 : end * length * 0.8, (h - bottom + off * 0.48) * 0.8);
      this.col.push(shade * (1 + 0.14 * growth), shade * (1 + 0.087 * growth), shade * (1 - 0.046 * growth));
    };
    for (let j = 0; j < spans; j++)
      for (let i = 0; i < 5; i++) {
        const u = j / spans,
          v = (j + 1) / spans;
        vertex(i, u);
        vertex(i, v);
        vertex(i + 1, v);
        vertex(i, u);
        vertex(i + 1, v);
        vertex(i + 1, u);
      }
    for (let i = 1; i < 5; i++) {
      vertex(0, 0, true);
      vertex(i, 0, true);
      vertex(i + 1, 0, true);
      vertex(0, 1, true);
      vertex(i + 1, 1, true);
      vertex(i, 1, true);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

export function buildHouses(h) {
  if (!h) return [];
  const joinery = new Joinery();
  const walls = new Builder(),
    rails = new Builder(),
    hedges = new Builder();
  const railingTint = new THREE.Color(0x1e2124).toArray();
  const gateTint = new THREE.Color(0x23272a).toArray();
  hedges.segments = [];
  for (const [x0, y0, z0, x1, y1, z1, kind, r, g, b, height] of h.fences) {
    const a = [x0, y0],
      c = [x1, y1];
    const col = [r, g, b].map((v) => Math.pow(v, 2.2));
    const len = Math.hypot(x1 - x0, y1 - y0);
    if ((kind === 0 || kind === 1) && len > 0.1) {
      joinery.baseline(x0, y0, z0, (x1 - x0) / len, (y1 - y0) / len, -1, (z1 - z0) / len);
      if (kind === 0) joinery.fence(len, 0.75, 1.65);
      else joinery.fence(len, 0.3, 1.8);
    }
    if (kind === 6) {
      hedges.hedge(a, c, z0, z1, -0.045, height, 0.4);
    } else if (kind === 5) {
      // Opaque metal screen above masonry, following both ground heights.
      walls.slab(a, c, z0, z1, -0.25, 0.74, 0.21, col);
      walls.slab(a, c, z0, z1, 0.74, 2.02, 0.085, [0.064, 0.071, 0.082]);
      walls.slab(a, c, z0, z1, 2.02, 2.07, 0.13, [0.045, 0.049, 0.06]);
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2);
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n,
          y = y0 + ((y1 - y0) * i) / n,
          z = z0 + ((z1 - z0) * i) / n;
        walls.slab([x - 0.06, y], [x + 0.06, y], z, z, 0.71, 2.09, 0.14, [0.036, 0.04, 0.044]);
      }
    } else if (kind === 4) {
      // Surveyed low masonry walls without a fence above.
      walls.slab(a, c, z0, z1, -0.25, height, 0.2, col);
    } else if (kind === 3) {
      walls.slab(a, c, z0, z1, -0.25, 0.68, 0.22, col);
      hedges.hedge(a, c, z0, z1, 0.66, 1.53, 0.46);
    } else if (kind === 2) {
      hedges.hedge(a, c, z0, z1, -0.2, 1.3, 0.6);
    } else if (kind === 0) {
      walls.slab(a, c, z0, z1, -0.3, 0.75, 0.2, col);
      rails.quad(a, c, z0, z1, 0.75, 1.65, Math.hypot(x1 - x0, y1 - y0) / 0.5, railingTint);
    } else {
      walls.slab(a, c, z0, z1, -0.3, 0.3, 0.22, col);
      rails.quad(a, c, z0, z1, 0.3, 1.8, Math.hypot(x1 - x0, y1 - y0) / 0.5, railingTint);
    }
  }
  const out = [];
  const add = (b, mat) => {
    if (!b.pos.length) return;
    const m = new THREE.Mesh(b.geometry(), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    out.push(m);
  };
  add(walls, boundaryFinish(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
  // Reuse the leaf clusters for relief without a second texture allocation.
  const leaves = hedgeTexture();
  add(
    hedges,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: leaves,
      bumpMap: leaves,
      bumpScale: 0.038,
      roughness: 0.92,
    })
  );
  // gates: dark metal with bars; vehicle gates wider
  const garages = new Builder();
  for (const [x, y, z, ang, w, kind] of h.gates) {
    const dx = (Math.cos(ang) * w) / 2,
      dy = (Math.sin(ang) * w) / 2; // along the fence (angle faces the street)
    const a = [x - dx, y - dy],
      b = [x + dx, y + dy];
    joinery.baseline(a[0], a[1], z, Math.cos(ang), Math.sin(ang), -1);
    joinery.fence(w, 0.02, kind ? 1.8 : 1.9, true);
    rails.quad(a, b, z, z, 0.02, kind ? 1.8 : 1.9, w / 0.5, gateTint);
  }
  for (const [x, y, z, ang, w] of h.garages) {
    const dx = (Math.cos(ang) * w) / 2,
      dy = (Math.sin(ang) * w) / 2;
    const nx = Math.sin(ang) * 0.04,
      ny = -Math.cos(ang) * 0.04; // just in front of the wall
    joinery.baseline(x, y, z, Math.cos(ang), Math.sin(ang), -1);
    joinery.front(0, 0, 0.04, w, 2.3, 0xa9a8a3, SHUTTER);
    garages.quad([x - dx + nx, y - dy + ny], [x + dx + nx, y + dy + ny], z, z, 0.0, 2.3, 1, [1, 1, 1]);
  }
  add(
    rails,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: barsTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.5,
      metalness: 0.6,
    })
  );
  add(
    garages,
    new THREE.MeshStandardMaterial({
      map: shutterTexture(),
      roughness: 0.5,
      metalness: 0.5,
      side: THREE.DoubleSide,
    })
  );
  console.info('[houses] fences', h.fences.length, 'gates', h.gates.length, 'garages', h.garages.length);
  return [...out.map((m) => cullSurface(m)), ...hedgeSprays(hedges.segments), ...joinery.meshes()];
}
