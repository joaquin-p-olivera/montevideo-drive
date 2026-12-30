import test from 'node:test';
import assert from 'node:assert/strict';
import { drivingCamera } from '../src/driving-camera.mjs';

function car() {
  return {
    pos: { x: 0, y: 0 },
    heading: 0,
    z: 0,
    steer: 0,
    v: 0,
    ground: { roofAt: () => 0, heightAt: () => 0 },
  };
}

function advance(vehicle, view, seconds, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    view = drivingCamera(vehicle, 1 / fps, view);
  }
  return view;
}

test('stationary framing is preserved and a new placement forgets previous motion', () => {
  const vehicle = car();
  const start = drivingCamera(vehicle, 0);
  assert.deepEqual(
    [start.eyeX, start.eyeY, start.eyeZ, start.aimX, start.aimY, start.aimZ],
    [-8.5, 0, 3.2, 3, 0, 1.2]
  );
  vehicle.v = -7;
  advance(vehicle, start, 2);
  vehicle.pos = { x: 120, y: 250 };
  vehicle.heading = Math.PI / 2;
  vehicle.v = 0;
  const reset = drivingCamera(vehicle, 0);
  assert.deepEqual([reset.eyeX, reset.eyeY, reset.aimX, reset.aimY], [120, 241.5, 120, 253]);
});

for (const fps of [30, 60, 120]) {
  test(`speed and steering ease into a wider view at ${fps} FPS`, () => {
    const vehicle = car();
    const view = drivingCamera(vehicle, 0);
    vehicle.v = 33;
    vehicle.steer = 1;
    advance(vehicle, view, 1 / fps, fps);
    assert.ok(view.eyeX < -8.5 && view.eyeX > -8.6);
    advance(vehicle, view, 2, fps);
    assert.ok(Math.abs(view.eyeX + 11) < 0.01);
    assert.ok(view.aimX > 4 && view.aimY > 1);
    vehicle.steer = -1;
    advance(vehicle, view, 1, fps);
    assert.ok(view.aimY < -1);
  });

  test(`reverse orbits without crossing the car or flipping at rest at ${fps} FPS`, () => {
    const vehicle = car();
    const view = drivingCamera(vehicle, 0);
    vehicle.v = -7;
    advance(vehicle, view, 0.2, fps);
    assert.equal(view.eyeY, 0);
    for (let i = 0; i < 1.5 * fps; i++) {
      const { eyeX, eyeY } = view;
      drivingCamera(vehicle, 1 / fps, view);
      assert.ok(Math.hypot(view.eyeX - eyeX, view.eyeY - eyeY) < 45 / fps);
      assert.ok(Math.hypot(view.eyeX, view.eyeY) >= 8.5);
    }
    assert.ok(view.eyeX > 8 && view.aimX < -3);
    vehicle.v = 0;
    advance(vehicle, view, 1, fps);
    assert.ok(view.eyeX > 8);
    vehicle.v = 5;
    advance(vehicle, view, 1.1, fps);
    assert.ok(view.eyeX < -8 && view.aimX > 3);
  });
}

test('an intervening building retracts immediately, then recovery is gradual', () => {
  const vehicle = car();
  const view = drivingCamera(vehicle, 0);
  vehicle.ground.roofAt = (x) => (x < -4 && x > -5 ? 12 : 0);
  drivingCamera(vehicle, 1 / 60, view);
  assert.ok(view.eyeX > -4 && view.eyeX < -3);
  vehicle.ground.roofAt = () => 0;
  drivingCamera(vehicle, 1 / 60, view);
  assert.ok(view.eyeX > -4.5);
  advance(vehicle, view, 2);
  assert.ok(view.eyeX < -8.49);
});

test('terrain never intersects the camera, including at an intermediate crest', () => {
  const vehicle = car();
  vehicle.ground.heightAt = (x) => -0.28 * x;
  const view = drivingCamera(vehicle, 0);
  assert.ok(view.eyeZ >= vehicle.ground.heightAt(view.eyeX) + 1.2);
  vehicle.ground.heightAt = (x) => (x < -5 && x > -6 ? 7 : 0);
  drivingCamera(vehicle, 1 / 60, view);
  assert.ok(view.eyeX > -5);
});

test('loaded camera pulls in under braking and settles after steering is released', () => {
  const vehicle = car();
  vehicle.v = 16;
  vehicle.load = { fore: 0, side: 0 };
  const view = drivingCamera(vehicle, 0);
  const rest = view.distance;
  vehicle.load = { fore: 0.15, side: 0.24 };
  advance(vehicle, view, 0.6);
  assert.ok(view.distance < rest - 0.5 && view.eyeY > 0.4);
  vehicle.load = { fore: 0, side: 0 };
  advance(vehicle, view, 2);
  assert.ok(Math.abs(view.distance - rest) < 0.01 && Math.abs(view.eyeY) < 0.002);
});
