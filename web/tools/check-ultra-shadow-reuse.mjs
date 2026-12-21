import assert from 'node:assert/strict';
import * as THREE from 'three';
import { UltraUpdates } from '../src/ultra-updates.js';

// Replay the viewer's 60 m look-ahead and texel snapping. Count requests
// for the far pass only. This measures scheduling, not GPU time or FPS.
const sun = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
const right = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
const up = new THREE.Vector3().crossVectors(sun, right);
const texel = 340 / 4096;
function target(camera) {
  const center = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(60).add(camera.position);
  for (const axis of [right, up]) {
    const d = center.dot(axis);
    center.addScaledVector(axis, Math.round(d / texel) * texel - d);
  }
  return center;
}

function replay(fps, yawRate, speed) {
  const camera = new THREE.PerspectiveCamera();
  const sky = {},
    schedule = new UltraUpdates();
  const baseline = new THREE.Vector3();
  const dt = 1 / fps;
  let age = 0,
    old = 0,
    current = 0;
  for (let i = 0; i < 6 * fps; i++) {
    camera.rotation.y = yawRate * i * dt;
    camera.position.set(speed * i * dt, 2, 0);
    camera.updateMatrixWorld();
    const center = target(camera);
    age += dt;
    if (!i || age >= 0.08 || baseline.distanceToSquared(center) > 16) {
      old++;
      age = 0;
      baseline.copy(center);
    }
    schedule.update(camera, sky, center, dt);
    if (schedule.far) current++;
    assert.ok(schedule.farAge < 0.08);
    assert.ok(schedule.farEye.distanceTo(camera.position) <= 4);
    assert.ok(schedule.farCenter.distanceTo(center) <= (yawRate ? 8 : 4));
    if (yawRate || speed) assert.ok(schedule.wet && schedule.glass);
  }
  return { old, current };
}

for (const fps of [20, 30, 60, 120]) {
  for (const speed of [0, 19, 120]) {
    const { old, current } = replay(fps, 0, speed);
    assert.equal(current, old, 'steady and straight-flight cadence must be unchanged');
  }
  const pan = replay(fps, 1.6, 0);
  const turn = replay(fps, 1.2, 12);
  assert.ok(pan.current < pan.old);
  assert.ok(turn.current <= turn.old);
  console.log(
    `6 s @ ${fps} Hz, far refreshes before/after: pan ${pan.old}/${pan.current}, moving turn ${turn.old}/${turn.current}`
  );
}

const camera = new THREE.PerspectiveCamera();
const updates = new UltraUpdates();
let sky = {};
function tick() {
  camera.updateMatrixWorld();
  updates.update(camera, sky, target(camera), 0.016);
  return updates.far;
}
assert.ok(tick());
camera.rotation.y = 0.1;
assert.equal(tick(), false); // 6 m of look-ahead shift during a pan
assert.ok(tick()); // refresh when the pan ends
camera.rotation.y += 0.2;
assert.ok(tick()); // abrupt cut
camera.rotation.y += 0.08;
camera.position.x += 5;
assert.ok(tick()); // eye jump, even when the target barely moves
camera.aspect = 2;
camera.updateProjectionMatrix();
assert.ok(tick());
sky = {};
assert.ok(tick());
updates.reset();
assert.ok(tick());
console.log('Bounded far reuse, live reflections, hard cuts and resets OK');
