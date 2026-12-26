import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busDoors, stepDoors } from '../src/bus-doors.js';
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
