import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { busModel } from '../src/urban-bus.js';
import { buildGraph, riveraService, Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';
import {
  buildTrees,
  seasonalCrown,
  pruneTrees,
  treeShape,
  crownProfile,
  crownGeometry,
  crownRadiusY,
} from '../src/props.js';
import { palmTufts, gardenAt, grassHeight } from '../src/verge-grass.js';
import { Ground, loadCity } from '../src/data.js';

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const ground = new Ground(await loadCity('../public/assets'));
const p = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const graph = buildGraph(p.network);
const route = riveraService(graph, p.stops);
assert.equal(route.path.length, 4);
assert.equal(riveraService(graph, []), null);
assert.equal(riveraService(buildGraph([]), p.stops), null);
assert.ok(route.path.every(({ edge }) => edge.rules.direction === 'both'));
assert.ok(route.path.every(({ edge, forward }) => (forward ? edge.a.x > edge.b.x : edge.b.x > edge.a.x)));
const triangles = [];
for (const near of [true, false]) {
  const model = busModel(near);
  const bounds = new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  assert.ok(bounds.max.x - bounds.min.x < 12.1);
  assert.ok(bounds.max.y > 3 && bounds.max.y < 3.4);
  let count = 0;
  for (const { geometry: g } of model.children) {
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
    count += g.attributes.position.count / 3;
  }
  triangles.push(count);
}
assert.ok(triangles[1] < triangles[0] / 2);
globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) }) };
const models = { sedan: buildCarModel('sedan') };
assert.equal(new Traffic(p.network, models, null, 0, ground, p.stops).meshes.length, 0);
const sim = new Traffic(p.network, models, null, 0, ground, p.stops, true);
const bus = sim.cars[0];
sim.update(0, 0);
const door = bus.mesh.localToWorld(new THREE.Vector3(5, 0, 1.27));
assert.ok(Math.hypot(door.x - 147.58, -door.z - 353.43) < 2.5);
const initial = bus.mesh.position.clone();
let arrivals = 0;
for (let i = 1; i <= 150 * 20; i++) {
  const waiting = bus.wait > 0;
  sim.update(0.05, i / 20);
  if (!waiting && bus.wait > 0) arrivals++;
  assert.ok(bus.mesh.position.toArray().every(Number.isFinite));
  assert.ok(bus.s >= 0 && bus.s < bus.edge.length);
  if (i === 80) assert.ok(initial.distanceTo(bus.mesh.position) < 0.01);
  if (i === 200) assert.ok(initial.distanceTo(bus.mesh.position) > 5);
}
assert.ok(arrivals >= 1);
const counts = {};
for (const t of pruneTrees(p.trees)) {
  const shape = treeShape(t[5]);
  counts[shape] = (counts[shape] || 0) + 1;
}
assert.deepEqual(crownProfile('LiDAR'), [1, 1, 1, 1]);
assert.ok(crownProfile('Fresno americano')[0] > crownProfile('Tipa')[0]);
assert.equal(treeShape('Ceibo rojo'), 'spreading');
assert.ok(crownProfile('Olmo procera')[0] > crownProfile('Anacahuita')[0]);
assert.equal(treeShape('LiDAR'), 'round');
assert.equal(treeShape('Ejemplar seco'), 'bare');
assert.ok(counts.spreading && counts.column && counts.round);
assert.equal(gardenAt(159.2, 21.1), true);
assert.equal(gardenAt(0, 0), null);
assert.equal(grassHeight(ground, 10000, 10000), null);
const grid = {
  w: 4,
  h: 4,
  cell: 2,
  nx: 2,
  ny: 2,
  height: [2, 3, 4, 8],
  flags: [0, 0, 0, 0],
  roofTop: [0, 0, 0, 0],
};
assert.equal(grassHeight(grid, -0.5, 0.5), 2.75);
assert.equal(grassHeight(grid, 0.5, -0.5), 5.75);
grid.flags[2] = 4;
assert.equal(grassHeight(grid, 0, 0), null);
grid.flags[2] = 0;
grid.roofTop[1] = 4;
assert.equal(grassHeight(grid, 0, 0), null);
console.log({ triangles, arrivals, counts });

const { MovingFleet } = await import('../src/cars.js');
const fleet = new MovingFleet({ ...models.sedan, far: buildCarModel('sedan', false) }, [0xbb0000, 0x0000bb]);
const eye = new THREE.Vector3();
for (const [x, y, nearID] of [
  [40, 90, 0],
  [54, 50, 0],
  [70, 30, 1],
]) {
  fleet.setPose(0, x, 0, 0, 0, eye);
  fleet.setPose(1, y, 0, 0, 0, eye);
  fleet.commit();
  for (const [index, { fleet: level, plate }] of fleet.batches.entries()) {
    const id = index ? 1 - nearID : nearID;
    assert.ok(level.meshes.every((m) => m.count === 1));
    assert.equal(plate.getX(0), fleet.tiles[id]);
    const paint = new THREE.Color();
    level.paint.getColorAt(0, paint);
    assert.equal(paint.getHex(), fleet.colors[id].getHex());
  }
}

const tall = crownRadiusY(22, 4.6, 0.82, 4.4);
assert.ok(tall > 6 && 22 - 2 * tall >= 4.4);
assert.equal(crownRadiusY(11, 4.6, 1.24, 7), 2);
for (const shape of ['column', 'spire', 'round', 'spreading']) {
  const near = crownGeometry(true, shape),
    far = crownGeometry(false, shape);
  assert.equal(near.index.count, 40 * 12 + 56 * 6);
  assert.equal(near.attributes.position.count, 40 * 6 + 56 * 4);
  assert.ok(near.attributes.color.array.every((c) => Number.isFinite(c) && c >= 0));
  assert.ok(far.index.count <= 40 * 6);
  for (let j = 0; j < far.attributes.spray.count / 4; j++) {
    const center = (mesh, n) => new THREE.Vector4().fromBufferAttribute(mesh.attributes.spray, n * j);
    assert.ok(center(near, 6).equals(center(far, 4)));
  }
}
const roots = palmTufts({ roadAt: (x) => (x > 200 ? 0 : undefined), heightAt: () => 3 }, p.palms);
assert.ok(roots.length > 40 && roots.every(([x, , z]) => x <= 200 && z === 3));

const trees = pruneTrees(p.trees);
const scans = { foliage: { oak: true, pine: true, ash: true } };
const summer = buildTrees(trees, p.species, scans, 'summer');
const winter = buildTrees(trees, p.species, scans, 'winter');
const count = (meshes) =>
  meshes
    .filter((m) => m.name === 'tree-crowns' && m.userData.instanceLOD.near)
    .reduce((n, m) => n + m.count, 0);
assert.deepEqual(summer[0].instanceMatrix.array, winter[0].instanceMatrix.array);
const bare = trees.filter(([x, y, , , , kind]) => !seasonalCrown(kind, 'winter', x, y));
assert.equal(count(summer) - count(winter), bare.length);
assert.ok(bare.some((t) => t[5] === 'Fresno americano'));
for (const season of ['winter', 'spring', 'autumn', 'summer']) {
  for (const kind of ['LiDAR', 'Cipres piramidal', 'Laurel rosa'])
    assert.deepEqual(seasonalCrown(kind, season, 2, 3), [1, 1, 1, 1]);
}
assert.ok(seasonalCrown('Fresno europeo', 'autumn', 2, 3)[1] > 1);
assert.ok(seasonalCrown('Platano', 'spring', 2, 3)[0] < 1);
console.log('Winter deciduous stems', bare.length, 'of', trees.length);
for (const mesh of summer.filter((m) => m.name === 'tree-crowns')) {
  for (const [mat, lib] of [
    [mesh.material, THREE.ShaderLib.standard],
    [mesh.customDepthMaterial, THREE.ShaderLib.depth],
  ]) {
    const shader = { ...lib, uniforms: {} };
    mat.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /sprayDensity=1\.04/);
    assert.match(shader.fragmentShader, /diffuseColor\.a\*=sprayDensity;\s*#include <alphatest_fragment>/);
  }
}
