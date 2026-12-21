import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { Ground, loadCity } from '../src/data.js';
import { streetIrradiance } from '../src/street-irradiance.js';

const nx = 31,
  ny = 23;
const g = {
  nx,
  ny,
  w: nx * 2,
  h: ny * 2,
  cell: 2,
  height: new Float32Array(nx * ny),
  heightAt: () => 0,
  roofTop: new Uint8Array(nx * ny),
};
const index = (x, z) => (z + 11) * nx + x + 15;
const pixel = (field, x, z) => Array.from(field.map.image.data.slice(index(x, z) * 4, index(x, z) * 4 + 4));
const dir = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const crown = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 1);
crown.name = 'tree-crowns';
crown.setMatrixAt(0, new THREE.Matrix4().makeScale(4, 3, 4).setPosition(8, 6, -10));
const far = crown.clone();
far.userData.instanceLOD = { near: false };
far.setMatrixAt(0, new THREE.Matrix4().makeTranslation(8, 4, 10));
const grove = streetIrradiance(g, [crown, far]);
grove.update(dir(0, 1, 0));
const under = pixel(grove, 4, -5),
  open = pixel(grove, 4, 5);
assert.ok(under[3] > 100 && under[0] < open[0]);
assert.equal(open[3], 0);
grove.update(dir(0, -1, 0));
assert.deepEqual(pixel(grove, 4, -5), [0, 0, 0, under[3]]);
assert.deepEqual(pixel(grove, 4, 5), [0, 0, 0, 0]);

const oval = crown.clone();
oval.setMatrixAt(0, new THREE.Matrix4().makeScale(5, 3, 3));
const shade = streetIrradiance(g, [oval]);
assert.ok(pixel(shade, 2, 0)[3] > pixel(shade, 0, 2)[3]);
oval.setMatrixAt(0, new THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new THREE.Vector3(5, 3, 3)));
assert.equal(pixel(streetIrradiance(g, [oval]), 0, 2)[3], pixel(shade, 2, 0)[3]);

// Check all four sweep directions and an oblique sun over an isolated roof.
g.roofTop[index(0, 0)] = 10;
const city = {
  arrays: { wall_pos: [0, -1, 0, 0, 1, 0, 0, 1, 10], wall_bld: [0, 0, 0] },
  buildings: [[0, 10, 0, 0, 0, 0, 0.92, 0.31, 0.22]],
};
const field = streetIrradiance(g, [], city);
for (const [x, z] of [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
]) {
  field.update(dir(x, 0.6, z));
  assert.equal(pixel(field, -3 * x, -3 * z)[0], 0);
  assert.ok(pixel(field, 3 * x, 3 * z)[0] > 0);
  assert.ok(pixel(field, -10 * x, -10 * z)[0] > 0);
}
// A red wall can tint its sunlit side, never the opposite sidewalk.
field.update(dir(1, 0.45, 0));
const warm = pixel(field, 1, 0);
assert.ok(warm[0] > warm[1] * 2);
assert.deepEqual(pixel(field, -1, 0), [0, 0, 0, 0]);
field.update(dir(0, 1, 0));
assert.deepEqual(pixel(field, 1, 0), pixel(field, -1, 0));

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const actual = await loadCity('../public/assets');
const ground = new Ground(actual);
const start = performance.now();
const streets = streetIrradiance(ground, [], actual);
const build = performance.now() - start;
const data = streets.map.image.data;
assert.equal(data.byteLength, ground.nx * ground.ny * 4);
const times = [];
for (let j = 0; j < 9; j++) {
  const t = performance.now();
  streets.update(dir(j - 4, 2, -1));
  times.push(performance.now() - t);
}
assert.equal(streets.map.image.data, data);
assert.ok(data.some((v) => v > 100));
console.log(
  'Street irradiance',
  data.byteLength,
  'bytes, setup',
  Math.round(build),
  'ms, median sun update',
  Math.round(times.sort((a, b) => a - b)[4]),
  'ms'
);
