// node tools/check-instance-cull.mjs [--bench]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { InstanceCuller } from '../src/cull.js';
import { decodeCity, Ground } from '../src/data.js';
import { buildHouses } from '../src/houses.js';
import { buildBuildingDetails } from '../src/bdetails.js';
import { buildParkedCars, buildTrees, pruneTrees } from '../src/props.js';
import { orientParked } from '../src/street-rules.js';
import { loadCarModels, carMaterials } from '../src/cars.js';

const asset = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city),
  props = JSON.parse(asset('props.json'));
globalThis.location = { search: '' };
globalThis.document = {
  createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }) }),
};
carMaterials.plate.map = new THREE.Texture();
const foliage = { oak: new THREE.Texture(), ash: new THREE.Texture(), pine: new THREE.Texture() };
const culler = new InstanceCuller();
const meshes = [
  ...buildHouses(props.houses),
  ...buildBuildingDetails(props.bdetails),
  ...buildTrees(pruneTrees(props.trees), props.species, { foliage }),
  ...buildParkedCars(orientParked(props.cars, props.network), await loadCarModels(), props.stops, ground),
];
for (const mesh of meshes) culler.add(mesh);

const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 2500);
const attributes = culler.items
  .flatMap(({ mesh, streams }) => [mesh.instanceMatrix, mesh.instanceColor, ...streams.map((s) => s.attr)])
  .filter(Boolean);
const frames = 600;
function sample(i) {
  const t = i * 0.028;
  camera.position.set(-35 + 172 * Math.sin(t), 20 + 5 * Math.cos(0.65 * t), -130 - 184 * Math.cos(0.74 * t));
  camera.rotation.set(-0.12, 1.5 * Math.cos(0.82 * t), 0);
  camera.updateMatrixWorld();
  const start = performance.now();
  culler.update(camera, 0.2);
  const ms = performance.now() - start;
  let bytes = 0;
  for (const a of attributes) {
    for (const range of a.updateRanges) bytes += range.count * a.array.BYTES_PER_ELEMENT;
    a.clearUpdateRanges();
  }
  return [ms, bytes];
}

// Compare the real batches with the same narrow phase over *all* source
// instances. Check order as well as count for facade, sign and color streams.
function verify(culler, camera) {
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const sphere = new THREE.Sphere();
  const { x, y, z } = camera.position;
  for (const { mesh, src, n, radius, margin, maxDist, fixedDistance, col, streams } of culler.items) {
    const lod = mesh.userData.instanceLOD;
    const limit = maxDist + (fixedDistance ? 0 : Math.max(y, 0) * 4);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const p = sphere.center.fromArray(src, 16 * i + 12);
      const flat = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (flat > limit ** 2) continue;
      if (lod && lod.near !== flat + (p.y - y) ** 2 < lod.distance ** 2) continue;
      sphere.radius = radius[i] + margin;
      if (!frustum.intersectsSphere(sphere)) continue;
      const check = (a, source) => {
        for (let j = 0; j < a.itemSize; j++)
          assert.equal(a.array[k * a.itemSize + j], source[i * a.itemSize + j]);
      };
      check(mesh.instanceMatrix, src);
      if (col) check(mesh.instanceColor, col);
      for (const { attr, source } of streams) check(attr, source);
      k++;
    }
    assert.equal(mesh.count, k);
  }
}
for (let i = 0; i < frames; i += 19) {
  sample(i);
  verify(culler, camera);
}

// Orthographic probe, exact cell boundaries, widened radius and empty cells.
const probe = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 150);
function boxes(xs, options, lod) {
  const cull = new InstanceCuller();
  const geometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), xs.length);
  const id = new THREE.InstancedBufferAttribute(
    Uint32Array.from(xs, (_, i) => i),
    1
  );
  geometry.setAttribute('id', id);
  xs.forEach((x, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0));
    mesh.setColorAt(i, new THREE.Color(i, 0.5, 0));
  });
  mesh.userData.instanceLOD = lod;
  cull.add(mesh, options);
  return {
    mesh,
    id,
    move(x, z) {
      probe.position.set(x, 0, z);
      probe.updateMatrixWorld();
      cull.update(probe, 0.2);
      verify(cull, probe);
    },
  };
}
const xs = Array.from({ length: 513 }, (_, i) => i - 256);
const lod = { near: true, distance: 48 };
const fixed = boxes(xs, { fixedDistance: true, maxDist: 48 });
const detail = boxes(xs, {}, lod);
for (const x of [-192, -96.001, -96, -95.999, 0, 96, 960]) {
  fixed.move(x, 48);
  detail.move(x, 47);
}
lod.distance = 120;
detail.move(96, 105);
lod.near = false;
detail.move(-96, 140);

// Only one slot changes. Pending edits must survive a second move before draw.
const { mesh, id, move } = boxes([0, -3, 3, 0], { fixedDistance: true, maxDist: Infinity, margin: 0 });
move(-1.5, 5);
for (const attr of [mesh.instanceMatrix, mesh.instanceColor, id]) attr.clearUpdateRanges();
move(1.5, 5);
for (const attr of [mesh.instanceMatrix, mesh.instanceColor, id]) {
  assert.deepEqual(attr.updateRanges, [{ start: attr.itemSize, count: attr.itemSize }]);
}
move(-3, 5);
assert.deepEqual(id.updateRanges, [{ start: 0, count: 2 }]);
console.log('Static visibility, shadow margins, ordered streams and partial uploads OK');

// Track CPU time and queued byte ranges only. No WebGL context or GPU timing.
if (process.argv.includes('--bench')) {
  for (let i = 0; i < 160; i++) sample(i);
  for (let trial = 0; trial < 3; trial++) {
    const times = [];
    let bytes = 0,
      visible = 0;
    for (let i = 0; i < frames; i++) {
      const [ms, b] = sample(i);
      times.push(ms);
      bytes += b;
      for (const { mesh } of culler.items) visible += mesh.count;
    }
    times.sort((a, b) => a - b);
    console.log(
      'static instances',
      culler.items.reduce((n, it) => n + it.n, 0),
      'updates',
      frames,
      'median ms',
      times[Math.floor(frames / 2)].toFixed(4),
      'p95 ms',
      times[Math.floor(frames * 0.95)].toFixed(4),
      'bytes queued',
      bytes,
      'visible sum',
      visible
    );
  }
}
