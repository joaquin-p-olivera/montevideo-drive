// Small building parts placed by the pipeline on the real LoD2.2 surfaces (see export_web.building_details):
// street doors at the IM access points, rooftop machine rooms and water tanks, AC units, shop awnings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);

function instanced(geo, mat, items, place, colors) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  items.forEach((it, i) => {
    const [x, y, z, angle, sx = 1] = place(it);
    q.setFromAxisAngle(UP, angle);
    s.set(sx, 1, 1);
    m.compose(toThree(x, y, z), q, s);
    mesh.setMatrixAt(i, m);
    if (colors) mesh.setColorAt(i, c.set(colors(it, i)));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBuildingDetails(d) {
  if (!d) return [];
  const out = [];
  const houseDoors = d.doors.filter((x) => x[4] === 0), lobbyDoors = d.doors.filter((x) => x[4] === 1);
  // house door: wooden leaf in a light frame, slightly recessed look
  const frameGeo = new THREE.BoxGeometry(1.24, 2.36, 0.06).translate(0, 1.18, 0.03);
  const leafGeo = new THREE.BoxGeometry(1.0, 2.2, 0.06).translate(0, 1.1, 0.07);
  const wood = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.7 });
  const woodColors = ['#5b3a24', '#3d2a1d', '#6e4b2e', '#2f3336', '#4a4f55', '#7a5a3a'];
  if (houseDoors.length) {
    out.push(instanced(frameGeo, frameMat, houseDoors, (p) => [p[0], p[1], p[2], p[3]]));
    out.push(instanced(leafGeo, wood, houseDoors, (p) => [p[0], p[1], p[2], p[3]], (p, i) => woodColors[(i * 7) % woodColors.length]));
  }
  // apartment lobby: dark metal frame, glass door with side light
  if (lobbyDoors.length) {
    const lf = new THREE.BoxGeometry(1.9, 2.7, 0.08).translate(0, 1.35, 0.04);
    const lg = new THREE.BoxGeometry(1.7, 2.5, 0.04).translate(0, 1.25, 0.1);
    out.push(instanced(lf, new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.4, metalness: 0.6 }), lobbyDoors, (p) => [p[0], p[1], p[2], p[3]]));
    out.push(instanced(lg, new THREE.MeshStandardMaterial({ color: 0x1b2327, roughness: 0.05, metalness: 0.4 }), lobbyDoors, (p) => [p[0], p[1], p[2], p[3]]));
  }
  // rooftop machine rooms (stair/elevator housings)
  if (d.rooms.length) {
    const room = new THREE.BoxGeometry(2.6, 2.5, 2.8).translate(0, 1.25, 0);
    out.push(instanced(room, new THREE.MeshStandardMaterial({ color: 0xd6d3cc, roughness: 0.9 }), d.rooms, (p) => [p[0], p[1], p[2], p[3]]));
  }
  // water tanks: black plastic on houses, fibre-cement on buildings
  const smallT = d.tanks.filter((t) => t[3] === 0), bigT = d.tanks.filter((t) => t[3] === 1);
  if (smallT.length) {
    const g = new THREE.CylinderGeometry(0.55, 0.6, 1.15, 14).translate(0, 0.62, 0);
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.5 }), smallT, (p) => [p[0], p[1], p[2], 0]));
  }
  if (bigT.length) {
    const g = mergeGeometries([
      new THREE.CylinderGeometry(1.0, 1.0, 1.7, 16).translate(0, 1.45, 0),
      new THREE.BoxGeometry(1.8, 0.6, 1.8).translate(0, 0.3, 0),
    ].map((x) => x.toNonIndexed()));
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xb9b8b2, roughness: 0.85 }), bigT, (p) => [p[0], p[1], p[2], 0]));
  }
  // AC units hung on apartment facades
  if (d.acs.length) {
    const g = new THREE.BoxGeometry(0.8, 0.55, 0.3).translate(0, 0.27, 0);
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xe4e4e0, roughness: 0.6 }), d.acs, (p) => [p[0], p[1], p[2], p[3]]));
  }
  // shop awnings: fabric sloping down from the wall
  if (d.awnings.length) {
    const g = new THREE.BoxGeometry(1, 0.04, 1.2).rotateX(0.38).translate(0, 0, 0);
    const pal = ['#2f6b3f', '#a8322d', '#24496e', '#c9b48a', '#7b2d4b', '#e0dcd2'];
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), d.awnings,
      (p) => [p[0], p[1], p[2], p[3], p[5]], (p) => pal[p[4] % pal.length]));
  }
  console.info('[bdetails] doors', d.doors.length, 'rooms', d.rooms.length, 'tanks', d.tanks.length, 'acs', d.acs.length, 'awnings', d.awnings.length);
  return out;
}
