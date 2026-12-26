import assert from 'node:assert/strict';
import test from 'node:test';
import { approachSpeed, frontAngle, driverLights } from '../src/driver-intent.mjs';
import { Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';

test('drivers progressively leave a stop, maintain emergency deceleration and limit wheel slew', () => {
  for (const hz of [15, 30, 60]) {
    const dt = 1 / hz;
    const first = approachSpeed(0, 11, dt);
    const second = approachSpeed(first, 11, dt);
    assert.ok(second - first > first);
    assert.equal(approachSpeed(5, 0, dt), 5 - 6 * dt);
    assert.equal(approachSpeed(10.99, 11, dt), 11);
    assert.equal(frontAngle(0, 1, dt), 2.6 * dt);
    assert.equal(frontAngle(0.38, 1, dt), 0.39);
    assert.equal(frontAngle(-0.38, -1, dt), -0.39);
  }
});

test('brake lights, turn direction and blink phase clear after the turn or a reset', () => {
  for (const side of [-1, 1]) {
    const car = { v: 3 };
    driverLights(car, 3.1, side * 1.2, 10, 1 / 30, false);
    assert.equal(car.indicator, side);
    assert.ok(car.braking);
    driverLights(car, 3, 0, 10.5, 1 / 30, false);
    assert.equal(car.indicator, 0);
    assert.equal(car.turn, side);
    assert.ok(!car.braking);
    driverLights(car, 3, 0, 10.8, 1 / 30, false);
    assert.equal(car.indicator, side);
    driverLights(car, 3, 0, 12, 1 / 30, false);
    assert.equal(car.turn, 0);
    car.v = 0;
    driverLights(car, 0, side, 13, 1 / 30, false);
    assert.ok(car.braking);
    driverLights(car, 0, 0, 0, 0, true);
    assert.equal(car.indicator, 0);
  }
});

test('traffic uses the committed left exit for wheel angle and indicator', () => {
  const road = (x, y) => ({
    pts: [
      [x, y, 0],
      [0, 0, 0],
    ],
    direction: 'both',
    width: 8,
  });
  const sim = new Traffic(
    [road(-90, 0), road(0, 90)],
    { sedan: buildCarModel('sedan') },
    { stateAt: () => 'green' },
    1,
    { heightAt: () => 0 },
    [],
    false
  );
  const car = sim.cars[0];
  Object.assign(car, { edge: sim.graph.edges[0], forward: true, s: 89.9, v: 9 });
  sim.update(0, 0);
  assert.equal(car.indicator, 0);
  sim.update(1 / 30, 1 / 30);
  assert.equal(car.indicator, 1);
  assert.ok(car.steering > 0 && car.steering < 0.39);
});
