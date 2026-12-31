import assert from 'node:assert/strict';
import test from 'node:test';
import { createDrive } from '../../src/babylon/drive.js';
import { advanceCar, carProfile } from '../../src/car-speed.mjs';
import { AxleLoad } from '../../src/axle-load.mjs';
import { wheelPose } from '../../src/wheel-contact.js';

const ground = { heightAt: () => 10, roofAt: () => 0, roadAt: () => 10 };
const axles = [1.3, 0.73];
const drive = (model, surface = ground) =>
  createDrive({ size: [1000, 1000] }, surface, { x: 0, y: 0, heading: 0, model, axles }, true);
const dt = 1 / 60;

for (const model of ['gt', 'taxi']) {
  test(model + ' shifts load between axles, settles and clears inertia on reset', () => {
    const d = drive(model);
    const rest = d.state().frontLoad;
    d.step(0.9, new Set(['KeyW']));
    assert.ok(d.state().frontLoad < rest);
    d.car.v = 16;
    d.step(0.25, new Set(['Space']));
    const braking = d.state();
    assert.ok(braking.frontLoad > rest + 0.1 && braking.frontLoad < 1);
    assert.ok(braking.bodyPitch < 0);
    d.step(0.35, new Set(['KeyA']));
    assert.ok(d.state().lateralLoad > 0.1);
    d.reset();
    assert.equal(d.state().frontLoad, rest);
    assert.equal(d.state().lateralLoad, 0);
    assert.equal(d.state().wheelTwist, 0);
  });
  test(model + ' keeps the rear axle on the road when a single tyre reaches a kerb', () => {
    const surface = { ...ground, roadAt: (x, y) => (x > 2 && y > 0 ? undefined : 10), walkAt: () => 10.12 };
    const d = drive(model, surface);
    d.car.v = 5;
    d.step(0.2, new Set());
    const p = d.state();
    assert.ok(Math.abs(p.wheelTwist - 0.03) < 1e-6);
    const [a, b] = axles;
    const fore = a * Math.tan(p.pitch),
      left = (b * Math.tan(p.roll)) / Math.cos(p.pitch);
    for (const side of [1, -1]) {
      assert.ok(Math.abs(p.z - fore + side * (left - p.wheelTwist) - 10) < 1e-6);
      assert.ok(Math.abs(p.z + fore + side * (left + p.wheelTwist) - (side === 1 ? 10.12 : 10)) < 1e-6);
    }
    assert.ok(d.car.load.capacity < 1);
    d.step(1, new Set());
    assert.ok(Math.abs(d.state().wheelTwist) < 1e-6);
    assert.ok(d.car.load.capacity > 0.99);
  });
}
test('transient load delays turn-in after a direction reversal and limits grip', () => {
  const state = { v: 17, x: 0, y: 0, heading: 0, steer: -0.9, throttle: 0, steerIn: -1, brake: false };
  const profile = carProfile('gt');
  const fresh = advanceCar(dt, state, profile);
  const load = new AxleLoad(axles, true);
  for (let i = 0; i < 30; i++) load.update(dt, 17, 17, dt * 0.47, 0);
  const reversal = advanceCar(dt, { ...state, load }, profile);
  assert.ok(Math.abs(reversal.yawRate) < Math.abs(fresh.yawRate));
  assert.ok(load.capacity < 1 && load.capacity > 0);
});
test('discard discontinuities outside suspension travel and reject spurious terrain spikes', () => {
  const patches = [];
  patches.length = 4;
  const pose = wheelPose(
    { ...ground, roadAt: (x, y) => (x > 0 && y > 0 ? 22 : 10) },
    0,
    0,
    0,
    axles,
    patches
  );
  assert.equal(pose.z, 10);
  assert.deepEqual(patches, [10, 10, 10, 10]);
});

test('a roof leak beside a road cannot lift a tyre by a metre', () => {
  const arrays = { sidewalk_pos: [-1, 0, 11, -1, 2, 11, 2, 0, 11], sidewalk_idx: [0, 1, 2] };
  const sim = createDrive(
    { arrays, size: [1000, 1000] },
    { ...ground, roadAt: (_x, y) => (y <= 0 ? 10 : undefined) },
    { x: 0, y: 0, heading: 0, axles, model: 'taxi' },
    true
  );
  const z = sim.car.ground.walkAt(0, 0.1);
  assert.ok(z > 10 && z < 10.2);
});

test('corner loads conserve weight under braking and mirror when steering reverses', () => {
  for (const sport of [true, false]) {
    const left = new AxleLoad(axles, sport),
      right = new AxleLoad(axles, sport);
    for (let i = 0; i < 60; i++) {
      left.update(dt, 16, 15.85, dt * 0.73, 0);
      right.update(dt, 16, 15.85, -dt * 0.73, 0);
      const [fl, fr, rl, rr] = left.normal;
      assert.ok(fl >= 0 && rl >= 0 && fr > fl && rr > rl);
      assert.ok(Math.abs(fl + fr + rl + rr - 1) < 1e-12);
      assert.deepEqual([fr, fl, rr, rl], right.normal);
    }
    left.reset();
    assert.equal(left.frontLoss + left.rearLoss, 0);
  }
});

test('taxi takes a wider line and settles later than the GT in the same S turn', () => {
  function turn(model, hz) {
    const sim = drive(model);
    sim.car.v = 15;
    for (let i = 0; i < hz; i++) sim.step(1 / hz, new Set(['KeyA']));
    const peak = sim.state();
    for (let i = 0; i < hz / 5; i++) sim.step(1 / hz, new Set(['KeyD']));
    return { peak, roll: sim.state().bodyRoll, pose: sim.pose() };
  }
  const gt = turn('gt', 60),
    taxi = turn('taxi', 60);
  assert.ok(taxi.peak.heading < gt.peak.heading && taxi.peak.bodyRoll > gt.peak.bodyRoll);
  assert.ok(taxi.roll > gt.roll);
  assert.deepEqual(turn('taxi', 30), turn('taxi', 120));
});
