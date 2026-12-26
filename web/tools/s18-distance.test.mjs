import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SidewalkIndex, sidewalkSeconds, vehicleAhead } from '../src/pedestrian-crossings.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { Pedestrians } from '../src/pedestrians.js';
import { View } from '../src/geometry/index.js';

test('nearby scan agrees with all bodies across strip edges, reverse, turns and wraparound', () => {
  let seed = 108;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const index = new SidewalkIndex();
  for (let step = 0; step < 80; step++) {
    const cars = Array.from({ length: 100 }, (_, i) => ({
      v: 65 * rand() - 30,
      body: vehicleBody(
        (i - 50) * 32 + rand() * 0.001,
        rand() * 80,
        rand() * Math.PI * 2,
        i % 4 ? 'sedan' : 'bus'
      ),
    }));
    const traffic = { cars };
    assert.equal(index.rebuild(cars), index);
    for (const { body, v } of cars) {
      for (const dt of [0, 1, sidewalkSeconds]) {
        const x = body.x + Math.cos(body.heading) * v * dt - 0.002;
        const y = body.y + Math.sin(body.heading) * v * dt;
        const args = [traffic, x, y, rand() - 0.5, rand(), sidewalkSeconds];
        assert.equal(vehicleAhead(...args, index), vehicleAhead(...args));
      }
    }
  }
});

test('long crossings, player, body removal and outliers retain the full query semantics', () => {
  const traffic = { cars: [{ body: vehicleBody(-150, 0, 0), v: 10 }, {}] };
  const index = new SidewalkIndex().rebuild(traffic.cars);
  assert.equal(index.candidates(0).length, 0);
  assert.equal(vehicleAhead(traffic, 0, 0, 0, 0, 16, index), true);
  traffic.player = {
    mesh: { visible: true },
    pos: { x: 10, y: 0 },
    vehicleShape: vehicleBody(0, 0, 0),
    v: -8,
    heading: 0,
  };
  assert.equal(vehicleAhead(traffic, 0, 0, 0, 0, sidewalkSeconds, index), true);
  assert.equal(index.rebuild([{ body: vehicleBody(0, 0, 0), v: 500 }]), null);
  index.rebuild([]);
  assert.equal(index.candidates(-150).length, 0);
});

test('update rebuilds from the current car positions even for hidden walkers', () => {
  const cars = Array.from({ length: 100 }, () => ({ body: vehicleBody(500, 0, 0), v: 0 }));
  const crowd = new Pedestrians(
    [
      [
        [0, 0, 0],
        [100, 0, 0],
      ],
    ],
    200,
    { cars }
  );
  const p = crowd.people[0];
  Object.assign(p, { s: 32, dir: 1, speed: 1, side: 0 });
  const camera = new View();
  const step = () => crowd.update(0.25, 0, camera, () => false);
  cars[0].body.x = 31.99;
  step();
  assert.equal(p.s, 32);
  cars[0].body.x = 500;
  step();
  assert.equal(p.s, 32.25);
});
