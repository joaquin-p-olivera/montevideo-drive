// Small fittings for existing openings only. Anchor to the builder's local
// baseline, with positive depth facing the street regardless of block side.
import * as THREE from 'three';
import { SHUTTER, TIMBER } from './exterior.js';

function foldedLath() {
  const g = new THREE.BufferGeometry(),
    xyz = [],
    colors = [];
  // Lower return, rolled face and hooked upper edge of one 67 mm course.
  const section = [
    [0, 0.001, 0.38],
    [0.08, 0.011, 0.71],
    [0.17, 0.014, 1],
    [0.84, 0.008, 0.88],
    [1, 0.001, 0.44],
  ];
  for (let i = 1; i < section.length; i++)
    for (const [x, j] of [
      [-0.5, 0],
      [0.5, 0],
      [0.5, 1],
      [-0.5, 0],
      [0.5, 1],
      [-0.5, 1],
    ]) {
      const [y, z, c] = section[i - 1 + j];
      xyz.push(x, y - 0.5, z);
      colors.push(c, c, c);
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

export class Joinery {
  frames = [];
  laths = [];

  // The length axis can slope with the ground, but uprights stay vertical.
  baseline(x, y, z, dx, dy, side, slope = 0) {
    this.pose = new THREE.Matrix4().set(
      dx,
      0,
      -side * dy,
      x,
      slope,
      1,
      0,
      z,
      -dy,
      0,
      -side * dx,
      -y,
      0,
      0,
      0,
      1
    );
  }

  piece(u, bottom, depth, w, h, d, color, batch = this.frames) {
    if (w <= 0 || h <= 0) return;
    // Changing street side reverses the local basis. Reverse the symmetric
    // width too, keeping the outward face and positive instance determinant.
    const width = this.pose.determinant() < 0 ? -w : w;
    const local = new THREE.Matrix4().makeScale(width, h, d).setPosition(u, bottom + h * 0.5, depth);
    batch.push([local.premultiply(this.pose), color]);
  }

  front(u, bottom, face, w, h, color, finish) {
    if (finish === SHUTTER && w > 0.35 && h > 0.12) {
      const n = Math.max(2, Math.round(15 * h)),
        pitch = h / n;
      for (let j = 0; j < n; j++)
        this.piece(u, bottom + j * pitch, face, w - 0.014, pitch, 1, color, this.laths);
      this.piece(u, bottom, face + 0.009, w, 0.033, 0.026, 0x343638);
      for (const s of [-1, 1])
        this.piece(u + s * (w / 2 - 0.013), bottom, face + 0.008, 0.026, h, 0.036, 0x565553);
    }
    if (finish === TIMBER && w > 0.69 && w < 1.3 && h > 1.7) {
      for (const s of [-1, 1])
        this.piece(u + s * (w / 2 - 0.044), bottom, face + 0.008, 0.088, h, 0.021, color);
      for (const level of [0, 0.38, 0.96])
        this.piece(u, bottom + level * (h - 0.08), face + 0.008, w - 0.176, 0.08, 0.021, color);
    }
  }

  fence(w, bottom, top, gate = false) {
    const sections = gate ? (w > 2 ? 2 : 1) : Math.ceil(w / 2.6);
    for (let i = 0; i <= sections; i++) {
      const u = 0.027 + ((w - 0.054) * i) / sections;
      this.piece(u, bottom, 0, 0.054, top - bottom, 0.067, 0x343536);
    }
    for (const h of [bottom, top - 0.046]) this.piece(w / 2, h, 0, w, 0.046, 0.052, 0x303237);
    if (gate) {
      this.piece(w / sections - 0.087, bottom + 0.86, 0, 0.12, 0.18, 0.051, 0x43474a);
      this.piece(w / sections - 0.12, bottom + 0.961, 0.046, 0.11, 0.021, 0.04, 0x8b8984);
    }
  }

  meshes() {
    const out = [];
    for (const batch of [this.frames, this.laths]) {
      if (!batch.length) continue;
      const slat = batch === this.laths;
      const geo = slat ? foldedLath() : new THREE.BoxGeometry();
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: slat,
        roughness: slat ? 0.57 : 0.5,
        metalness: slat ? 0.25 : 0.16,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, batch.length);
      mesh.name = slat ? 'Rolled shutter profiles' : 'Entrance trim';
      mesh.userData.instanceLOD = { near: true, distance: slat ? 23 : 48 };
      // The original gate/shutter already casts its complete silhouette.
      mesh.receiveShadow = true;
      batch.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, new THREE.Color(c));
      });
      out.push(mesh);
    }
    return out;
  }
}
