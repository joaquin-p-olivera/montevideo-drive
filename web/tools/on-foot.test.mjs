import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { OnFoot } from '../src/on-foot.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';

function fixture() {
  const ground = { heightAt: () => 2, roofAt: () => 0 };
  const car = {
    ground,
    pos: { x: 0, y: 0 },
    z: 2,
    heading: 0,
    vehicle: 'sedan',
    v: 0,
    vehicleShape: vehicleBody(0, 0, 0),
    vehicles: [],
  };
  const camera = new Geo.View(60, 16 / 9, 0.3, 6000);
  camera.position.set(-6, 4, 0);
  const scene = new Geo.Assembly();
  const foot = new OnFoot(car, {}, scene);
  const input = { down: (code) => code === 'Space', axis: () => 0, consumeLook: () => ({ dx: 0, dy: 0 }) };
  return { car, camera, scene, foot, input };
}

test('holding the service brake while exiting does not jump; repeated trips reuse the avatar', () => {
  const { car, camera, scene, foot, input } = fixture();
  car.v = 8;
  assert.ok(foot.exit(camera, input));
  assert.equal(scene.children.length, 0);
  car.v = 0;
  for (const x of [0, 25, -10]) {
    car.pos.x = x;
    assert.equal(foot.exit(camera, input), null);
    assert.ok(car.parked && foot.avatar.mesh.visible);
    foot.update(camera, 1 / 30, input);
    assert.equal(foot.walker.grounded, true);
    assert.equal(foot.enter(camera), null);
    assert.equal(car.pos.x, x);
    assert.ok(!car.parked && !foot.avatar.mesh.visible);
    assert.equal(scene.children.length, 1);
  }
});

test('a vehicle arriving after the driver gets out can obstruct the door', () => {
  const { car, camera, foot, input } = fixture();
  const passing = vehicleBody(10, 2, 0);
  car.vehicles.push(passing);
  assert.equal(foot.exit(camera, input), null);
  passing.x = 0;
  assert.ok(foot.enter(camera));
  assert.ok(car.parked);
  passing.x = -10;
  assert.equal(foot.enter(camera), null);
});
