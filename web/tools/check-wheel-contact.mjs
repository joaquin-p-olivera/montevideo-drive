import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { roadSampler, wheelPose } from '../src/wheel-contact.js';
import { loadCity, Ground } from '../src/data.js';
import { buildParkedCars } from '../src/props.js';
import { orientParked } from '../src/street-rules.js';
import { loadCarModels, carMaterials } from '../src/cars.js';

const plane = (x, y) => 3 + 0.05 * x - 0.08 * y;
const roadAt = roadSampler({
  road_pos: [-5, -5, plane(-5, -5), 5, -5, plane(5, -5), -5, 5, plane(-5, 5), 5, 5, plane(5, 5)],
  road_idx: [0, 1, 2],
  road_concrete_idx: [1, 2, 3],
});
for (const h of [0, 0.45, Math.PI, Math.PI / 2]) {
  const pose = wheelPose({ roadAt }, 0, 0, h);
  for (const x of [-1.3, 1.3])
    for (const z of [-0.72, 0.72]) {
      const v = new THREE.Vector3(x, 0, z).applyEuler(new THREE.Euler(pose.roll, h, pose.pitch, 'YZX'));
      assert.ok(Math.abs(v.y + pose.z - plane(v.x, -v.z)) < 1e-5);
    }
}
assert.equal(roadAt(8, 9), undefined);

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
globalThis.location = { search: '' };
carMaterials.plate.map = new THREE.Texture();
const city = await loadCity('../public/assets'),
  ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const models = await loadCarModels();
const cars = orientParked(props.cars, props.network);
const old = buildParkedCars(cars, models, props.stops);
const current = buildParkedCars(cars, models, props.stops, ground);
const before = [],
  after = [];
let missing = 0;
for (const [i, m] of current.entries()) {
  if (m.name !== 'vehicle-contact') continue;
  const a = m.geometry.attributes.tyreCenter;
  for (let j = 0; j < m.count; j++) {
    const prev = new THREE.Matrix4(),
      now = new THREE.Matrix4();
    old[i].getMatrixAt(j, prev);
    prev.elements[13] += 0.02;
    m.getMatrixAt(j, now);
    for (const x of [-a.getX(0), a.getX(0)])
      for (const z of [-a.getY(0), a.getY(0)]) {
        const errors = [prev, now].map((matrix) => {
          const v = new THREE.Vector3(x, 0, z).applyMatrix4(matrix);
          return Math.abs(ground.roadAt(v.x, -v.z) - v.y);
        });
        if (!errors.every(Number.isFinite)) {
          missing++;
          continue;
        }
        before.push(errors[0]);
        after.push(errors[1]);
      }
  }
}
const mean = (errors) => errors.reduce((a, b) => a + b, 0) / errors.length;
const p95 = (errors) => errors.sort((a, b) => a - b)[Math.floor(0.95 * errors.length)];
console.log({
  measured: after.length,
  missing,
  before: mean(before),
  after: mean(after),
  p95Before: p95(before),
  p95After: p95(after),
});
assert.ok(after.length > 100 && mean(after) < mean(before) && p95(after) < p95(before));

// Roll both sides with the same angular velocity despite mirrored rims.
// Positions are in metres. A quarter revolution carries the top point
// forward by one radius. Steering must rotate the front axle only.
const { MovingFleet } = await import('../src/cars.js');
const { RollingWheels } = await import('../src/rolling-wheels.js');
for (const model of Object.values(models)) {
  const r = model.running.radius;
  const wheels = new RollingWheels(model, carMaterials.body, 1);
  const matrix = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const positions = [];
  wheels.place(0, (Math.PI * r) / 2, 0);
  for (let i = 0; i < 4; i++) {
    wheels.mesh.getMatrixAt(i, matrix);
    positions.push(new THREE.Vector3().setFromMatrixPosition(matrix));
    assert.ok(up.clone().transformDirection(matrix).x > 0.999);
    assert.ok(Math.abs(positions[i].y - r) < 1e-6);
    assert.ok(Math.abs(matrix.determinant() - 1) < 1e-6);
  }
  wheels.place(0, (-Math.PI * r) / 2, 0.3);
  for (let i = 0; i < 4; i++) {
    wheels.mesh.getMatrixAt(i, matrix);
    const dir = up.clone().transformDirection(matrix);
    assert.ok(dir.x < -0.95);
    assert.ok(Math.abs(dir.z - (i < 2 ? 0 : Math.sin(0.3))) < 1e-5);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).distanceTo(positions[i]) < 1e-6);
  }
  assert.equal(
    model.body.attributes.position.count,
    model.running.chassis.attributes.position.count + model.running.wheel.attributes.position.count * 4,
  );
  const fleet = new MovingFleet(model, [0xff0000, 0x00ff00]);
  const eye = new THREE.Vector3();
  for (const [x, y] of [
    [5, 70],
    [70, 5],
    [70, 70],
    [4, 5],
  ]) {
    fleet.setPose(0, x, 0, 2, 0.7, eye, 0.08, -0.02, 1, 0.1);
    fleet.setPose(1, y, 0, 2, 0.7, eye, 0.08, -0.02, 1, 0.1);
    fleet.commit();
    const count = 4 * Number(x < 48) + 4 * Number(y < 48);
    assert.equal(fleet.wheels.mesh.count, count);
    for (let i = 0; i < count; i++) {
      fleet.wheels.mesh.getMatrixAt(i, matrix);
      assert.ok(matrix.elements.every(Number.isFinite));
      assert.ok(Math.abs(matrix.elements[12] - 5) < 4);
    }
  }
}
console.log('Rolling direction, steering, chassis and wheel LOD OK');
