import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StepClock, stepRate, stepSurface } from '../src/footsteps.mjs';

const walk = { onFoot: true, grounded: true, speed: 1.65, verticalSpeed: 0 };
const run = { ...walk, speed: 5.4 };
const air = { ...walk, grounded: false, verticalSpeed: -4.8 };

test('cadence follows half strides at both animation speeds regardless of frame rate', () => {
  assert.equal(stepRate(0), 0);
  for (const fps of [24, 60, 144]) {
    for (const [walker, count] of [
      [walk, 41],
      [run, 63],
    ]) {
      const clock = new StepClock();
      let steps = 0;
      for (let frame = 0; frame < fps * 20; frame++) {
        if (clock.update(walker, 1 / fps)) steps++;
      }
      assert.equal(steps, count);
    }
  }
});

test('an airborne walker is silent and a landing replaces one contact, even at rest', () => {
  const clock = new StepClock();
  const idle = { ...walk, speed: 0 };
  for (const verticalSpeed of [4, 2, 0, -2, -4]) {
    assert.equal(clock.update({ ...air, verticalSpeed }, 0.05), 0);
  }
  assert.ok(clock.update(idle, 0.05) > 1);
  assert.equal(clock.update(idle, 0.05), 0);
  clock.update({ ...air, verticalSpeed: -0.5 }, 0.05);
  assert.equal(clock.update(idle, 0.05), 0);
});

test('car or drone clears incomplete steps and pending landing sounds', () => {
  const clock = new StepClock();
  for (const other of [{ v: 0 }, { speed: 30 }]) {
    clock.update(air, 0.05);
    assert.equal(clock.update(other, 0.05), 0);
    assert.equal(clock.update(run, 0.1), 0);
    assert.equal(clock.update(other, 0.05), 0);
    assert.equal(clock.update(run, 0.1), 0);
    assert.ok(clock.update(run, 0.1) > 0);
  }
});

test('sample exact roads first, then paving, low sand and higher grass', () => {
  const ground = {
    roadAt: (x) => (x === 0 ? 0 : undefined),
    pavedAt: (x) => x <= 1,
    heightAt: (_, y) => y,
  };
  assert.equal(stepSurface(ground, { x: 0, y: 1 }), 'road');
  assert.equal(stepSurface(ground, { x: 1, y: 1 }), 'paving');
  assert.equal(stepSurface(ground, { x: 2, y: 2 }), 'sand');
  assert.equal(stepSurface(ground, { x: 2, y: 12 }), 'grass');
});
