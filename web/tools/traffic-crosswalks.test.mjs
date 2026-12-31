import test from 'node:test';
import assert from 'node:assert/strict';
import { drive, sim } from './s19-budget-scene.mjs';
import { startWalking } from '../src/sidewalk-behavior.mjs';

const state = drive.state();
const noon = { hour: 12 };
function replay(t, level) {
  let seed = 71;
  t.mock.method(Math, 'random', () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  sim.reset();
  sim.update(0, state, level, noon);
  sim.people.people.forEach(startWalking);
  return sim.traffic.cars;
}

test('Rivera to Solano keeps the seeded pickup on a continuous path through the turn', (t) => {
  const cars = replay(t, 1);
  assert.equal(cars.length, 60);
  const car = cars[7];
  const { edges } = sim.traffic.graph;
  assert.equal(car.edge, edges[73]);
  let previous;
  for (let i = 1; i <= 155; i++) {
    sim.update(1 / 30, state, 1, noon);
    const { x, y, heading } = car.body;
    if (i >= 95) {
      const delta = heading - previous.heading;
      assert.ok(Math.hypot(x - previous.x, y - previous.y) < 0.5, 'position at tick ' + i);
      assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 0.14, 'yaw at tick ' + i);
    }
    if (i === 125) assert.equal(car.edge, edges[75]);
    previous = { x, y, heading };
  }
  assert.ok(car.s > 10 && car.edge === edges[75]);
});
