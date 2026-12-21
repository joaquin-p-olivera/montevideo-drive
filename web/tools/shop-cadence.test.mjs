import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { drivingCamera } from '../src/driving-camera.mjs';
import { UltraUpdates } from '../src/ultra-updates.js';

function setup(reuseGlass) {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.3, 6000);
  const scheduler = new UltraUpdates(reuseGlass),
    sky = {},
    center = new THREE.Vector3();
  function tick(dt = 1 / 60, environment = sky) {
    camera.updateMatrixWorld();
    scheduler.update(camera, environment, center, dt);
    return scheduler.glass;
  }
  assert.ok(tick() && tick()); // initial capture and prime
  assert.equal(tick(), false);
  return { camera, scheduler, tick };
}

test('shop drift accumulates from the captured pose while rain still follows every move', () => {
  const { camera, scheduler, tick } = setup();
  for (let i = 0; i < 3; i++) {
    camera.position.x += 0.0002;
    assert.equal(tick(), i === 2);
    assert.ok(scheduler.wet);
  }
  for (let i = 0; i < 3; i++) {
    camera.rotation.y += THREE.MathUtils.degToRad(0.002);
    assert.equal(tick(), i === 2);
    assert.ok(scheduler.wet);
  }
  camera.position.x += 30;
  assert.ok(tick());
  camera.rotation.z += 0.03;
  assert.ok(tick());
});

test('shop reuse expires at rest and invalidates on resize, weather and resume', () => {
  const { camera, scheduler, tick } = setup();
  for (let i = 0; i < 9; ++i) assert.equal(tick(0.05), false);
  assert.ok(tick(0.05));
  camera.aspect += 0.01;
  camera.updateProjectionMatrix();
  assert.ok(tick() && tick());
  const night = {};
  assert.ok(tick(0.01, night) && tick(0.01, night));
  assert.equal(tick(0.01, night), false);
  scheduler.reset();
  assert.ok(tick(0.01, night));
});

test('disabling reuse restores even sub-millimetre updates', () => {
  const { camera, tick } = setup(false);
  camera.position.x += 0.0001;
  assert.ok(tick());
  assert.equal(tick(), false);
});

test('braking from 54 km/h avoids redundant captures as the chase camera settles', () => {
  for (const fps of [30, 60, 120]) {
    const { camera, tick } = setup(),
      baseline = setup(false);
    const vehicle = {
      pos: { x: 0, y: 0 },
      z: 0,
      heading: 0.3,
      steer: 0,
      v: 15,
      ground: { roofAt: () => 0, heightAt: () => 0 },
    };
    const dt = 1 / fps,
      view = drivingCamera(vehicle, 0);
    let exact = 0,
      captures = 0;
    vehicle.v = 0;
    for (let i = 0; i < 6 * fps; ++i) {
      drivingCamera(vehicle, dt, view);
      camera.position.set(view.eyeX, view.eyeZ, -view.eyeY);
      camera.lookAt(view.aimX, view.aimZ, -view.aimY);
      if (tick(dt)) captures++;
      baseline.camera.position.copy(camera.position);
      baseline.camera.quaternion.copy(camera.quaternion);
      if (baseline.tick(dt)) exact++;
    }
    console.log(`6 s stopped at ${fps} Hz, shop requests before/after: ${exact}/${captures}`);
    assert.ok(captures < exact / 2);
  }
});
