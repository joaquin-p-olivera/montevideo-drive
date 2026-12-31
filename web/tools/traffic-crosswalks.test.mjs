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

test('Rambla inside edge 29 stops in red and starts again at both daytime loads', (t) => {
  for (const level of [1, 2]) {
    const cars = replay(t, level);
    const edge = sim.traffic.graph.edges[29];
    const p = sim.people.people[8].path;
    assert.equal(p.group, 1000);
    const car = cars[57];
    let stopped = false,
      passed = false;
    const { lights } = sim.traffic;
    let previous;
    for (let i = 1; i <= 1100; i++) {
      sim.update(1 / 30, state, level, noon);
      if (car.edge !== edge) continue;
      const { x, y, heading, half } = car.body;
      const dx = Math.cos(heading),
        dy = Math.sin(heading);
      const distance = (x + dx * half - p.x) * p.dir[1] - (y + dy * half - p.y) * p.dir[0];
      const phase = lights.stateAt(p.x, p.y, [dx, dy], sim.clock);
      if (phase === 'red' && car.v === 0 && Math.abs(distance - 3) < 0.1) stopped = true;
      if (previous > 0 && distance <= 0) {
        assert.equal(phase, 'green');
        assert.ok(stopped);
        passed = true;
        break;
      }
      previous = distance;
    }
    assert.ok(passed, 'Rambla release at load ' + level);
  }
});
