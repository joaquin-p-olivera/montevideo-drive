import assert from 'node:assert/strict';
import test from 'node:test';
import { trafficLamps } from '../src/babylon/traffic-lamps.js';

test('braking and turns share a single local batch and clear on exit', () => {
  const { stream, update } = trafficLamps(1);
  const car = {
    model: 'sedan',
    braking: true,
    indicator: 1,
    lampPose: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 1, -8, 1],
  };
  const eye = { x: 10, y: 8 };
  update([car], eye);
  assert.equal(stream.count, 4);
  const p = stream.instanceMatrix.array;
  assert.ok(p[14] < -8 && p[30] > -8);
  assert.ok(p[46] < -8 && p[62] < -8 && p[44] < 10 && p[60] > 10);
  assert.ok(stream.instanceColor.getY(3) > stream.instanceColor.getY(0));
  car.braking = false;
  car.indicator = -1;
  update([car], eye);
  assert.equal(stream.count, 2);
  assert.ok(p[14] > -8 && p[30] > -8);
  update([car], { x: 80, y: 8 });
  assert.equal(stream.count, 0);
});
