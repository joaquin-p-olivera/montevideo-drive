import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busDoors, doorPose, entrances, stepDoors } from '../src/bus-doors.js';
import { busControl } from '../src/babylon/bus-control.js';

function vehicle(model) {
  return { model, v: 0, wait: 0, doors: busDoors(model) };
}

test('CUTCSA control isolates models, allows reversal in motion and closes on release', () => {
  const buses = [vehicle('diesel'), vehicle('electric')];
  const [torino, byd] = buses;
  const control = busControl({ buses, cars: buses });
  control.key('KeyU');
  control.key('Digit2');
  control.key('Digit3');
  control.key('KeyL');
  assert.equal(torino.doors.lamps, 1);
  stepDoors(torino, 0.65);
  const t = torino.doors.leaves[1].travel;
  assert.ok(t > 0 && t < 1);
  assert.deepEqual(
    torino.doors.leaves.map((l) => l.open),
    [false, true]
  );
  byd.v = 3;
  control.key('KeyU');
  assert.equal(torino.doors.lamps, null);
  stepDoors(torino, 0.1);
  stepDoors(torino, 1.4);
  control.key('Digit3');
  const rear = byd.doors.leaves[2];
  stepDoors(byd, 0.64);
  const partial = rear.travel;
  assert.ok(partial > 0 && partial < 1);
  control.key('Digit3');
  stepDoors(byd, 0.12);
  assert.ok(rear.travel > 0 && rear.travel < partial);
  control.key('Digit1');
  control.key('Digit3');
  stepDoors(byd, 1.2);
  assert.deepEqual(
    byd.doors.leaves.map((l) => l.travel),
    [1, 0, 1]
  );
  control.key('Digit1');
  control.key('Digit2');
  stepDoors(byd, 1.4);
  assert.deepEqual(
    byd.doors.leaves.map((l) => l.travel),
    [0, 1, 1]
  );
  control.key('KeyU');
  assert.equal(control.current(), undefined);
  stepDoors(byd, 0.6);
  stepDoors(byd, 0.8);
  assert.ok(byd.doors.leaves.every((l) => l.travel === 0));
});

test('Rivera boarding opens in sequence and closes before departure', () => {
  const bus = vehicle('electric');
  for (let i = 0; i <= 180; i++) {
    bus.wait = 6 - i / 30;
    stepDoors(bus, 1 / 30);
    if (i === 10)
      assert.deepEqual(
        bus.doors.leaves.map((l) => l.open),
        [true, false, false]
      );
    if (i === 60) assert.ok(bus.doors.leaves.every((l) => l.travel === 1));
    if (i === 180) assert.ok(bus.doors.leaves.every((l) => l.travel === 0));
  }
});

test('Opposed leaves meet on the centreline, unseat and clear each entrance without crossing', () => {
  for (const [model, n] of [
    ['diesel', 2],
    ['electric', 3],
  ]) {
    assert.equal(entrances[model].length, n);
    for (const [i, [a, b]] of entrances[model].entries()) {
      let previous = 0;
      for (let j = 0; j <= 100; j++) {
        const left = doorPose(model, i, 1, j / 100);
        const right = doorPose(model, i, -1, j / 100);
        const clear = right.x - left.x - (b - a) * Math.cos(left.yaw);
        assert.ok(Math.abs(left.x + right.x - a - b) < 1e-8);
        assert.equal(left.yaw, -right.yaw);
        assert.equal(left.z, right.z);
        assert.ok(clear >= previous - 1e-8);
        if (!j) assert.ok(Math.abs(clear) < 1e-8);
        if (j === 5) assert.ok((model === 'diesel' ? left.z > 1.244 : left.z < 1.244) && left.yaw === 0);
        previous = clear;
      }
      assert.ok(previous > 0.83);
    }
  }
});
test('Reversing while travelling brakes the actuator before changing direction', () => {
  const bus = vehicle('electric');
  bus.doors.manual = true;
  const centre = bus.doors.leaves[1];
  centre.open = true;
  stepDoors(bus, 0.43);
  const initial = centre.travel;
  centre.open = false;
  stepDoors(bus, 1 / 120);
  assert.ok(centre.travel > initial && centre.velocity > 0);
  stepDoors(bus, 0.15);
  assert.ok(centre.travel < initial && centre.velocity < 0);
});

test('The seals release before rotation and seat only after the panels align', () => {
  for (const model of ['electric', 'diesel']) {
    const bus = vehicle(model);
    bus.doors.manual = true;
    const leaf = bus.doors.leaves[0];
    const pose = () => doorPose(model, 0, 1, leaf.travel);
    const closed = pose();
    const direction = model === 'diesel' ? 1 : -1;
    for (const open of [true, false]) {
      leaf.open = open;
      let previous = pose(),
        peak = 0,
        sliding = false;
      for (let i = 0; i < 180; i++) {
        stepDoors(bus, 1 / 120);
        const p = pose();
        const delta = Math.abs(p.yaw - previous.yaw);
        peak = Math.max(peak, delta);
        if (!p.yaw && direction * (p.z - closed.z) > 0.02) sliding = true;
        assert.ok(p.yaw * direction <= 0);
        if (p.yaw && model === 'electric') assert.ok(p.z <= closed.z - 0.04);
        if (model === 'diesel' && Math.abs(p.yaw) > 1.5) assert.ok(p.z < closed.z - 0.6);
        if (Math.abs(p.yaw) < 0.008 || Math.abs(p.yaw) > 1.529) assert.ok(delta < 0.008);
        previous = p;
      }
      assert.ok(sliding && peak > 0.012 && peak < 0.024);
      assert.equal(leaf.travel, Number(open));
    }
    assert.deepEqual(pose(), closed);
  }
});
