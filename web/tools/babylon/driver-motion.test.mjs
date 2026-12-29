import assert from 'node:assert/strict';
import test from 'node:test';
import { driverMotion } from '../../src/babylon/driver-motion.js';
import { occupant } from '../../src/babylon/street-fleet.js';

const straight = { speed: 0, wheelAngle: 0, heading: 0, collided: false, braking: false };

test('mirror check leads with the eyes, finishes once per signal, ignores hazards', () => {
  const { pose, advance } = driverMotion();
  const tick = (signal) => advance(1 / 60, straight, signal);
  tick(2);
  assert.equal(pose.look, 0);
  tick(1);
  assert.ok(pose.eyes / 0.18 > pose.look / 0.39);
  for (let i = 0; i < 18; i++) tick(1);
  assert.ok(pose.look > 0.32 && pose.look < 0.4);
  for (let i = 0; i < 72; i++) tick(1);
  assert.ok(Math.abs(pose.look) < 0.001);
  for (let i = 0; i < 18; i++) tick(-1);
  assert.ok(pose.look < -0.32);
  const still = { ...pose };
  advance(0, straight, 0);
  assert.deepEqual(pose, still);
});

test('signed loads, wraparound, bounded impact and recovery at 30, 60 and 120 Hz', () => {
  for (const fps of [30, 60, 120]) {
    const { pose, advance } = driverMotion();
    const tick = (change) => advance(1 / fps, { ...straight, ...change }, 0);
    for (let j = 0; j < fps; j++) tick({ speed: (10 * (j + 1)) / fps, heading: Math.PI - 0.0001 });
    assert.ok(pose.lean < -0.09);
    tick({ speed: 10, heading: -Math.PI + 0.0001 });
    assert.ok(pose.sway > 0 && pose.sway < 0.001);
    tick({ collided: true });
    assert.ok(pose.lean < 0.14);
    let peak = 0;
    for (let i = 0; i < fps * 2; i++) {
      tick({});
      peak = Math.max(peak, pose.lean);
    }
    assert.ok(peak > 0.07 && peak < 0.18);
    assert.ok(Math.abs(pose.lean) < 0.0001 && pose.brace < 0.0001);
    tick({ speed: -0.1 });
    assert.ok(pose.lean > 0);
    tick({ collided: true });
    assert.ok(pose.brace < 1e-7);
  }
});

test('close traffic fits a seated driver on the left within the near cabin', () => {
  for (const [type, belt] of [
    ['sedan', 0.92],
    ['suv', 1.06],
    ['hatch', 0.9],
  ]) {
    const {
      attributes: { position, normal },
      index,
    } = occupant(type);
    assert.equal(index.count / 3, 632);
    assert.ok(index.array.every((i) => i < position.count));
    assert.ok(normal.array.every(Number.isFinite));
    for (let i = 0; i < position.count; i++) {
      assert.ok(position.getX(i) > 0 && position.getX(i) < 0.61);
      assert.ok(position.getY(i) > belt - 0.34 && position.getY(i) < belt + 0.42);
      assert.ok(position.getZ(i) > -0.67 && position.getZ(i) < -0.08);
    }
  }
});

test('the body follows the course over ground when the car starts to slide', () => {
  const { pose, advance } = driverMotion();
  advance(1 / 60, { ...straight, speed: 12 }, 0);
  advance(1 / 60, { ...straight, speed: 12, heading: 0.12, slide: 0.12 }, 0);
  assert.equal(pose.sway, 0);
  advance(1 / 60, { ...straight, speed: 12, heading: 0.12, slide: 0.1 }, 0);
  assert.ok(pose.sway > 0);
});
