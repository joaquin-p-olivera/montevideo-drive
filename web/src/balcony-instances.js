import * as THREE from 'three';
import { toModel } from './model-space.js';
import { balconySupport } from './balcony-support.js';
import { ramblaCorner } from './rambla-corner.js';
// ---------- tower balconies ----------

// Segments of each tower's outline, taken from its full-height wall triangles (local coords).
function towerOutlineSegments(city) {
  const a = city.arrays,
    segs = new Map();
  for (let t = 0; t < a.wall_bld.length; t += 3) {
    const b = city.buildings[a.wall_bld[t]];
    if (!b[3]) continue;
    const p = [0, 1, 2].map((k) => [
      a.wall_pos[(t + k) * 3],
      a.wall_pos[(t + k) * 3 + 1],
      a.wall_pos[(t + k) * 3 + 2],
    ]);
    const zs = p.map((v) => v[2]);
    if (Math.max(...zs) - Math.min(...zs) < b[1] * 0.6) continue; // only walls spanning most of the tower height
    // the two vertices farthest apart in plan form the wall segment
    let best = null;
    for (const [i, j] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      const d = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
      if (!best || d > best.d) best = { d, i, j };
    }
    if (best.d < 2.5) continue;
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]],
      e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1],
      ny = e1[2] * e2[0] - e1[0] * e2[2];
    const nl = Math.hypot(nx, ny) || 1;
    const A = p[best.i],
      B = p[best.j];
    const key =
      [A[0], A[1], B[0], B[1]]
        .map((v) => Math.round(v * 2))
        .sort()
        .join(',') +
      ':' +
      a.wall_bld[t];
    if (!segs.has(key))
      segs.set(key, {
        ax: A[0],
        ay: A[1],
        bx: B[0],
        by: B[1],
        nx: nx / nl,
        ny: ny / nl,
        b,
        id: a.wall_bld[t],
      });
  }
  return [...segs.values()];
}

export function buildBalconies(city, residential) {
  const segs = towerOutlineSegments(city);
  const support = balconySupport(city.arrays, segs);
  const corner = ramblaCorner(city);
  const slabs = [],
    DEPTH = 1.1,
    FLOOR = 3.0;
  for (const s of segs) {
    if (corner?.replaces(s) || residential?.(s.id, (s.ax + s.bx) / 2, (s.ay + s.by) / 2)) continue;
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const [base, height, seed] = s.b;
    // balconies face the view (south/east/west) on banded towers; slabs line up with the facade's floor bands
    if (s.ny > 0.35 || len > 28) continue;
    if (s.b.length >= 12 && s.b[4] !== 2) continue; // glass curtain walls have no balconies
    const fh = s.b.length >= 12 ? s.b[9] : FLOOR,
      gh = s.b.length >= 12 ? s.b[10] : 3.6;
    const everyOther = seed > 0.7;
    for (let z = base + gh + fh, k = 0; z < base + height - 2.5; z += fh, k++) {
      if (everyOther && k % 2) continue;
      // Keep the same minimum run as towerOutlineSegments. Cut back the
      // slab and railing together if this floor has a shorter footprint.
      for (const [start, end] of support(s, z - 0.09)) {
        if (end - start < 2.5) continue;
        const mid = (start + end) / (2 * len);
        slabs.push({
          cx: s.ax + mid * (s.bx - s.ax) + (s.nx * DEPTH) / 2,
          cy: s.ay + mid * (s.by - s.ay) + (s.ny * DEPTH) / 2,
          z: z - 0.09,
          len: end - start,
          angle: Math.atan2(s.nx, -s.ny),
        });
      }
    }
  }
  const slabGeo = new THREE.BoxGeometry(1, 0.18, DEPTH);
  // In slab space -Z meets the wall. Occlude the inside corner most,
  // opening up towards the outer lip. Shared by every balcony instance.
  const { position, normal } = slabGeo.attributes;
  const shade = [];
  for (let i = 0; i < position.count; i++) {
    const recess = 0.5 - position.getZ(i) / DEPTH;
    const shadeAtCorner = 1 - recess * (normal.getY(i) < -0.5 ? 0.46 : 0.22);
    shade.push(shadeAtCorner, shadeAtCorner, shadeAtCorner);
  }
  slabGeo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  const railGeo = new THREE.BoxGeometry(1, 1.0, 0.04).translate(0, 0.59, DEPTH / 2 - 0.02);
  const slabMesh = new THREE.InstancedMesh(
    slabGeo,
    new THREE.MeshStandardMaterial({ color: 0xe8e6e1, vertexColors: true, roughness: 0.8 }),
    slabs.length
  );
  const railMesh = new THREE.InstancedMesh(
    railGeo,
    new THREE.MeshStandardMaterial({
      color: 0x8fa3a6,
      roughness: 0.1,
      metalness: 0.3,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
    slabs.length
  );
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  slabs.forEach((sl, i) => {
    q.setFromAxisAngle(up, sl.angle);
    m.compose(toModel(sl.cx, sl.cy, sl.z), q, new THREE.Vector3(Math.max(sl.len - 0.3, 0.5), 1, 1));
    slabMesh.setMatrixAt(i, m);
    railMesh.setMatrixAt(i, m);
  });
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  railMesh.userData.noAO = true;
  const group = new THREE.Group();
  group.add(slabMesh, railMesh);
  if (corner) group.add(corner.group);
  console.info('[world] balcony segments', segs.length, 'slabs', slabs.length);
  return group;
}
