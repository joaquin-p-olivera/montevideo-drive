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

test('airborne wheels carry no load and the remaining tyres keep their relative shares', () => {
  const load = new AxleLoad(axles, false);
  for (let mask = 0; mask < 16; mask++) {
    load.update(dt, 16, 15.9, dt * 0.3, 0);
    const initial = load.normal.slice();
    const air = initial.map((_, i) => (mask & (1 << i) ? 0.18 : 0));
    const contacts = air.filter((h) => !h).length;
    const total = initial.reduce((sum, w, i) => sum + (air[i] ? 0 : w), 0);
    load.applyContacts(air, contacts);
    for (let i = 0; i < 4; i++) {
      if (air[i]) assert.equal(load.normal[i], 0);
      else assert.ok(Math.abs(load.normal[i] - initial[i] / total) < 1e-12);
    }
    assert.ok(Math.abs(load.front - load.normal[0] - load.normal[1]) < 1e-12);
  }
  load.normal = [0, 0.6, 0, 0.4];
  load.applyContacts([0, 0.1, 0, 0.1], 2);
  assert.deepEqual(load.normal, [0.5, 0, 0.5, 0]);
});

for (const model of ['gt', 'taxi']) {
  test(model + ' loses tyre forces only at the lifted axle and recovers on landing', () => {
    for (const front of [true, false]) {
      const run = (key, speed = 6) => {
        let drop = false;
        const d = drive(model, { ...ground, roadAt: (x) => (drop && x > 0 === front ? 9.8 : 10) });
        d.car.v = speed;
        d.step(dt, new Set());
        drop = true;
        d.step(dt, new Set());
        const lifted = d.state();
        assert.equal(lifted.contacts, 2);
        assert.equal(lifted.frontLoad, front ? 0 : 1);
        assert.deepEqual(lifted.wheelLoad, front ? [0, 0, 0.5, 0.5] : [0.5, 0.5, 0, 0]);
        d.step(4 * dt, new Set([key]));
        const mid = d.state();
        assert.equal(mid.contacts, 2);
        drop = false;
        d.step(dt, new Set());
        assert.equal(d.state().contacts, 4);
        assert.ok(d.state().wheelLoad.every((w) => w > 0));
        d.reset();
        assert.deepEqual(d.state().wheelLoad, drive(model).state().wheelLoad);
        return mid;
      };
      const coast = run('');
      if (front === (model === 'taxi')) {
        assert.equal(run('KeyW').speed, coast.speed);
        assert.equal(run('KeyS', -4).speed, run('', -4).speed);
      } else assert.ok(run('KeyW').speed > coast.speed);
      if (front) assert.equal(run('KeyA').heading, coast.heading);
      else assert.equal(run('KeyX').speed, coast.speed);
      const service = run('KeyS').speed;
      assert.ok(run('Space').speed < service && service < coast.speed);
    }
  });
}

test('a single front tyre loses and regains load at the same ticks across frame rates', () => {
  function crossing(hz) {
    const d = drive('taxi', { ...ground, roadAt: (x, y) => (x > 2 && y < 0 ? 9.8 : 10) });
    d.car.v = 6;
    let lifted = false;
    for (let i = 0; i < hz * 0.4; i++) {
      d.step(1 / hz, new Set());
      const p = d.state();
      assert.ok(Math.abs(p.wheelLoad.reduce((a, b) => a + b) - 1) < 1e-12);
      if (p.contacts < 4) {
        assert.equal(p.contacts, 3);
        assert.ok(p.wheelAir[1] > 0);
        assert.equal(p.wheelLoad[1], 0);
        lifted = true;
      }
    }
    assert.ok(lifted);
    assert.equal(d.state().contacts, 4);
    assert.ok(d.state().wheelLoad.every((w) => w > 0));
    return d.state().wheelLoad;
  }
  assert.deepEqual(crossing(30), crossing(60));
  assert.deepEqual(crossing(60), crossing(120));
});

test('input at a lifted axle cannot change an existing slide through tyre forces', () => {
  const state = {
    v: 14,
    x: 0,
    y: 0,
    heading: 0,
    steer: 0,
    throttle: 0,
    steerIn: 0,
    brake: false,
    contacts: 2,
    slide: 0.08,
    yawRate: 0.12,
  };
  for (const front of [0, 1]) {
    const step = (input) =>
      advanceCar(dt, { ...state, ...input, load: { front, side: 0.1 } }, carProfile('gt'));
    const coast = step({});
    const active = step(front ? { handbrake: true } : { steerIn: -1 });
    for (const key of ['x', 'y', 'slide', 'heading', 'v']) assert.equal(active[key], coast[key]);
  }
});
