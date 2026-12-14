import * as THREE from 'three';
import { InstanceCuller } from '../src/cull.js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadCity, Ground } from '../src/data.js';
import { solanoDetails } from '../src/solano.js';

globalThis.fetch = async path => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.document = { createElementNS: () => ({addEventListener(){}}), createElement: () => ({getContext: () => ({fillRect(){},fillText(){},arc(){},beginPath(){},fill(){}})}) };
const city = await loadCity('../public/assets');
const roofs = city.arrays.roof_top.slice();
const ground = new Ground(city);
const night = {value: 0};
const meshes = solanoDetails(city, ground, night);
const glazing = meshes.filter(m => m.name === "Solano shop glazing");
assert.equal(glazing.length, 1);
const windows = glazing[0].geometry;
assert.equal(windows.index.count, 7*6);
assert.ok(windows.attributes.roomSize.array.every(n => n > 0 && Number.isFinite(n)));
assert.ok(windows.attributes.lamp.array.every(n => n >= 0 && n <= 1));
assert.deepEqual(city.arrays.roof_top, roofs);
assert.ok(ground.roofTop.some((value, i) => !roofs[i] && value));
const [parts, glass] = meshes.slice(-2);
const sign = meshes.find(mesh => mesh.name === "Solano signs");
const finish = parts.geometry.attributes.finishData;
assert.equal(finish.count,parts.count);
assert.ok(finish.array.every(Number.isFinite));
const kinds = Array.from({length: parts.count}, (_,i) => finish.getX(i));
assert.equal(kinds.filter(v => v === 2).length,8);
assert.equal(kinds.filter(v => v === 3).length,38);
assert.ok(parts.material.normalMap.isTexture);
for (const mesh of meshes) {
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  if (mesh.isInstancedMesh) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
}
for (const mesh of [glazing[0], sign]) {
  const shader = {uniforms: {}, vertexShader: "", fragmentShader: ""};
  mesh.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.shopNight, night);
}
assert.ok(sign.material.map.isCanvasTexture);
assert.deepEqual(sign.userData.labels.slice().sort(), [
  "Las Brisas", "Bocatti", "TaTa express", "TaTa express", "TaTa", "TaTa", "24 hs", "24 hs", "Grido",
  "Grido g", "Grido g", ...Array(3).fill("farmashop"), ...Array(2).fill("24 horas"), "laika", "ÓPTICA", "FIAMBRERÍA SAN PEDRO", "HURACÁN", "ACTITUD", "OLAPLEX",
].sort());
assert.ok(sign.geometry.attributes.uv.array.every(v => v >= 0 && v <= 1));
assert.deepEqual(parts.userData.solanoAnchors.sort((a, b) => a - b), [
  597, 597, 745, 856, 864, 864, 864, 864, 864, 868, 868, 868, 869, 870, 872, 873, 874, 875, 876, 879, 879, 977, 977, 977, 978, 978, 980, 980, 981, 982, 983, 1047, 1050, 1187, 1189, 1193, 1196, 1201, 1203, 1208, 1209,
]);
assert.ok(glass.count > 0 && parts.count + glass.count < 2600);
assert.ok(glass.instanceMatrix.array.every(Number.isFinite));
assert.ok(parts.instanceMatrix.array.every(Number.isFinite));
console.log(new Set(parts.userData.solanoAnchors).size, "buildings,", parts.count + glass.count, "instances");
// Changing views must not assign the first visible instance another
// building's material. A scalar stream also exercises street plate IDs.
const ids = new THREE.InstancedBufferAttribute(Uint32Array.from(kinds, (_,i) => i),1);
parts.geometry.setAttribute('testId', ids);
const original = finish.array.slice();
const transforms = parts.instanceMatrix.array.slice();
const culler = new InstanceCuller();
culler.add(parts);
const camera = new THREE.PerspectiveCamera(65, 16/9, .1, 600);
const views = [[-67,163,-77,156], [-147,266,-142,277], [-2,74,-14,65]];
const visible = [];
for (const [x,y,tx,ty] of [...views, views[0]]) {
  camera.position.set(x,ground.heightAt(x,y)+2,-y);
  camera.lookAt(tx,camera.position.y,-ty);
  camera.updateMatrixWorld();
  culler.update(camera, .25);
  assert.ok(parts.count > 0 && parts.count < kinds.length);
  visible.push(ids.array.slice(0,parts.count));
  for (let i=0; i<parts.count; i++) {
    const j = ids.getX(i);
    assert.deepEqual(parts.instanceMatrix.array.subarray(16*i,16*i+16), transforms.subarray(16*j,16*j+16));
    assert.deepEqual(finish.array.subarray(3*i,3*i+3), original.subarray(3*j,3*j+3));
  }
}
assert.notDeepEqual(visible[0],visible[1]);
assert.deepEqual(visible[0],visible.at(-1));
assert.equal(finish.version,visible.length);

// A later municipal roof must supersede the approximate commercial corner.
const replacement = new Ground(city);
replacement.roofTop = ground.roofTop.slice();
const renewed = solanoDetails(city, replacement);
assert.ok(!renewed.find(m => m.name === "Solano signs").userData.labels.includes("TaTa express"));
assert.equal(replacement.height, city.arrays.height);
assert.equal(ground.roofAt(-77.6, 175.7), 0);
assert.ok(ground.roofAt(-99, 174) > 0);
city.arrays.wall_bld.fill(0);
assert.deepEqual(solanoDetails(city, new Ground(city)), []);
