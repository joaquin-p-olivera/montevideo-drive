import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCarSpeed } from '../src/car-speed.mjs';

for (const fps of [30, 60, 120]) {
  test(`boost release decelerates smoothly with or without throttle at ${fps} FPS`, () => {
    for (const throttle of [0, 1]) {
      let speed = 33;
      for (let frame = 1; frame <= 6 * fps; frame++) {
        speed = nextCarSpeed(speed, 1 / fps, throttle, false, false);
        const expected = Math.max(throttle ? 19 : 0, 33 - (2.5 * frame) / fps);
        assert.ok(Math.abs(speed - expected) < 1e-9);
      }
    }
  });
}

test('ordinary acceleration, boost, and reverse respect their speed limits', () => {
  assert.equal(nextCarSpeed(0, 0.1, 1, false, false), 0.65);
  assert.equal(nextCarSpeed(18.9, 0.1, 1, false, false), 19);
  assert.equal(nextCarSpeed(32.9, 0.1, 1, false, true), 33);
  assert.equal(nextCarSpeed(-6.9, 0.1, -1, false, true), -7);
});

test('braking and counter-throttle still work above cruising speed', () => {
  assert.equal(nextCarSpeed(33, 0.1, 0, true, false), 30.75);
  assert.equal(nextCarSpeed(33, 0.1, 1, true, false), 31.65);
  assert.equal(nextCarSpeed(33, 0.1, -1, false, false), 31.6);
  assert.equal(nextCarSpeed(-1, 0.1, 0, true, false), 0);
  assert.equal(nextCarSpeed(1, 0.1, 0, true, false), 0);
});
