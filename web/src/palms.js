// Palms from the IM palm inventory (species and position), height from the LiDAR canopy model.
// Species: 0 Washingtonia robusta (tall slim trunk, small fan crown, dry-frond skirt), 1 Phoenix canariensis
// (thick trunk, big arching pinnate crown), 2 Trachycarpus fortunei (small fan palm), 3 Syagrus romanzoffiana
// (slender grey trunk, drooping feathery fronds), 4 Butia odorata (short, blue-green recurved fronds).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

function frondTexture(fan) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 256);
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  if (fan) {
    // fan leaf: segments radiating from the base (bottom) of the strip
    for (let i = 0; i < 22; i++) {
      const a = (i / 21 - 0.5) * 1.3;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(32, 250);
      g.lineTo(32 + Math.sin(a) * 60, 250 - Math.cos(a) * 250);
      g.stroke();
    }
  } else {
    // pinnate: rachis with leaflets on both sides
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(32, 256); g.lineTo(32, 0); g.stroke();
    for (let y = 250; y > 8; y -= 7) {
      const len = 30 * Math.min(1, (256 - y) / 60 + 0.2) * Math.min(1, y / 70 + 0.3);
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(32, y); g.lineTo(32 - len, y - 16); g.stroke();
      g.beginPath(); g.moveTo(32, y); g.lineTo(32 + len, y - 16); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One frond: a strip from the crown centre outward, rising then drooping (unit crown: length 1).
function frondGeometry(rise, droop, width, segments = 8) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = t, y = rise * t - droop * t * t;
    const w = width * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) * 0.5;
    pos.push(x, y, -w, x, y, w);
    uv.push(0, t, 1, t);
    if (i < segments) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Crown of n fronds around the trunk top; heights and spreads in units of the crown radius.
function crownGeometry(n, rise, droop, width, tilt) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 2) * 0.3;
    const g = frondGeometry(rise * (0.8 + 0.4 * ((i * 37) % 10) / 10), droop * (0.85 + 0.3 * ((i * 53) % 10) / 10), width);
    g.rotateZ(tilt * (((i * 17) % 7) / 7 - 0.3));
    g.rotateY(a);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const SPECIES = [
  // trunk radius (m), crown radius (m), fronds, rise, droop, width, fan, leaf color, trunk color, skirt
  { tr: 0.22, cr: 2.4, n: 22, rise: 0.55, droop: 0.9, width: 0.7, fan: true, leaf: 0x667f3c, trunk: 0x6b5a48, skirt: true },   // Washingtonia: fuller, sun-lit crowns (Mapillary, Rambla)
  { tr: 0.42, cr: 4.2, n: 34, rise: 0.75, droop: 1.15, width: 0.45, fan: false, leaf: 0x3f6a2c, trunk: 0x7a6650, skirt: false },
  { tr: 0.13, cr: 1.4, n: 14, rise: 0.4, droop: 0.6, width: 0.9, fan: true, leaf: 0x34552a, trunk: 0x4b3d30, skirt: true },
  { tr: 0.16, cr: 3.0, n: 14, rise: 0.6, droop: 1.6, width: 0.5, fan: false, leaf: 0x3f6b30, trunk: 0x8d877c, skirt: false },
  { tr: 0.30, cr: 2.2, n: 20, rise: 0.8, droop: 1.3, width: 0.45, fan: false, leaf: 0x6f8a78, trunk: 0x6e6457, skirt: false },
];

export function buildPalms(palms) {
  if (!palms || !palms.length) return [];
  const out = [];
  const tex = { fan: frondTexture(true), pin: frondTexture(false) };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  SPECIES.forEach((sp, k) => {
    const mine = palms.filter((p) => p[4] === k);
    if (!mine.length) return;
    // trunk: unit height, slightly flared base; scaled per palm to its height
    const trunkGeo = new THREE.CylinderGeometry(sp.tr * 0.85, sp.tr * 1.15, 1, 10, 4).translate(0, 0.5, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: sp.trunk, roughness: 0.95 }), mine.length);
    const crownGeo = crownGeometry(sp.n, sp.rise, sp.droop, sp.width, 0.5);
    const leafMat = new THREE.MeshStandardMaterial({ color: sp.leaf, map: sp.fan ? tex.fan : tex.pin, alphaTest: 0.45,
      side: THREE.DoubleSide, roughness: 0.75 });
    const crown = new THREE.InstancedMesh(crownGeo, leafMat, mine.length);
    let skirt = null;
    if (sp.skirt) {
      // dry fronds hanging under the crown (Washingtonia "petticoat")
      const sg = new THREE.CylinderGeometry(sp.tr * 2.6, sp.tr * 1.3, 1, 12, 1, true).translate(0, -0.5, 0);
      skirt = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: 0x8a7457, roughness: 1, side: THREE.DoubleSide }), mine.length);
    }
    mine.forEach(([x, y, z, h], i) => {
      const crownH = h - sp.cr * 0.25;
      const lean = (((i * 29) % 11) / 11 - 0.5) * 0.06;
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean);
      m.compose(toThree(x, y, z - 0.2), q, s.set(1, Math.max(crownH, 1) + 0.2, 1));
      trunk.setMatrixAt(i, m);
      q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
      m.compose(toThree(x, y, z + crownH), q, s.set(sp.cr, sp.cr, sp.cr));
      crown.setMatrixAt(i, m);
      if (skirt) {
        m.compose(toThree(x, y, z + crownH), q, s.set(1, Math.min(crownH * 0.35, 3.5), 1));
        skirt.setMatrixAt(i, m);
      }
    });
    for (const mesh of [trunk, crown, skirt]) if (mesh) { mesh.castShadow = true; mesh.receiveShadow = true; out.push(mesh); }
  });
  console.info('[palms]', palms.length);
  return out;
}
