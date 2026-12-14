// Front yards (pipeline/houses.py): fences along the parcel line where the house stands back, hedges where the
// photo shows greenery, gates at the street doors and driveways, roller garage doors on the facades.
import * as THREE from 'three';
import { toThree } from './world.js';

function barsTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 128);
  g.fillStyle = '#ffffff';
  for (let x = 4; x < 64; x += 16) g.fillRect(x, 0, 4, 128);   // 4 bars per tile (tile = 0.5 m)
  g.fillRect(0, 0, 64, 6); // top rail
  g.fillRect(0, 122, 64, 6);                                  // bottom rail
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shutterTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 128;
  const g = c.getContext('2d');
  for (let y = 0; y < 128; y += 8) { g.fillStyle = '#b9bbbd'; g.fillRect(0, y, 16, 6); g.fillStyle = '#8c8f92'; g.fillRect(0, y + 6, 16, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hedgeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#3d5a2a'; g.fillRect(0, 0, 128, 128);
  let s = 3; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 900; i++) {
    const v = 60 + Math.floor(rnd() * 70);
    g.fillStyle = `rgb(${v * 0.6 | 0},${v},${v * 0.45 | 0})`;
    g.beginPath(); g.ellipse(rnd() * 128, rnd() * 128, 3, 1.6, rnd() * 3.14, 0, 6.28); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// a vertical quad (or box faces) from a to b, between heights h0 and h1 above the ground at each end
class Builder {
  constructor() { this.pos = []; this.uv = []; this.col = []; }
  quad(a, b, za, zb, h0, h1, u1, color, off = [0, 0]) {
    const A0 = toThree(a[0] + off[0], a[1] + off[1], za + h0), A1 = toThree(a[0] + off[0], a[1] + off[1], za + h1);
    const B0 = toThree(b[0] + off[0], b[1] + off[1], zb + h0), B1 = toThree(b[0] + off[0], b[1] + off[1], zb + h1);
    const P = [A0, B0, B1, A0, B1, A1], U = [[0, 0], [u1, 0], [u1, 1], [0, 0], [u1, 1], [0, 1]];
    P.forEach((p, i) => { this.pos.push(p.x, p.y, p.z); this.uv.push(...U[i]); this.col.push(...color); });
  }
  // box along a-b: thickness t (m), from h0 to h1
  slab(a, b, za, zb, h0, h1, t, color, uScale = 1) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L * t / 2, ny = dx / L * t / 2;
    this.quad(a, b, za, zb, h0, h1, L * uScale, color, [-nx, -ny]);
    this.quad(b, a, zb, za, h0, h1, L * uScale, color, [nx, ny]);
    // Close the exposed ends, including those next to entrances.
    this.quad([a[0]+nx,a[1]+ny], [a[0]-nx,a[1]-ny], za, za, h0,h1,t*uScale,color);
    this.quad([b[0]-nx,b[1]-ny], [b[0]+nx,b[1]+ny], zb, zb, h0,h1,t*uScale,color);
    // top
    const T = [[a[0] + nx, a[1] + ny, za + h1], [b[0] + nx, b[1] + ny, zb + h1], [b[0] - nx, b[1] - ny, zb + h1], [a[0] - nx, a[1] - ny, za + h1]];
    for (const k of [0, 2, 1, 0, 3, 2]) { const p = toThree(...T[k]); this.pos.push(p.x, p.y, p.z); this.uv.push(k===1 || k===2 ? L*uScale : 0, k>=2 ? t : 0); this.col.push(...color); }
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
  const walls = new Builder(), rails = new Builder(), hedges = new Builder();
  for (const [x0, y0, z0, x1, y1, z1, kind, r, g, b] of h.fences) {
    const a = [x0, y0], c = [x1, y1];
    const col = [r, g, b].map((v) => Math.pow(v, 2.2));
    if (kind === 3) {
      walls.slab(a, c, z0, z1, -.25, .68, .22, col);
      hedges.slab(a, c, z0, z1, .66, 1.53, .46, [1,1,1], .8);
    } else if (kind === 2) {
      hedges.slab(a, c, z0, z1, -0.2, 1.3, 0.6, [1, 1, 1], 0.8);
    } else if (kind === 0) {
      walls.slab(a, c, z0, z1, -0.3, 0.75, 0.2, col);
      rails.quad(a, c, z0, z1, 0.75, 1.65, Math.hypot(x1 - x0, y1 - y0) / 0.5, [1, 1, 1]);
    } else {
      walls.slab(a, c, z0, z1, -0.3, 0.3, 0.22, col);
      rails.quad(a, c, z0, z1, 0.3, 1.8, Math.hypot(x1 - x0, y1 - y0) / 0.5, [1, 1, 1]);
    }
  }
  const out = [];
  const add = (b, mat) => { if (!b.pos.length) return; const m = new THREE.Mesh(b.geometry(), mat); m.castShadow = true; m.receiveShadow = true; out.push(m); };
  add(walls, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  add(rails, new THREE.MeshStandardMaterial({ color: 0x1e2124, map: barsTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6 }));
  add(hedges, new THREE.MeshStandardMaterial({ vertexColors: true, map: hedgeTexture(), roughness: 1 }));
  // gates: dark metal with bars; vehicle gates wider
  const gates = new Builder(), garages = new Builder();
  for (const [x, y, z, ang, w, kind] of h.gates) {
    const dx = Math.cos(ang) * w / 2, dy = Math.sin(ang) * w / 2;   // along the fence (angle faces the street)
    const a = [x - dx, y - dy], b = [x + dx, y + dy];
    gates.quad(a, b, z, z, 0.02, kind ? 1.8 : 1.9, w / 0.5, [1, 1, 1]);
  }
  for (const [x, y, z, ang, w] of h.garages) {
    const dx = Math.cos(ang) * w / 2, dy = Math.sin(ang) * w / 2;
    const nx = Math.sin(ang) * 0.04, ny = -Math.cos(ang) * 0.04;      // just in front of the wall
    garages.quad([x - dx + nx, y - dy + ny], [x + dx + nx, y + dy + ny], z, z, 0.0, 2.3, 1, [1, 1, 1]);
  }
  add(gates, new THREE.MeshStandardMaterial({ color: 0x23272a, map: barsTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6 }));
  add(garages, new THREE.MeshStandardMaterial({ map: shutterTexture(), roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide }));
  console.info('[houses] fences', h.fences.length, 'gates', h.gates.length, 'garages', h.garages.length);
  return out;
}
