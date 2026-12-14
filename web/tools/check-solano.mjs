import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadCity, Ground } from '../src/data.js';
import { solanoDetails } from '../src/solano.js';

globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.document = { createElement: () => ({getContext: () => ({fillRect(){},fillText(){}})}) };
const city = await loadCity('../public/assets');
const roofs = city.arrays.roof_top.slice();
const ground = new Ground(city);
const meshes = solanoDetails(city, ground);
assert.deepEqual(city.arrays.roof_top, roofs);
assert.ok(ground.roofTop.some((value, i) => !roofs[i] && value));
const [parts, glass] = meshes.slice(-2);
const sign = meshes.find(mesh => mesh.material.map);
for (const mesh of meshes) {
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  if (mesh.isInstancedMesh) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
}
assert.ok(sign.material.map.isCanvasTexture);
assert.deepEqual(parts.userData.solanoAnchors.sort((a, b) => a - b), [
  597, 597, 745, 856, 864, 868, 868, 868, 869, 870, 872, 873, 874, 875, 876, 879, 879, 977, 977, 977, 978, 978, 980, 980, 981, 982, 983, 1047, 1187, 1189, 1193, 1196, 1208, 1209,
]);
assert.ok(glass.count > 0 && parts.count + glass.count < 2000);
assert.ok(glass.instanceMatrix.array.every(Number.isFinite));
assert.ok(parts.instanceMatrix.array.every(Number.isFinite));
console.log(new Set(parts.userData.solanoAnchors).size, "buildings,", parts.count + glass.count, "instances");
// A later municipal roof must supersede the approximate commercial corner.
const replacement = new Ground(city);
replacement.roofTop = ground.roofTop.slice();
assert.equal(solanoDetails(city, replacement).length, meshes.length - 1);
assert.equal(replacement.height, city.arrays.height);
assert.equal(ground.roofAt(-77.6, 175.7), 0);
assert.ok(ground.roofAt(-99, 174) > 0);
city.arrays.wall_bld.fill(0);
assert.deepEqual(solanoDetails(city, new Ground(city)), []);
