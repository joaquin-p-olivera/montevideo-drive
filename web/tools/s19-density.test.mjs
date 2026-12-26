import test from 'node:test';
import assert from 'node:assert/strict';
import { urbanDensity } from '../src/urban-density.mjs';

const limits = { cars: 30, people: 50 };
const cars = Array.from({ length: 60 }, (_, i) => ({
  i,
  edge: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, rules: { name: i % 2 ? 'AV GRAL RIVERA' : 'VERDI' } },
}));
const people = Array.from({ length: 100 }, (_, i) => ({
  i,
  s: i % 2 ? 95 : 5,
  path: {
    pts: [
      [10, 100],
      [10, 0],
    ],
    lengths: [0, 100],
  },
}));
const run = (hour, options) => urbanDensity(cars, people, limits, { hour, ...options });
test('untimed profiles and midday preserve the original seeded prefix', () => {
  for (const hour of [null, undefined, NaN, -1, 25, 12, 16.99]) {
    assert.deepEqual(run(hour), { cars: cars.slice(0, 30), people: people.slice(0, 50) });
  }
});
test('rush hour favors arterial roads and nearby sidewalks at fixed capacity', () => {
  const before = structuredClone({ cars, people });
  const result = run(8);
  assert.deepEqual(result, run(17));
  assert.equal(result.cars.length, 30);
  assert.equal(result.people.length, 50);
  assert.equal(result.cars.filter((c) => c.i % 2).length, 20);
  assert.ok(result.people.filter((p) => p.i % 2).length > 25);
  for (const [key, pool] of Object.entries({ cars, people })) {
    const members = new Set(result[key]);
    assert.deepEqual(
      result[key],
      pool.filter((item) => members.has(item))
    );
  }
  assert.deepEqual({ cars, people }, before);
});
test('overnight traffic thins while preserving the staged pedestrians and explicit overrides', () => {
  const result = run(0);
  assert.deepEqual(urbanDensity(cars, people, limits, null), run(12));
  assert.deepEqual(result, run(24));
  assert.deepEqual(result, run(22));
  assert.equal(result.cars.length, 14);
  assert.equal(result.people.length, 13);
  assert.deepEqual(result.people.slice(0, 11), people.slice(0, 11));
  assert.deepEqual(run(1, { cars: 0 }), { cars: [], people: result.people });
  assert.deepEqual(run(1, { people: 65 }), { cars: result.cars, people: people.slice(0, 65) });
  assert.deepEqual(urbanDensity([], people, { cars: 0, people: 4 }, { hour: 1 }), {
    cars: [],
    people: people.slice(0, 4),
  });
});
