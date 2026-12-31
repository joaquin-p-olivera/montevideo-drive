import * as Geo from '../src/geometry/index.js';
import { SHUTTER } from '../src/exterior.js';
import { raceFronts } from '../src/velazco.js';
import { riveraEast } from '../src/rivera-east.js';
import { blocks, blockFronts, blockName } from '../src/buceo-blocks.js';
import { InstanceCuller } from '../src/cull.js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadCity, Ground } from '../src/data.js';
import { retainingWalls } from '../src/retaining.js';
import { flattenSetbacks } from '../src/ground-repair.js';
import {
  gradeVerge,
  solanoDetails,
  solanoStation,
  pruneSolanoHouses,
  riveraPalms,
  verdiWalls,
  verdiDetails,
} from '../src/solano.js';

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.Path2D = class {};
globalThis.document = {
  createElementNS: () => ({ addEventListener() {} }),
  createElement: () => ({
    getContext: () =>
      new Proxy(
        {},
        { get: (_, key) => (key === 'measureText' ? (text) => ({ width: text.length * 48 }) : () => {}) }
      ),
  }),
};
const city = await loadCity('../public/assets');
const { ramblaCorner } = await import('../src/rambla-corner.js');
const corner = ramblaCorner(city);
assert.equal(corner.group.children.length, 3);
for (const layer of corner.group.children) {
  assert.ok(layer.instanceMatrix.array.every(Number.isFinite));
  for (let i = 0; i < layer.count; i++) {
    const m = new Geo.Pose();
    layer.getMatrixAt(i, m);
    assert.ok(m.determinant() > 0);
  }
}
assert.ok(corner.replaces({ b: city.buildings[1008], ax: 333, bx: 340, ay: 94, by: 95 }));
assert.ok(!corner.replaces({ b: city.buildings[1008], ax: 348, bx: 352, ay: 130, by: 131 }));
const roofs = city.arrays.roof_top.slice();
const ground = new Ground(city);
const night = { value: 0 };
const municipalVertices = city.arrays.sidewalk_pos.length / 3;
const municipalIndices = city.arrays.sidewalk_idx.length;
const owners = new WeakMap();
const meshes = solanoDetails(city, ground, night, owners);
const canopy = meshes.find((m) => m.name === 'Diamantis canopy');
assert.ok(canopy.material.transparent && !canopy.material.depthWrite);
canopy.updateMatrixWorld();
const corners = canopy.geometry.attributes.position;
for (let i = 0; i < corners.count; i++) {
  const v = new Geo.Point().fromBufferAttribute(corners, i).applyMatrix4(canopy.matrixWorld);
  const t = 0.80540968 * (v.x + 33.72234) + 0.59271852 * (-v.z - 116.12997);
  assert.ok(Math.abs(t - 6) < 0.01 || Math.abs(t - 11.1) < 0.01);
  assert.ok(v.y - ground.heightAt(v.x, -v.z) > 4.5);
}
const glazing = meshes.filter((m) => m.name === 'Solano shop glazing');
assert.equal(glazing.length, 1);
const windows = glazing[0].geometry;
assert.equal(city.moreAccess.stations.length, 17);
assert.equal(city.moreAccess.roofs.size, 31);
assert.equal(city.moreAccess.walls.size, 58);
for (const i of city.moreAccess.walls) {
  for (let j = i; j < i + 3; j++) {
    assert.equal(city.arrays.wall_bld[j], 864);
    assert.ok(city.arrays.wall_pos[3 * j + 2] < 14.8);
  }
}
for (const i of city.moreAccess.roofs) {
  for (const j of city.arrays.roof_idx.slice(i, i + 3)) {
    assert.equal(city.arrays.roof_bld[j], 864);
    assert.ok(city.arrays.roof_pos[3 * j + 2] < 14.8);
  }
}
assert.equal(windows.index.count, 38 * 6); // lit shopfronts incl. TaTa, Grido and Farmashop
assert.ok(windows.attributes.roomSize.array.every((n) => n > 0 && Number.isFinite(n)));
assert.ok(windows.attributes.lamp.array.every((n) => n >= 0 && n <= 1));
assert.deepEqual(city.arrays.roof_top, roofs);
assert.ok(ground.roofTop.some((value, i) => !roofs[i] && value));
const [parts, glass] = meshes.slice(-2);
const trim = meshes.find((m) => m.name === 'Solano window profiles').clone();
assert.equal(trim.count, 1061 * 4);
// The outer frame must overlap the pane (60 mm inset) and avoid a
// second bright, subpixel edge from a deep metallic side wall.
assert.ok(trim.material.roughness >= 0.75 && trim.material.metalness <= 0.15);
for (let i = 0; i < trim.count; i++) {
  const m = trim.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
  const width = Math.hypot(m[0], m[1], m[2]);
  const depth = Math.hypot(m[8], m[9], m[10]);
  assert.ok(depth > 0 && depth <= 0.08);
  if (m[5] > 0.1) assert.ok(width > 0.06);
}
assert.ok(
  trim.count + parts.count + glass.count + meshes.at(-3).count + meshes.at(-4).count <
    90 * new Set(parts.userData.solanoAnchors).size
);
const nearCamera = new Geo.View(68, 1, 0.1, 1000);
const trimCull = new InstanceCuller();
trimCull.add(trim);
function visibleTrim(x, y) {
  nearCamera.position.set(x, 17, -y);
  nearCamera.lookAt(x - 10, 19, -y);
  nearCamera.updateMatrixWorld();
  trimCull.update(nearCamera, 0, true);
  return trim.count;
}
const nearby = visibleTrim(-72, 169);
assert.ok(nearby > 0 && nearby < 1061 * 4);
assert.equal(visibleTrim(2500, 2500), 0);
assert.equal(visibleTrim(-72, 169), nearby);
const sign = meshes.find((mesh) => mesh.name === 'Solano signs');
const finish = parts.geometry.attributes.finishData;
assert.equal(finish.count, parts.count);
assert.ok(finish.array.every(Number.isFinite));
const kinds = Array.from({ length: parts.count }, (_, i) => finish.getX(i));
assert.equal(kinds.filter((v) => v === 2).length, 96);
assert.equal(kinds.filter((v) => v === 3).length, 215);
assert.equal(kinds.filter((v) => v === 5).length, 202);
assert.equal(kinds.filter((v) => v === 7).length, 1);
// Mapillary 1501799793668940 shows the original corner shutter. The
// Arrascaeta approach (1811779449156316) informs five estimated drops
// replacing painted transoms on 745. Keep all 587 other shutters.
const partOwners = owners.get(parts);
const shutters = kinds.flatMap((kind, i) => (kind === SHUTTER ? [i] : []));
assert.equal(shutters.length, 593);
const verdiShutters = shutters.filter((i) => partOwners[i] === 745);
assert.equal(shutters.length - verdiShutters.length, 587);
// Centre along the wall, bottom, width, drop, thickness and normal offset in millimetres.
// Sort by bottom so reordering the instance stream does not affect the check.
const profiles = verdiShutters.map((i) => {
  const m = parts.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
  const width = Math.hypot(m[0], m[1], m[2]);
  const bottom = m[13] - city.buildings[745][0] - m[5] / 2;
  // Signed offset from the Verdi chord (-5.1, 193) to (-5.2, 207.4).
  // These centre depths are model estimates, not surveyed distances.
  const [s, t] = solanoStation(m[12], -m[14]);
  const depth = (14.4 * (s + 5.1) + 0.1 * (t - 193)) / Math.hypot(14.4, 0.1);
  return [finish.getY(i) + width / 2, bottom, width, m[5], Math.hypot(m[8], m[9], m[10]), depth].map((v) =>
    Math.round(v * 1000)
  );
});
assert.deepEqual(
  profiles.sort((a, b) => a[1] - b[1]),
  [
    [680, 4540, 2870, 2090, 80, 540], // original corner
    [6580, 4750, 2790, 1880, 40, 490],
    [10870, 5420, 4650, 1210, 40, 490],
    [680, 8450, 2810, 1280, 40, 490],
    [680, 10790, 2810, 2040, 40, 490],
    [6580, 11410, 2790, 1420, 40, 490],
  ]
);
const grilles = meshes.at(-3),
  rails = meshes.at(-4);
assert.equal(rails.count, 142);
assert.equal(grilles.count, 213);
const exposed = glass.geometry.attributes.exposedGlass;
assert.equal(exposed.count, glass.count);
assert.equal(glass.geometry.index.count, 12 * 3);
const shelter = parts.geometry.attributes.shelter;
assert.equal(shelter.count, parts.count);
assert.ok(shelter.array.every(Number.isFinite));
assert.ok(shelter.array.filter((v, i) => i % 4 === 3 && v > 0.17).length > 50);
const roomLight = glass.geometry.attributes.roomLight;

assert.equal(roomLight.count, glass.count);
assert.ok(roomLight.array.some((x) => x > 0));
console.log('lit upstairs panes', roomLight.array.filter((x) => x > 0).length);
const closed = [];
for (let i = 0; i < glass.count; i++) {
  if (!exposed.getX(i)) continue;
  assert.equal(roomLight.getX(i), 0);
  const m = new Geo.Pose();
  glass.getMatrixAt(i, m);
  if (m.elements[5] < 1.5) continue;
  const [x, y, z] = new Geo.Point().setFromMatrixPosition(m).toArray();
  const s = -0.59271852 * (x + 33.72234) + 0.80540968 * (-z - 116.12997);
  closed.push([s < 39.45 ? 'left' : 'right', Math.round((y - city.buildings[980][0]) * 10) / 10]);
}
// At the parcel boundary both halves of every glass railing must
// have the same elevation. Allow only the float32 transform tolerance.
const levels = [];
for (let i = 0; i < glass.count; i++) {
  if (!exposed.getX(i)) continue;
  const matrix = new Geo.Pose();
  glass.getMatrixAt(i, matrix);
  const [x, y, z] = new Geo.Point().setFromMatrixPosition(matrix).toArray();
  const s = -0.59271852 * (x + 33.72234) + 0.80540968 * (-z - 116.12997);
  const t = 0.80540968 * (x + 33.72234) + 0.59271852 * (-z - 116.12997);
  if (s < -180 && t > 45 && t < 66) levels.push(y);
}
levels.sort((a, b) => a - b);
assert.equal(levels.length, 10);
for (let i = 0; i < 10; i += 2) {
  assert.ok(Math.abs(levels[i] - levels[i + 1]) < 0.001);
  if (i) assert.ok(levels[i] - levels[i - 2] > 2.7);
}
assert.deepEqual(closed, [
  ['right', 8.4],
  ['right', 8.4],
  ['left', 11.6],
  ['left', 11.6],
]);
assert.ok(parts.material.normalMap.isTexture);
for (const mesh of meshes) {
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  if (mesh.isInstancedMesh) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
}
assert.ok(sign.material.map.image.getContext);
assert.deepEqual(
  [...new Set(sign.userData.labels)].sort(),
  [
    'Carlotta',
    'Las Brisas',
    'Bocatti',
    'TaTa express',
    'TaTa',
    '24 HS',
    'Grido',
    'Devoto express',
    'farmashop',
    '24 HORAS',
    'laika',
    'ÓPTICA',
    'FIAMBRERÍA SAN PEDRO',
    'HURACÁN',
    'ACTITUD',
    'OLAPLEX',
    'PuntoColor',
    'CAFÉ RACE',
    'Indian',
    'KTM',
    'HONDA',
  ].sort()
);
assert.ok(sign.geometry.attributes.uv.array.every((v) => v >= 0 && v <= 1));
assert.deepEqual(
  parts.userData.solanoAnchors.filter((id) => !blockName(id)).sort((a, b) => a - b),
  [
    131, 287, 460, 460, 460, 500, 514, 514, 565, 565, 565, 566, 568, 592, 592, 592, 592, 593, 597, 597, 597,
    597, 606, 607, 607, 608, 616, 618, 618, 618, 622, 622, 622, 725, 745, 745, 856, 864, 864, 868, 868, 868,
    869, 870, 872, 873, 874, 875, 876, 879, 879, 900, 903, 903, 903, 903, 903, 903, 903, 977, 977, 977, 978,
    978, 980, 980, 981, 982, 983, 1047, 1048, 1050, 1052, 1054, 1058, 1187, 1189, 1193, 1196, 1201, 1203,
    1208, 1209, 1211, 1213, 1215, 1217, 1224, 1225, 1226, 1226, 1227, 1229, 1230, 1232, 1235, 1235, 1236,
    1237,
  ]
);
// Each outer edge of the Farmashop paving must coincide in XYZ with
// an original sidewalk triangle. The IM export duplicates some vertices.
const { sidewalk_pos: pavement, sidewalk_idx: faces } = city.arrays;
const joints = new Set();
const edgeKey = (a, b) => {
  const key = (i) => pavement.subarray(3 * i, 3 * i + 3).join(',');
  return [key(a), key(b)].sort().join('/');
};
for (let i = municipalIndices; i < faces.length; i += 3) {
  const shared = faces.subarray(i, i + 3).filter((v) => v < municipalVertices);
  if (shared.length === 2) joints.add(edgeKey(...shared));
}
assert.equal(city.passageEdge.length, 11);
assert.equal(joints.size, 29 + 24 + 10 + 38 + city.moreAccess.stations.length - 1);
for (let i = 0; i < municipalIndices && joints.size; i += 3) {
  for (let j = 0; j < 3; j++) {
    const a = faces[i + j],
      b = faces[i + ((j + 1) % 3)];
    if (pavement[3 * a + 1] > 150) joints.delete(edgeKey(a, b));
  }
}
assert.deepEqual([...joints], []);
// The old rectangular correction left the rounded curb up to 96 cm above grade.
for (const key of ['curb_pos', 'sidewalk_pos']) {
  const pos = city.arrays[key];
  let checked = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] + 33.72234,
      y = pos[i + 1] - 116.12997;
    const s = -0.59271852 * x + 0.80540968 * y,
      t = 0.80540968 * x + 0.59271852 * y;
    if (s < 84 || s > 104 || t < -31 || t > -6) continue;
    const dz = pos[i + 2] - ground.heightAt(pos[i], pos[i + 1]);
    assert.ok(dz < 0.17 && dz > -0.19, `${key} at ${s},${t} displaced by ${dz}`);
    checked++;
  }
  assert.ok(checked > 100);
}
// Check the band above the sidewalk, independently of the tower's LiDAR base.
const fascia = sign.geometry.attributes.position;
const pharmacy = sign.userData.labels.flatMap((label, i) => {
  if (label !== 'farmashop') return [];
  const center = new Geo.Point();
  for (let j = 0; j < 4; j++) center.add(new Geo.Point().fromBufferAttribute(fascia, 4 * i + j));
  center.multiplyScalar(0.25);
  return [center.y - ground.heightAt(center.x, -center.z)];
});
assert.ok(pharmacy.length === 4 && pharmacy.every((h) => h > 3 && h < 4.3));
assert.ok(
  glass.count > 0 &&
    parts.count + glass.count + grilles.count + rails.count < 90 * new Set(parts.userData.solanoAnchors).size
);
assert.ok(glass.instanceMatrix.array.every(Number.isFinite));
assert.ok(parts.instanceMatrix.array.every(Number.isFinite));
console.log(
  new Set(parts.userData.solanoAnchors).size,
  'buildings,',
  parts.count + glass.count + grilles.count + rails.count,
  'base instances + 1061 framed openings'
);
const {
  houses: yards,
  palms,
  bdetails,
  network,
  stops,
} = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const garden = meshes.find((m) => m.name === 'Diamantis verge');
assert.ok(garden.geometry.index.count >= 240);
const supplemented = riveraPalms(meshes, ground, palms);
assert.equal(supplemented.length, palms.length + 8);
assert.deepEqual(riveraPalms(meshes, ground, supplemented), supplemented);
assert.equal(riveraPalms([], ground, palms), palms);
const housing = verdiWalls(meshes);
assert.equal(housing(608, 128.65, 266.66), false);
assert.ok(housing(608, 135.53, 257.32));
assert.equal(housing(980, 130, 245), false);
assert.deepEqual(verdiDetails(bdetails, []), bdetails);
assert.equal(parts.userData.blockSegments.length, 161);
assert.equal(new Set(parts.userData.solanoAnchors).size, 216);
const pos = (s, t) => [
  -33.72234 - 0.59271852 * s + 0.80540968 * t,
  116.12997 + 0.80540968 * s + 0.59271852 * t,
];
// Only the reconstructed street elevations of More get the recessed glazing.
assert.equal(housing(864, ...pos(124.1, -22)), 'terrace');
assert.equal(housing(864, ...pos(136, -14.1)), 'terrace');
assert.equal(housing(864, ...pos(143, -31)), false);
assert.equal(housing(864, ...pos(156, -14.5)), 'terrace');
assert.equal(housing(864, ...pos(168, -14)), false);
assert.equal(verdiWalls([])(864, ...pos(124.1, -22)), false);
const towerLayers = meshes.filter((m) => m.name.startsWith('More Buceo '));
assert.equal(towerLayers.length, 3);
for (const layer of towerLayers) {
  assert.equal(layer.count, 24);
  const { normal } = layer.geometry.attributes;
  for (let i = 0; i < normal.count; i++) {
    const length = new Geo.Point().fromBufferAttribute(normal, i).length();
    assert.ok(Math.abs(length - 1) < 1e-5, layer.name + ' invalid normal ' + i);
  }
  const [base, , , , , , , , , fh, gh] = city.buildings[864];
  for (let i = 0; i < layer.count; i++)
    assert.ok(Math.abs(layer.instanceMatrix.array[i * 16 + 13] - base - gh - (i + 1) * fh) < 0.001);
}
const panels = towerLayers.find((m) => m.name.endsWith('panels'));
assert.ok(panels.material.transparent && !panels.material.depthWrite);
const pharmacyColumns = meshes.find((m) => m.name === 'Farmashop columns');
const column = pharmacyColumns.geometry.attributes.position;
const radii = new Set();
for (let i = 0; i < column.count; i++)
  radii.add(Math.round(1000 * Math.hypot(column.getX(i), column.getZ(i))));
assert.ok(radii.size <= 2 && Math.max(...radii) > 100);
assert.equal(pharmacyColumns.count, 7);
const centers = [];
for (let i = 0; i < pharmacyColumns.count; i++) {
  const matrix = new Geo.Pose();
  pharmacyColumns.getMatrixAt(i, matrix);
  const center = new Geo.Point().setFromMatrixPosition(matrix);
  // Two adjacent builders used to put columns a metre apart at the joint.
  assert.ok(centers.every((p) => p.distanceTo(center) > 3));
  centers.push(center);
}
for (const [id, [s, t, end, offset, h0, h1], , , , , doors, lower, upper = [], gate] of Object.values(
  blocks
).flat()) {
  const w = Math.hypot(s - end, t - offset);
  const entries = doors.filter((x) => !gate || Math.abs(x - gate[0]) >= gate[1] / 2).map((x) => [x, 1.11]);
  for (const row of [[...upper], [...lower, ...entries, ...(gate ? [gate] : [])]]) {
    let edge = 0;
    for (const [x, width] of row.sort(([a], [b]) => a - b)) {
      assert.ok(
        width > 0 && x - width / 2 >= edge && x + width / 2 <= w,
        'overlapping or off-wall bay ' + id
      );
      edge = x + width / 2;
    }
  }
  const [x, y] = pos((s + end) / 2, (t + offset) / 2);
  assert.ok(housing(id, x, y), String(id));
  // A flat wall below the high eave used to expose a strip of the
  // procedural storey. Check both top corners in world coordinates.
  if (Math.abs(h1 - h0) >= 0.5) {
    const wall = new Geo.Pose(),
      corner = new Geo.Point();
    let covered = false;
    for (let i = 0; i < parts.count && !covered; i++) {
      parts.getMatrixAt(i, wall);
      if (Math.hypot(wall.elements[12] - x, wall.elements[14] + y) > 0.02) continue;
      covered = [
        [-0.5, s, t, h0],
        [0.5, end, offset, h1],
      ].every(([u, a, b, h]) => {
        const [east, north] = pos(a, b);
        corner.set(u, 0.5, 0).applyMatrix4(wall);
        return Math.hypot(corner.x - east, corner.z + north, corner.y - city.buildings[id][0] - h) < 0.025;
      });
    }
    assert.ok(covered, 'roof chord ' + id);
  }
  // A reversed pair of endpoints would still match LiDAR but point into the lot.
  const [ax, ay] = pos(s, t);
  let nearest = Infinity,
    road,
    facing;
  for (const { name, pts } of network)
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = pts[i - 1],
        u = pts[i][0] - a,
        v = pts[i][1] - b;
      if (!u && !v) continue;
      const f = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v)));
      const dx = a + f * u - x,
        dy = b + f * v - y,
        distance = Math.hypot(dx, dy);
      if (distance >= nearest) continue;
      nearest = distance;
      road = name;
      facing = (((x - ax) * dy - (y - ay) * dx) * 2) / (distance * w);
    }
  assert.ok(road.endsWith(blockName(id).split(' ')[0].toUpperCase()), String(id));
  assert.ok(facing > 0.8, 'wrong street normal ' + id + ' ' + facing);
}
assert.equal(new Set(blockFronts.map(([id]) => id)).size, 150);
assert.equal(parts.userData.blockSegments.filter(([id]) => id === 1220).length, 2);
assert.ok(housing(1220, ...pos(-94, 13.35)));
assert.deepEqual(blocks.Mahoma.find(([id]) => id === 1068).slice(6), [
  [4.2],
  [[6.55, 2.64]],
  [],
  [1.7, 2.78],
]);
const showroom = parts.userData.blockSegments.filter(([id]) => id === 438);
assert.equal(showroom.length, 5);
for (const [id, s, t, end, offset] of showroom)
  assert.ok(housing(id, ...pos((s + end) / 2, (t + offset) / 2)));
const print = meshes.find((m) => m.name === 'Solano murals');
assert.equal(print.material.userData.noLampLight, false);
assert.equal(meshes.find((m) => m.name === 'Solano signs').material.userData.noLampLight, true);
assert.equal(print.userData.labels.filter((label) => label === 'damero').length, 3);
for (const label of ['CAT', 'HEATCABLE']) assert.ok(print.userData.labels.includes(label));
// Each normal must face the public intersection, including the set-back storey.
for (const [, s, t, end, offset, , , side] of [...raceFronts, ...riveraEast.filter(([id]) => id === 131)]) {
  const [x, y] = pos(s, t),
    [u, v] = pos(end, offset);
  assert.ok(side * ((u - x) * (382.3 - y) - (v - y) * (217.62 - x)) > 0);
}
const revised = verdiDetails(bdetails, meshes);
assert.equal(parts.userData.blockSegments.filter(([id]) => id === 617).length, 2);
for (const [x, y] of [
  [79.18, 257.07],
  [85.36, 254.75],
  [-328.31, 344.96],
  [-201.5, 188.88],
  [-241.51, 344.81],
  [-374.08, 274.99],
])
  assert.ok(revised.awnings.some(([u, v]) => Math.hypot(x - u, y - v) < 0.1));
assert.equal(bdetails.awnings.length - revised.awnings.length, 18);
assert.deepEqual(revised.tanks, bdetails.tanks);
for (const [id, count] of [
  [460, 2],
  [565, 1],
  [566, 2],
  [1052, 2],
  [1054, 2],
  [1058, 1],
  [1213, 2],
  [1215, 3],
  [1217, 3],
  [1224, 2],
  [1225, 1],
  [1226, 1],
  [1227, 1],
  [1229, 1],
  [1230, 2],
  [1232, 2],
]) {
  const single = verdiDetails(bdetails, [{ userData: { solanoAnchors: [id] } }]);
  assert.equal(bdetails.doors.length - single.doors.length, count);
}
const bakery = sign.userData.labels.indexOf('Carlotta');
const center = new Geo.Point();
for (let i = 0; i < 4; i++) center.add(new Geo.Point().fromBufferAttribute(fascia, 4 * bakery + i));
center.multiplyScalar(0.25);
const clearance = center.y - ground.heightAt(center.x, -center.z);
assert.ok(clearance > 2.8 && clearance < 3.4);
flattenSetbacks(city, ground);
gradeVerge(meshes, ground);
const [retaining] = retainingWalls(city, ground);
for (const [x, y] of retaining.userData.walls) {
  const dx = x + 33.72234,
    dy = y - 116.12997;
  const s = -0.59271852 * dx + 0.80540968 * dy,
    t = 0.80540968 * dx + 0.59271852 * dy;
  assert.ok(s < 156 || s > 165 || t < 8 || t > 12, 'wall blocks the Diamantis steps');
}
// Every accepted elevation should suppress only its own housing shader,
// even when the mesh has another elevation on a different street.
const segments = parts.userData.riveraSegments;
assert.equal(segments.length, 27);

for (const [id, s, t, end, offset] of segments) {
  const center = pos((s + end) / 2, (t + offset) / 2);
  assert.ok(housing(id, ...center));
  assert.equal(housing(980, ...center), false);
}
assert.equal(housing(597, ...pos(180, 7.7)), false);
const returnOnly = [
  { userData: { riveraSegments: segments.filter(([id, , t]) => id === 514 && t === 248.13) } },
];
assert.ok(verdiWalls(returnOnly)(514, ...pos(102.9, 249.3)));
assert.equal(verdiWalls(returnOnly)(514, ...pos(97.4, 242.5)), false);
const retainedDetails = verdiDetails(bdetails, returnOnly);
assert.equal(bdetails.doors.length - retainedDetails.doors.length, 3);
assert.deepEqual(retainedDetails.awnings, bdetails.awnings);
const originalYards = structuredClone(yards);
assert.deepEqual(parts.userData.arrascaeta, [1235, 1235, 1236, 1237, 1238]);
const siteOnly = pruneSolanoHouses(yards, [{ userData: { arrascaeta: [1237] } }], ground);
assert.equal(siteOnly.fences.length, pruneSolanoHouses(yards).fences.length - 2);
assert.equal(siteOnly.gates.length, pruneSolanoHouses(yards).gates.length - 1);
const adjusted = pruneSolanoHouses(yards, meshes, ground);
assert.equal(pruneSolanoHouses(yards).garages.length - adjusted.garages.length, 7);
assert.equal(adjusted.fences.filter((p) => p[6] === 3).length, 4);
assert.equal(adjusted.fences.filter((p) => p[6] === 5).length, 6);
assert.equal(pruneSolanoHouses(yards, returnOnly, ground).fences.filter((p) => p[6] === 5).length, 1);
assert.equal(adjusted.gates.length, pruneSolanoHouses(yards).gates.length - 6);
const yard1071 = pruneSolanoHouses(yards, [{ userData: { solanoAnchors: [1071] } }], ground);
const axisT = ([x, y]) => (x + 33.72234) * 0.80540968 + (y - 116.12997) * 0.59271852;
assert.ok(Math.abs(axisT(yard1071.gates.at(-1)) - 68) < 0.01);
assert.equal(yard1071.gates.at(-1)[4], 1.5);
for (const f of yard1071.fences.slice(-5)) {
  assert.ok(f.every(Number.isFinite));
  assert.ok(axisT(f.slice(3)) < 67.26 || axisT(f) > 68.74);
}
for (const id of [1230, 1232]) {
  const yard = pruneSolanoHouses(yards, [{ userData: { solanoAnchors: [id] } }], ground);
  const original = pruneSolanoHouses(yards);
  assert.equal(yard.gates.length, original.gates.length + 1);
  assert.equal(yard.fences.length, original.fences.length + 2);
  const [x, y, z] = yard.gates.at(-1);
  assert.equal(z, ground.heightAt(x, y));
}
// Each open yard replaces only its own fence spans. The neighboring starts
// are within 20 cm of each other, so exercise both independent matches.
const stock = pruneSolanoHouses(yards);
for (const [id, removedGates, removedFences, newWalls] of [
  [873, 1, 2, 4],
  [874, 2, 3, 2],
]) {
  const isolated = pruneSolanoHouses(yards, [{ userData: { solanoAnchors: [id] } }], ground);
  assert.equal(isolated.gates.length, stock.gates.length - removedGates);
  assert.equal(isolated.fences.length, stock.fences.length - removedFences + newWalls);
  assert.equal(isolated.fences.filter((f) => f[6] === 4).length, newWalls);
  assert.ok(isolated.fences.every((f) => f.every(Number.isFinite)));
}
// Drop just the first endpoint of 980. Its party wall still matches, but
// only the neighbouring courtyard should replace its street boundary.
const fallback = await loadCity('../public/assets');
const { wall_pos, wall_bld } = fallback.arrays;
for (let i = 0; i < wall_bld.length; i++) {
  if (wall_bld[i] === 980 && Math.hypot(wall_pos[i * 3] + 66.75, wall_pos[i * 3 + 1] - 135.03) < 0.5)
    wall_bld[i] = 0;
}
// Lose the north endpoint of the arcade while retaining the tower on Rivera.
for (let i = 0; i < wall_bld.length; i++) {
  if (wall_bld[i] !== 725) continue;
  const dx = wall_pos[i * 3] + 33.72234,
    dy = wall_pos[i * 3 + 1] - 116.12997;
  if (
    Math.hypot(-0.59271852 * dx + 0.80540968 * dy - 152.71, 0.80540968 * dx + 0.59271852 * dy - 15.82) < 0.18
  )
    wall_bld[i] = 0;
}
// Losing the gable must leave both the passage paving and its wall alone.
const gable = pos(176.14, 118.1);
for (let i = 0; i < wall_bld.length; i++) {
  if (wall_bld[i] === 597 && Math.hypot(wall_pos[3 * i] - gable[0], wall_pos[3 * i + 1] - gable[1]) < 0.18)
    wall_bld[i] = 0;
}
const first = pos(329.25, -288.86);
for (let i = 0; i < wall_bld.length; i++) {
  if (wall_bld[i] === 766 && Math.hypot(wall_pos[3 * i] - first[0], wall_pos[3 * i + 1] - first[1]) < 0.18)
    wall_bld[i] = 0;
}
const partial = solanoDetails(fallback, new Ground(fallback));
assert.ok(!partial.at(-1).userData.solanoAnchors.includes(766));
assert.equal(fallback.passageEdge, undefined);
assert.equal(verdiWalls(partial)(597, ...pos(185, 119)), false);
assert.ok(verdiWalls(partial)(597, ...pos(199, 101)));
assert.equal(partial.at(-1).userData.solanoAnchors.filter((id) => id === 980).length, 1);
assert.ok(!partial.some((m) => m.name === 'Diamantis canopy'));
assert.ok(partial.at(-1).userData.solanoAnchors.includes(725));
const retained = pruneSolanoHouses(yards, partial, ground);
assert.equal(retained.gates.length, adjusted.gates.length + 1);
assert.equal(retained.fences.length, adjusted.fences.length + 2);
assert.deepEqual(retained.garages, adjusted.garages);
assert.deepEqual(yards, originalYards);
// Count only the two facade batches, per face of a stationary probe.
// For each cube check the conservative sphere test against all transformed
// vertices' AABBs, including parts cut by the far plane.
{
  const cam = new Geo.ParallelView(-90, 90, 90, -90, -90, 90);
  const cull = new InstanceCuller();
  const fragments = [parts, glass].map((source) => {
    const copy = source.clone();
    copy.geometry = source.geometry.clone();
    copy.geometry.computeBoundingBox();
    cull.add(copy, { margin: 0, maxDist: Infinity, fixedDistance: true });
    return [source, copy];
  });
  const bounds = new Geo.Bounds(),
    m = new Geo.Pose();
  const size = new Geo.Point(180, 180, 180);
  for (const [x, y] of [
    [-97, 198],
    [-8, 70],
    [207, 373],
    [-97, 198],
  ]) {
    cam.position.set(x, ground.heightAt(x, y) + 2.6, -y);
    cam.updateMatrixWorld();
    cull.update(cam, 0, true);
    const cube = new Geo.Bounds().setFromCenterAndSize(cam.position, size);
    let total = 0,
      kept = 0;
    for (const [source, copy] of fragments) {
      total += source.count;
      kept += copy.count;
      let j = 0;
      for (let i = 0; i < source.count; i++) {
        source.getMatrixAt(i, m);
        const hit = bounds.copy(copy.geometry.boundingBox).applyMatrix4(m).intersectsBox(cube);
        const included =
          j < copy.count && m.equals(new Geo.Pose().fromArray(copy.instanceMatrix.array, j * 16));
        assert.ok(included || !hit);
        if (included) j++;
      }
      assert.equal(j, copy.count);
    }
    assert.ok(kept > 0 && kept < total);
    console.log('probe', x, y, kept, 'of', total);
  }
}
// Changing views must not assign the first visible instance another
// building's material. A scalar stream also exercises street plate IDs.
const ids = new Geo.InstanceData(
  Uint32Array.from(kinds, (_, i) => i),
  1
);
parts.geometry.setAttribute('testId', ids);
const original = finish.array.slice();
const transforms = parts.instanceMatrix.array.slice();
const culler = new InstanceCuller();
culler.add(parts);
const camera = new Geo.View(65, 16 / 9, 0.1, 600);
const views = [
  [-67, 163, -77, 156],
  [-147, 266, -142, 277],
  [-2, 74, -14, 65],
];
const visible = [];
for (const [x, y, tx, ty] of [...views, views[0]]) {
  camera.position.set(x, ground.heightAt(x, y) + 2, -y);
  camera.lookAt(tx, camera.position.y, -ty);
  camera.updateMatrixWorld();
  culler.update(camera, 0.25);
  assert.ok(parts.count > 0 && parts.count < kinds.length);
  visible.push(ids.array.slice(0, parts.count));
  for (let i = 0; i < parts.count; i++) {
    const j = ids.getX(i);
    assert.deepEqual(
      parts.instanceMatrix.array.subarray(16 * i, 16 * i + 16),
      transforms.subarray(16 * j, 16 * j + 16)
    );
    assert.deepEqual(finish.array.subarray(3 * i, 3 * i + 3), original.subarray(3 * j, 3 * j + 3));
  }
}
assert.notDeepEqual(visible[0], visible[1]);
assert.deepEqual(visible[0], visible.at(-1));
assert.equal(finish.version, visible.length);

// A later municipal roof must supersede the approximate commercial corner.
const replacement = new Ground(city);
replacement.roofTop = ground.roofTop.slice();
const renewed = solanoDetails(city, replacement);
assert.ok(!renewed.find((m) => m.name === 'Solano signs').userData.labels.includes('TaTa express'));
assert.equal(replacement.height, city.arrays.height);
assert.equal(ground.roofAt(-77.6, 175.7), 0);
assert.ok(ground.roofAt(-99, 174) > 0);
city.arrays.wall_bld.fill(0);
assert.equal(ramblaCorner(city), null);
assert.deepEqual(solanoDetails(city, new Ground(city)), []);

// Every IM record must have one physical support, in its original frame.
const { buildBusStops } = await import('../src/busstops.js');

globalThis.document.createElement = () => ({
  getContext: () => ({
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {},
  }),
});
assert.equal(buildBusStops([]).meshes.length, 0);
const shelters = buildBusStops(stops);
const supports = shelters.meshes.filter((m) => m.castShadow);
assert.equal(
  supports.reduce((n, m) => n + m.count, 0),
  stops.length
);
for (const mesh of shelters.meshes) {
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
}
for (const [x, y, z, heading] of stops) {
  const expected = new Geo.Pose().makeRotationY(heading).setPosition(x, z, -y);
  assert.ok(
    supports.some((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        const m = new Geo.Pose();
        mesh.getMatrixAt(i, m);
        return m.elements.every((v, j) => Math.abs(v - expected.elements[j]) < 0.0001);
      }).some(Boolean)
    )
  );
}
