import assert from 'node:assert/strict';
import * as THREE from 'three';
import { UltraUpdates } from '../src/ultra-updates.js';
import { InstanceCuller } from '../src/cull.js';
import { FrameMeter, DynamicResolution, initialScale } from '../src/frame-budget.js';

const meter = new FrameMeter();
for (let i = 0; i < 7; i++) meter.sample(1 / 12);
assert.ok(Math.abs(meter.latest.fps - 12) < 0.001);
assert.ok(Math.abs(meter.latest.meanMs - 1000 / 12) < 0.01);
meter.reset();
for (const dt of [0, 0.01, 0.01, 0.01, 0.01, 0.5]) meter.sample(dt);
assert.equal(meter.latest.p95Ms, 500);
assert.equal(meter.latest.frames, 5);
assert.equal(initialScale(2, 1920, 1080), 1);
assert.equal(initialScale(2, 960, 540), 2);
assert.equal(initialScale(1, 960, 540), 1);

let ratio = 2,
  changes = 0;
const renderer = {
  getPixelRatio: () => ratio,
  setPixelRatio: (r) => {
    ratio = r;
  },
};
const composer = {
  setPixelRatio: (r) => {
    assert.equal(r, ratio);
    changes++;
  },
};
const budget = new DynamicResolution(renderer, composer, 2, true);
function run(seconds, fps) {
  for (let i = 0; i < seconds * fps; i++) budget.update(1 / fps);
}
run(1, 10);
budget.update(0.001);
assert.equal(ratio, 1.5);
assert.equal(changes, 1);
run(7, 10);
assert.equal(ratio, 0.55);
budget.reset();
run(2, 60);
assert.equal(ratio, 0.55);
run(1, 60);
assert.ok(ratio > 0.55);
const before = ratio;
run(5, 40);
assert.equal(ratio, before);
run(120, 60);
assert.equal(ratio, 2);
console.log('Unclamped frame intervals, p95, pixel budget and gradual recovery OK');

const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 500);
const center = new THREE.Vector3();
let sky = {};
const schedule = new UltraUpdates();
function tick(dt = 0.016) {
  camera.updateMatrixWorld();
  schedule.update(camera, sky, center, dt);
  return [schedule.far, schedule.wet, schedule.glass];
}
assert.deepEqual(tick(), [true, true, true]);
assert.deepEqual(tick(), [false, true, true]);
assert.deepEqual(tick(), [false, false, false]);
assert.deepEqual(tick(0.08), [true, true, false]);
camera.position.y = 1;
assert.deepEqual(tick(), [false, true, true]);
camera.rotation.y = 0.1;
assert.deepEqual(tick(), [false, true, true]);
center.x = 6;
assert.ok(tick()[0]);
sky = {};
assert.deepEqual(tick(), [true, true, true]);
camera.aspect = 2;
camera.updateProjectionMatrix();
assert.deepEqual(tick(), [true, true, true]);
schedule.reset();
assert.deepEqual(tick(), [true, true, true]);
for (let i = 0; i < 90; i++) {
  tick();
  assert.ok(schedule.farAge < 0.08 && schedule.wetAge < 0.08 && schedule.glassAge < 0.5);
}

const culler = new InstanceCuller();
const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 40);
for (let i = 0; i < 40; i++) boxes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 500, 1, -5));
culler.add(boxes);
culler.update(camera, 0.25);
assert.equal(boxes.count, 1);
assert.equal(boxes.instanceMatrix.updateRanges[0].count, 16);
const packed = boxes.instanceMatrix.version;
culler.update(camera, 0.25);
assert.equal(boxes.instanceMatrix.version, packed);
camera.position.x = 0.1;
camera.updateMatrixWorld();
culler.update(camera, 0.25);
assert.equal(boxes.instanceMatrix.version, packed);
camera.position.x = 500;
camera.updateMatrixWorld();
culler.update(camera, 0.25);
assert.equal(boxes.instanceMatrix.version, packed + 1);
assert.equal(boxes.instanceMatrix.array[12], 500);
console.log('Reflection invalidation, bounded shadow reuse and visible instance uploads OK');
