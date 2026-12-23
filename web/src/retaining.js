// Retaining walls where the ground rises steeply right behind a sidewalk.
//
// The DTM is a 2 m grid, so a podium or embankment that starts at the back of a sidewalk becomes a
// 45 degree ramp smeared with the orthophoto (the Diamantis garden podium on Rivera, embankments
// along the rambla). Along every outer edge of the IM sidewalk mesh we look 2.5 m outwards: when the
// ground there is clearly higher and not a building, a plastered wall with a cap follows the edge
// up to that level, hiding the ramp behind it.
import * as THREE from 'three';
import { toModel } from './model-space.js';
import { exteriorMaterial, PLASTER } from './exterior.js';

const MIN_RISE = 0.8,
  MAX_RISE = 6;

export function retainingWalls(city, ground) {
  const pos = city.arrays.sidewalk_pos,
    idx = city.arrays.sidewalk_idx;
  if (!pos || !idx) return null;
  // boundary edges: used by exactly one triangle
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e],
        b = idx[t + ((e + 1) % 3)],
        c = idx[t + ((e + 2) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const hit = edges.get(key);
      if (hit) hit.n++;
      else edges.set(key, { a, b, c, n: 1 });
    }
  }
  const walls = [];
  for (const { a, b, c, n } of edges.values()) {
    if (n !== 1) continue;
    // The inner edge of a surveyed apron ends underneath a modeled plinth or steps.
    if (city.coveredPavement?.has(a) && city.coveredPavement.has(b)) continue;
    const ax = pos[3 * a],
      ay = pos[3 * a + 1],
      az = pos[3 * a + 2];
    const bx = pos[3 * b],
      by = pos[3 * b + 1],
      bz = pos[3 * b + 2];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.4) continue;
    let nx = (by - ay) / len,
      ny = -(bx - ax) / len;
    const mx = (ax + bx) / 2,
      my = (ay + by) / 2;
    // outward = away from the triangle's third vertex
    if (nx * (pos[3 * c] - mx) + ny * (pos[3 * c + 1] - my) > 0) {
      nx = -nx;
      ny = -ny;
    }
    if (!ground.inside(mx + nx * 5, my + ny * 5) || ground.roofAt(mx + nx * 0.8, my + ny * 0.8)) continue;
    // plateau level: highest open ground 1.5-4.5 m out (stop at a building)
    let top = -Infinity;
    for (const d of [1.5, 2.5, 3.5, 4.5]) {
      const ox = mx + nx * d,
        oy = my + ny * d;
      if (ground.roofAt(ox, oy)) break;
      top = Math.max(top, ground.heightAt(ox, oy));
    }
    const z = Math.min(az, bz);
    const rise = top - z;
    if (rise < MIN_RISE || rise > MAX_RISE) continue;
    walls.push([
      mx + nx * 0.15,
      my + ny * 0.15,
      z - 0.3,
      len + 0.12,
      top + 0.08 - (z - 0.3),
      Math.atan2(by - ay, bx - ax),
    ]);
  }
  if (!walls.length) return null;
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const cap = new THREE.BoxGeometry(1, 0.1, 1.5).translate(0, 0.05, 0);
  const wallMat = exteriorMaterial();
  wallMat.color.set(0xc9c2b4);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd2cdc3, roughness: 0.85 });
  const body = new THREE.InstancedMesh(geo, wallMat, walls.length);
  const caps = new THREE.InstancedMesh(cap, capMat, walls.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    UP = new THREE.Vector3(0, 1, 0);
  walls.forEach(([x, y, z, len, h, a], i) => {
    q.setFromAxisAngle(UP, a);
    m.compose(toModel(x, y, z), q, new THREE.Vector3(len, h, 0.3));
    body.setMatrixAt(i, m);
    m.compose(toModel(x, y, z + h), q, new THREE.Vector3(len, 1, 0.26));
    caps.setMatrixAt(i, m);
  });
  // plastered finish with grime near the foot (exterior.js reads finish, u origin, bottom)
  body.geometry.setAttribute(
    'finishData',
    new THREE.InstancedBufferAttribute(
      Float32Array.from(walls.flatMap((w, i) => [PLASTER, (i * 3.7) % 10, 0])),
      3
    )
  );
  for (const mesh of [body, caps]) {
    mesh.castShadow = mesh.receiveShadow = true;
  }
  body.userData.walls = walls;
  body.name = 'retaining-walls';
  console.info('[world] retaining wall segments', walls.length);
  return [body, caps];
}
