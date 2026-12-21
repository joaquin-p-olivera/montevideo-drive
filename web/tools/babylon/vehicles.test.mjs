import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../../src/babylon/drive.js';
import { vehicles, selectedVehicle, vehicleShape } from '../../src/babylon/vehicles.js';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';

test('only supported body keys can select a player model', () => {
  for (const value of ['__proto__', 'constructor', '../w', 'truck', '', null, undefined, []]) {
    assert.equal(selectedVehicle(value), 'gt');
    assert.equal(vehicleShape(value), 'sedan');
  }
  assert.equal(vehicleShape('gt'), 'sedan');
});

test('each selectable vehicle uses its own axle spacing and swept traffic contacts', () => {
  const ground = { roadAt: () => 2, heightAt: () => 2, roofAt: () => 0 };
  const city = { size: [1100, 1000] };
  for (const key of Object.keys(vehicles)) {
    const shape = vehicleShape(key);
    const drive = createDrive(city, ground, { x: 0, y: 0, heading: 0, shape }, true);
    assert.equal(drive.car.vehicle, shape);
    assert.deepEqual(drive.car.axles, carContact(CAR_TYPES[shape]).axles);
    const player = vehicleBody(0, 0, 0, shape);
    assert.deepEqual(drive.car.vehicleShape, player);
    const obstacle = vehicleBody(8, 0, 0);
    drive.setVehicles([obstacle]);
    const gas = new Set(['KeyW']);
    for (let i = 0; i < 120 && !drive.state().collided; i++) drive.step(1 / 60, gas);
    assert.ok(drive.state().collided, key);
    assert.ok(Math.abs(drive.state().x - (8 - obstacle.half - player.half)) < 0.001, key);
  }
});

test('suspension follows fixed simulation ticks while braking and resets with the vehicle', () => {
  const ground = { roadAt: () => 2, heightAt: () => 2, roofAt: () => 0 };
  const drive = createDrive({ size: [1100, 1000] }, ground, { x: 0, y: 0, heading: 0, shape: 'suv' }, true);
  const gas = new Set(['KeyW']);
  drive.step(0.75, gas);
  assert.ok(drive.state().bodyPitch > 0);
  drive.step(0.2, new Set(['Space']));
  assert.ok(drive.state().bodyPitch < 0);
  assert.equal(drive.state().braking, true);
  drive.reset();
  assert.equal(drive.state().bodyPitch, 0);
  assert.equal(drive.state().braking, false);
});
