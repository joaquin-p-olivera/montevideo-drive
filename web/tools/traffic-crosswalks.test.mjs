import test from 'node:test';
import assert from 'node:assert/strict';
import { drive, sim } from './s19-budget-scene.mjs';
import { startWalking } from '../src/sidewalk-behavior.mjs';
import { vehicleContact } from '../src/vehicle-contact.mjs';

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
  for (let i = 1; i <= 470; i++) {
    sim.update(1 / 30, state, 1, noon);
    const { x, y, heading } = car.body;
    if (i >= 95) {
      const delta = heading - previous.heading;
      assert.ok(Math.hypot(x - previous.x, y - previous.y) < 0.5, 'position at tick ' + i);
      assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 0.1, 'yaw at tick ' + i);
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

test('a turn yields to an occupied Solano crossing and resumes after it clears', (t) => {
  const car = replay(t, 1)[7];
  const person = sim.people.people[10];
  const { path } = person;
  assert.equal(path.group, 34);
  // Bring the green crossing forward to overlap the first seeded turn.
  // This keeps the conflict independent of later random exit choices.
  person.s = 7.5;
  let stopped = false;
  for (let i = 1; i <= 430; i++) {
    sim.update(1 / 30, state, 1, noon);
    if (person.s <= path.lengths[path.start] || person.s >= path.lengths[path.end]) continue;
    const d = person.s - path.lengths[path.start] - path.length / 2;
    const body = car.body;
    const x = path.x + d * path.dir[0] - body.x;
    const y = path.y + d * path.dir[1] - body.y;
    const c = Math.cos(body.heading),
      s = Math.sin(body.heading);
    assert.ok(
      Math.abs(x * c + y * s) > body.half + 0.45 || Math.abs(y * c - x * s) > body.width + 0.45,
      'clearance at tick ' + i
    );
    if (car.edge === sim.traffic.graph.edges[75] && car.v === 0) stopped = true;
  }
  assert.ok(stopped && person.s > path.lengths[path.end]);
  assert.ok(car.s > 12 && car.v > 1);
});

test('Leopardi link clears the shared lock before the boulevard queue enters', (t) => {
  const cars = replay(t, 1);
  const { traffic } = sim;
  const { edges } = traffic.graph;
  const link = cars[36],
    waiting = cars[53];
  const gate = traffic.gates.get(edges[115])[1];
  assert.equal(gate.finish, traffic.gates.get(edges[16])[1].start);
  // Preserve the conflicting poses even if other cars make different
  // random turns. Keep the actual WASM decision and BuceoFleet rollback.
  traffic.cars = [link, waiting];
  t.after(() => {
    traffic.cars = cars;
  });
  Object.assign(link, { edge: edges[16], s: 4, v: 6, forward: true, heading: null });
  Object.assign(waiting, {
    edge: edges[115],
    s: edges[115].length - gate.line - waiting.body.half,
    v: 0,
    forward: true,
    heading: null,
  });
  for (let i = 0; i <= 300; i++) {
    traffic.update(i ? 1 / 30 : 0, sim.clock + i / 30);
    const b = link.body;
    assert.ok(!vehicleContact(b.x, b.y, b.heading, waiting.body, b));
    if (link.edge === edges[16]) assert.equal(waiting.v, 0);
  }
  assert.notEqual(link.edge, edges[16]);
  assert.notEqual(waiting.edge, edges[115]);
});
