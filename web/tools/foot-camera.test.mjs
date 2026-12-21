import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { FootCamera } from '../src/foot-camera.mjs';

function scene() {
  const ground = { heightAt: () => 0, roofAt: () => 0 };
  const walker = { pos: { x: 10, y: 14, z: 0 }, speed: 0, grounded: true, heading: 0 };
  const camera = new PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  camera.position.set(-100, 40, 100);
  const rig = new FootCamera(ground);
  rig.reset(camera, walker);
  rig.apply(camera, walker, 0);
  return { camera, rig, walker, ground };
}

function close(a, b, eps = 0.00001) {
  assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b);
}
function input(dx, dy, wheel) {
  return {
    wheel,
    consumeLook() {
      const look = { dx, dy };
      dx = dy = 0;
      return look;
    },
  };
}

for (const fps of [30, 60, 120]) {
  test('drag and zoom use east/north coordinates and damp at ' + fps + ' Hz', () => {
    const { camera, rig, walker } = scene();
    const drag = input(-Math.PI / 0.008, 10, 2);
    for (let i = 0; i < fps * 2; i++) {
      rig.look(1 / fps, drag);
      rig.apply(camera, walker, 1 / fps);
    }
    assert.equal(drag.wheel, 0);
    close(rig.yaw, Math.PI / 2);
    close(rig.pitch, 0.245);
    close(camera.position.x, 10);
    close(camera.position.z, -14 + 3.65 * 1.14 ** 2 * Math.cos(0.245));
    close(camera.getWorldDirection(new Vector3()).z, -Math.cos(0.245));
    camera.updateMatrixWorld();
    const focus = new Vector3(10, 1.14, -14).project(camera);
    close(focus.x, 0);
    close(focus.y, 0);
  });
}

test('retracts immediately at a wall or crest and extends gradually after clearing it', () => {
  const { rig, walker, camera, ground } = scene();
  const initial = rig.distance;
  for (const key of ['roofAt', 'heightAt']) {
    ground[key] = (x) => (x < 8.5 && x > 8 ? 8 : 0);
    rig.apply(camera, walker, 0.016);
    assert.ok(rig.distance < 1.5);
    ground[key] = () => 0;
    rig.apply(camera, walker, 0.016);
    assert.ok(rig.distance < 2 && rig.distance > 1);
    for (let i = 0; i < 120; i++) rig.apply(camera, walker, 1 / 60);
    close(rig.distance, initial);
  }
  ground.roofAt = (x) => (x < 9.95 ? 9 : 0);
  rig.apply(camera, walker, 0.016);
  close(camera.position.x, 10);
  assert.ok(camera.position.y > 1.5);
});

test('extreme mouse and wheel movement never flips the camera or goes underground', () => {
  const { rig, walker, camera } = scene();
  for (const sign of [1, -1]) {
    const drag = input(10, 5000 * sign, 500 * sign);
    for (let i = 0; i < 60; i++) {
      rig.look(1 / 60, drag);
      rig.apply(camera, walker, 1 / 60);
      assert.ok(camera.position.y > 0.3);
      assert.ok(Math.abs(rig.pitch) < 1.1);
      assert.ok(rig.range >= 2.4 && rig.range <= 6.5);
    }
  }
});

test('entry and exit preserve the initial pose, avoid a cut through the car and release its camera', () => {
  const { rig, walker, camera } = scene();
  const car = { pos: { x: 10, y: 12 }, z: 0 };
  const drive = () => {
    camera.position.set(1.5, 3.2, -12);
    camera.lookAt(13, 1.2, -12);
  };
  drive();
  const original = camera.clone();
  walker.heading = Math.PI;
  rig.reset(camera, walker);
  rig.apply(camera, walker, 0);
  close(camera.position.distanceTo(original.position), 0);
  close(camera.quaternion.angleTo(original.quaternion), 0);
  for (let i = 0; i < 30; i++) rig.apply(camera, walker, 1 / 60);
  const start = camera.clone();
  rig.returnToCar(camera, car);
  drive();
  rig.blendCar(camera, car, 0);
  close(camera.position.distanceTo(start.position), 0);
  close(camera.quaternion.angleTo(start.quaternion), 0);
  for (let i = 0; i < 30; i++) {
    drive();
    rig.blendCar(camera, car, 1 / 60);
    assert.ok(Math.hypot(camera.position.x - 10, camera.position.z + 12) > 3);
  }
  close(camera.position.distanceTo(original.position), 0);
  close(camera.quaternion.angleTo(original.quaternion), 0);
  camera.position.set(50, 50, 50);
  rig.blendCar(camera, car, 0.016);
  assert.equal(camera.position.x, 50);
});

test('orbit retracts when the parked car would mask a walker at its door', () => {
  const { ground, camera, walker } = scene();
  const car = {
    pos: { x: 10, y: 12 },
    z: 0,
    parked: true,
    heading: 0,
    vehicle: 'van',
    vehicleShape: { half: 2.27, width: 0.9, radius: 2.5 },
  };
  const rig = new FootCamera(ground, car);
  walker.heading = Math.PI / 2;
  camera.position.set(-100, 40, 100);
  rig.reset(camera, walker);
  rig.apply(camera, walker, 0.016);
  assert.ok(-camera.position.z > 13);
  car.parked = false;
  for (let i = 0; i < 60; i++) rig.apply(camera, walker, 1 / 60);
  assert.ok(-camera.position.z < 11);
});
