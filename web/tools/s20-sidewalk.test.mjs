import { startWalking, pivotSeconds, pivotOffset } from '../src/sidewalk-behavior.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pedestrians } from '../src/pedestrians.js';
import { View } from '../src/geometry/index.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';

const camera = new View();
function fixture() {
  const crowd = new Pedestrians(
    [
      [
        [0, 0, 0],
        [120, 0, 0],
      ],
    ],
    14,
    { cars: [] }
  );
  assert.ok(crowd.people.slice(0, 12).every((p) => !p.pair && !p.pace));
  const [a, b] = crowd.people.slice(-2);
  assert.equal(a.s, b.s);
  assert.equal(a.path, b.path);
  assert.equal(a.dir, b.dir);
  assert.equal(b.side - a.side, 0.84);
  for (const p of [a, b]) Object.assign(p, { s: 20, dir: 1 });
  crowd.people = [a, b];
  return { crowd, a, b };
}
test('two different strides share pace, pauses and replayable distance off screen', () => {
  const { crowd, a, b } = fixture();
  const seeds = crowd.people.map((p) => ({ ...p }));
  function run() {
    const speeds = new Set();
    let waiting = false,
      resumed = false;
    for (let i = 0; i < 1200; i++) {
      const before = a.travel;
      crowd.update(1 / 30, i / 30, camera, () => false);
      assert.equal(a.travel, b.travel);
      assert.equal(a.s, b.s);
      assert.equal(a.pause, b.pause);
      assert.ok(a.speed >= 1 && a.speed <= 1.6);
      speeds.add(a.speed);
      if (a.pause > 0) {
        assert.equal(a.travel, before);
        waiting = true;
      }
      if (waiting && a.travel > before) resumed = true;
    }
    assert.ok(resumed && speeds.size > 5);
    return a.travel;
  }
  const first = run();
  crowd.people.forEach((p, i) => Object.assign(p, seeds[i]));
  assert.equal(run(), first);
});
test('vehicle near only one companion delays both, omitted peers never block', () => {
  const { crowd, a, b } = fixture();
  crowd.traffic.cars = [{ v: 0, body: vehicleBody(24, 1.55, 0) }];
  crowd.update(0.1, 0, camera);
  assert.equal(a.travel, 0);
  assert.equal(b.travel, 0);
  crowd.people = [a];
  crowd.update(0.1, 0.1, camera);
  assert.ok(a.travel > 0);
  crowd.people = [b];
  crowd.traffic.cars = [];
  crowd.update(0.1, 0.2, camera);
  assert.ok(b.travel > 0);
});

test('Play brakes before both ends, pivots on the spot and accelerates without moving on camera refresh', () => {
  for (const hz of [15, 30, 60])
    for (const dir of [-1, 1]) {
      const { crowd, a, b } = fixture();
      const end = dir > 0 ? 120 : 0;
      for (const p of [a, b]) {
        Object.assign(p, { s: end - dir * 1.7, dir, speed: 1.45, pace: 1.45 });
        startWalking(p);
      }
      let previous = 0,
        largest = 0,
        turns = 0,
        slow = false,
        started = false;
      for (let i = 0; i < 4 * hz; i++) {
        crowd.update(1 / hz, i / hz, camera, () => false);
        const heading = (a.dir < 0 ? Math.PI : 0) + pivotOffset(a);
        if (i) largest = Math.max(largest, Math.abs(heading - previous));
        previous = heading;
        assert.equal(a.pivot, b.pivot);
        assert.equal(a.s, b.s);
        assert.equal(a.walkSpeed, b.walkSpeed);
        assert.ok(a.s >= 0 && a.s <= 120);
        if (a.pivot) {
          turns++;
          assert.equal(a.s, end);
          assert.equal(a.walkSpeed, 0);
        } else if (!turns) {
          if (a.walkSpeed < 0.65) slow = true;
        } else if (!started && a.walkSpeed > 0) {
          assert.ok(a.walkSpeed <= 2.4 / hz + 1e-6);
          started = true;
        }
        const state = [a.s, a.walkSpeed, a.pivot, a.dir];
        crowd.update(0, i / hz, camera);
        assert.deepEqual([a.s, a.walkSpeed, a.pivot, a.dir], state);
      }
      assert.ok(slow && started);
      assert.ok(Math.abs(turns / hz - pivotSeconds) < 1 / hz);
      assert.ok(largest * hz < 6.1);
      assert.equal(a.dir, -dir);
    }
});

test('a fractional planned stop cannot strand a pair just short of its conversation', () => {
  const { crowd, a, b } = fixture();
  for (const p of [a, b]) {
    p.restAt = 2.378123;
    startWalking(p);
  }
  let stopped = false;
  for (let i = 0; i < 600; i++) {
    crowd.update(1 / 30, i / 30, camera, () => false);
    if (a.social) {
      assert.equal(a.walkSpeed, 0);
      assert.ok(Math.abs(a.travel - 2.378123) < 1e-7);
      stopped = true;
    }
  }
  assert.ok(stopped && a.travel > 3);
  assert.equal(a.s, b.s);
});

test('crossing gates retain their reservation speed and vehicle blocks stop instantly', () => {
  const crossing = { path: { dir: [0, 1] }, speed: 1.6 };
  startWalking(crossing);
  assert.equal(crossing.walkSpeed, undefined);
  const { crowd, a, b } = fixture();
  for (const p of [a, b]) startWalking(p);
  crowd.traffic.cars = [{ v: 0, body: vehicleBody(24, 1.55, 0) }];
  crowd.update(0.1, 0, camera);
  assert.equal(a.walkSpeed, 0);
  assert.equal(a.travel, 0);
  crowd.traffic.cars = [];
  crowd.update(0.1, 0.1, camera);
  assert.ok(a.travel > 0 && a.travel < 0.02);
});
