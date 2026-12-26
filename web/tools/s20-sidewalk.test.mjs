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
