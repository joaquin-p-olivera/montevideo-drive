import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDrive } from '../src/rapier-drive.mjs';
import { nextCarSpeed } from '../src/car-speed.mjs';

await RAPIER.init();

const start = { x: 0, y: 0, heading: 0, v: 0, steer: 0 };
const flat = { heightAt: () => 0 };
function run(seconds, controls, { fps = 60, ground = flat, initial = start, observe } = {}) {
  const drive = createDrive(RAPIER, ground);
  let state = initial;
  try {
    for (let frame = 0; frame < seconds * fps; frame++) {
      state = drive.advance(1 / fps, { ...state, throttle: 0, steerIn: 0, ...controls });
      observe?.(state);
    }
    return state;
  } finally {
    drive.dispose();
  }
}

test('flat acceleration, stopping distance and reverse match JS at the same fixed step', () => {
  for (const [v0, throttle, brake, boost, seconds] of [
    [0, 1, false, false, 3],
    [0, 1, false, true, 6],
    [33, 0, true, false, 2],
    [0, -1, false, false, 3],
    [33, 1, false, false, 1],
    [33, 0, false, false, 1],
  ]) {
    let x = 0,
      v = v0;
    for (let i = 0; i < seconds * 120; i++) {
      v = nextCarSpeed(v, 1 / 120, throttle, brake, boost);
      x += v / 120;
    }
    const actual = run(seconds, { throttle, brake, boost }, { initial: { ...start, v: v0 } });
    console.log({ v0, throttle, brake, boost, seconds, jsMetres: x, rapierMetres: actual.x, mps: actual.v });
    assert.ok(Math.abs(actual.x - x) < 0.03);
    assert.ok(Math.abs(actual.v - v) < 0.002);
    assert.equal(actual.contacts, 4);
  }
});

test('turns are invariant across frame rates and steering tapers with speed', () => {
  const controls = { throttle: 1, steerIn: 1 };
  const slow = run(1, controls);
  const fast = run(3, controls);
  assert.ok(slow.heading > 0 && fast.heading > slow.heading && fast.y > 0);
  assert.ok(fast.wheelAngle > 0 && fast.wheelAngle < slow.wheelAngle);
  for (const fps of [30, 120, 144]) assert.deepEqual(run(3, controls, { fps }), fast);
  assert.ok(run(1, { throttle: -1, steerIn: 1 }).heading < 0);
});

test('wheel contacts use road triangles, grade affects propulsion, suspension recovers from kerbs', () => {
  const drive = { throttle: 1 };
  const slope = run(2, drive, { ground: { roadAt: (x) => 0.1 * x, heightAt: () => assert.fail() } });
  const level = run(2, drive);
  assert.ok(slope.v < level.v && slope.suspensionZ > level.suspensionZ);
  for (const kerb of [0.16, -0.16]) {
    let minimum = 4;
    const final = run(3, drive, {
      ground: { heightAt: (x) => (x >= 8 ? kerb : 0) },
      observe: (state) => {
        minimum = Math.min(minimum, state.contacts);
      },
    });
    assert.ok(final.x > 20 && Math.abs(final.suspensionZ - level.suspensionZ - kerb) < 0.005);
    if (kerb < 0) assert.equal(minimum, 2);
    assert.equal(final.contacts, 4);
  }
});

test('a collision correction or reset discards stale motion and fractional time', () => {
  const drive = createDrive(RAPIER, flat);
  const input = { ...start, v: 12, throttle: 1, steerIn: 1 };
  const first = drive.advance(1 / 120, input);
  drive.advance(1 / 240, { ...first, throttle: 1, steerIn: 1 });
  const corrected = { ...input, x: 12, y: -5, heading: 2.5, v: -3 };
  const held = drive.advance(1 / 240, corrected);
  assert.equal(held.x, corrected.x);
  assert.equal(held.y, corrected.y);
  assert.equal(held.heading, corrected.heading);
  assert.equal(held.v, corrected.v);
  drive.reset();
  assert.deepEqual(drive.advance(1 / 120, input), first);
  drive.dispose();
  drive.dispose();
  assert.throws(() => drive.advance(0, input), /disposed/);
});
