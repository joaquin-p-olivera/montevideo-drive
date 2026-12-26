// Stationary observer, 180 simulated seconds. Separate movement from short
// CPU replays so that multi-phase gridlocks remain visible.
import assert from 'node:assert/strict';
import { drive, sim } from './s19-budget-scene.mjs';

const duration = 180;
const level = 2;
const state = drive.state();
let seed = 123;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
sim.update(0, state, level);
const cars = sim.traffic.cars;
const people = sim.people.people;
assert.equal(cars.length, 100);
assert.equal(people.length, 200);
const walkers = people.filter((p) => p.path.dir);
const completed = Object.fromEntries(walkers.map(({ path }) => [path.group, [0, 0]]));
const samples = [];
const initial = cars.map((c) => c.distance);
let last;
for (let i = 1; i <= duration * 30; i++) {
  const prev = walkers.map((p) => p.s);
  sim.update(1 / 30, state, level);
  for (const [k, p] of walkers.entries()) {
    const { lengths, start, end, group } = p.path;
    if (prev[k] < lengths[end] && p.s >= lengths[end]) completed[group][0]++;
    if (prev[k] > lengths[start] && p.s <= lengths[start]) completed[group][1]++;
  }
  if (i % 30 === 0) samples.push(cars.filter((c) => c.v > 1).length);
  if (i === (duration - 60) * 30) last = cars.map((c) => c.distance);
}
const distances = (start) => cars.map((c, i) => c.distance - start[i]);
const summarize = (values) => ({
  min: Math.min(...values),
  avg: +(values.reduce((x, y) => x + y) / values.length).toFixed(1),
  max: Math.max(...values),
});
console.log(
  JSON.stringify(
    {
      duration,
      cars: cars.length,
      people: people.length,
      moving: summarize(samples),
      lastMinute: summarize(samples.slice(-60)),
      distanceM: summarize(distances(initial)),
      under1m: distances(initial).filter((d) => d < 1).length,
      under1mFinalMinute: distances(last).filter((d) => d < 1).length,
      completed,
    },
    null,
    2
  )
);
