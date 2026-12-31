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

function checkTyres(car, ground, i) {
  const [a, b] = car.fleet.axles,
    dx = Math.cos(car.heading),
    dy = Math.sin(car.heading);
  for (const u of [a, -a])
    for (const v of [b, -b]) {
      assert.ok(
        ground.roadAt(car.body.x + dx * u - dy * v, car.body.y + dy * u + dx * v) != null,
        'tyre at tick ' + i
      );
    }
}

for (const hz of [30, 60, 120]) {
  test('Rivera median to southbound Batlle y Ordóñez stays on pavement at ' + hz + ' Hz', (t) => {
    const car = replay(t, 1)[14];
    const {
      graph: { edges },
      ground,
      gates,
    } = sim.traffic;
    const gate = gates.get(edges[42])[1];
    assert.equal(gate.finish, gates.get(edges[39])[0].start);
    let entered = false;
    for (let i = 1; i <= 13 * hz; i++) {
      const { x, y, heading } = car.body;
      const { v, edge } = car;
      sim.update(1 / hz, state, 1, noon);
      if (!entered && (edge !== edges[42] || edge === car.edge)) continue;
      assert.ok(car.edge === edges[39] && !car.forward);
      const step = Math.hypot(car.body.x - x, car.body.y - y);
      assert.ok(Math.abs(step * hz - car.v) < 0.01, 'physical speed at tick ' + i);
      assert.ok(Math.abs(v - car.v) * hz < 6.05);
      assert.ok(Math.abs(car.heading - heading) * hz * car.v < 6.7);
      checkTyres(car, ground, i);
      for (const other of sim.vehicles)
        if (other !== car.body)
          assert.ok(!vehicleContact(car.body.x, car.body.y, car.heading, other, car.body));
      if (!entered) {
        assert.ok(car.s < 0);
        entered = true;
      }
      if (!car.bend) {
        assert.ok(car.s >= 4 && car.s < 4.2);
        return;
      }
    }
    assert.fail('did not complete the turn');
  });

  test('westbound Rivera merges continuously after the median at ' + hz + ' Hz', (t) => {
    const car = replay(t, 1)[14];
    const {
      graph: { edges },
      ground,
      kernel,
    } = sim.traffic;
    // Replay the full-load driver's draw only at the fork. WASM still
    // checks receiving space and selects the route.
    const turn = kernel.turn;
    t.mock.method(kernel, 'turn', function (driver, exits, fits, draw) {
      if (driver === car && driver.edge === edges[42]) draw = 0.3943835033569485;
      return turn.call(this, driver, exits, fits, draw);
    });
    let entered = false;
    for (let i = 1; i <= 13 * hz; i++) {
      const { x, y, heading } = car.body;
      const { v, edge } = car;
      sim.update(1 / hz, state, 1, noon);
      if (!entered && (edge !== edges[42] || car.edge === edge)) continue;
      assert.ok(car.edge === edges[11] && car.forward);
      const dx = car.body.x - x,
        dy = car.body.y - y;
      assert.ok(Math.abs(Math.hypot(dx, dy) * hz - car.v) < 0.01, 'physical speed at tick ' + i);
      assert.ok(dx * Math.cos(heading) + dy * Math.sin(heading) > 0);
      assert.ok(Math.abs(v - car.v) * hz < 6.05);
      assert.ok(Math.abs(car.heading - heading) * hz * car.v < 6.7);
      checkTyres(car, ground, i);
      for (const other of sim.vehicles)
        if (other !== car.body)
          assert.ok(!vehicleContact(car.body.x, car.body.y, car.heading, other, car.body));
      if (!entered) assert.ok(car.s < 0);
      entered = true;
      if (!car.bend && car.s >= 19) return;
    }
    assert.fail('did not reach the westbound lane');
  });

  test('the opposite boulevard lane enters Leopardi continuously at ' + hz + ' Hz', (t) => {
    const cars = replay(t, 1);
    const car = cars[40];
    const {
      graph: { edges },
      ground,
    } = sim.traffic;
    assert.ok(car.edge === edges[115] && car.forward);
    let distance = 0;
    for (let i = 1; i <= 8 * hz; i++) {
      const { x, y, heading } = car.body;
      const speed = car.v;
      sim.update(1 / hz, state, 1, noon);
      const step = Math.hypot(car.body.x - x, car.body.y - y);
      assert.ok(Math.abs(step * hz - car.v) < 0.01, 'physical speed at tick ' + i);
      assert.ok(Math.abs(speed - car.v) * hz < 6.05);
      assert.ok(Math.abs(car.heading - heading) * hz * car.v < 6.7);
      if (car.edge === edges[16]) {
        assert.ok(!car.forward);
        if (car.bend) {
          checkTyres(car, ground, i);
          distance += step;
        }
      }
      for (const other of sim.traffic.cars)
        if (other !== car)
          assert.ok(!vehicleContact(car.body.x, car.body.y, car.heading, other.body, car.body));
      if (car.edge === edges[15]) break;
    }
    assert.ok(distance > 10 && distance < 11);
    assert.ok(car.edge === edges[15] && !car.forward);
  });

  test('Leopardi returns along the opposite lane without teleporting at ' + hz + ' Hz', (t) => {
    const cars = replay(t, 1);
    const car = cars[36];
    const { edges } = sim.traffic.graph;
    // The preceding car now takes time to clear the exit. Replay the
    // original random draw for this one decision, leaving the actual
    // route selection, lane availability and speed to WASM.
    const { kernel, ground } = sim.traffic;
    const turn = kernel.turn;
    t.mock.method(kernel, 'turn', function (c, options, fits, draw) {
      return turn.call(this, c, options, fits, c === car && c.edge === edges[17] ? 0.7387682213447988 : draw);
    });
    for (let i = 0; i < 170; i++) sim.update(1 / 30, state, 1, noon);
    assert.ok(car.edge === edges[17]);
    // The 115 approach now spends real time in the junction. Car 53
    // arrives before 40 clears it. Bound the extra queue separately
    // and keep the original 17 s driving window for the turnaround.
    for (let i = 0; i < 10 * hz && cars[53].edge !== edges[15]; i++) {
      sim.update(1 / hz, state, 1, noon);
      assert.ok(car.edge === edges[17] && car.v < 0.01);
    }
    assert.ok(cars[53].edge === edges[15]);
    const joins = new Set();
    let turns = 0,
      arc = 0;
    for (let i = 1; i <= 17 * hz; i++) {
      const { x, y, heading } = car.body;
      const { forward, edge } = car;
      sim.update(1 / hz, state, 1, noon);
      if (edge === edges[16] && car.edge === edge && forward !== car.forward) turns++;
      const step = Math.hypot(car.body.x - x, car.body.y - y);
      const yaw = Math.abs(car.heading - heading) * hz;
      assert.ok(Math.abs(step * hz - car.v) < 0.01, 'physical speed at tick ' + i);
      assert.ok(yaw * car.v < 6.7, 'lateral acceleration at tick ' + i);
      if (car.bend?.radius) {
        arc += step;
        assert.ok(yaw < 1.1);
        assert.ok(ground.roadAt(car.body.x, car.body.y) != null);
      }
      if (car.bend?.before) {
        joins.add(edges.indexOf(car.edge));
        checkTyres(car, ground, i);
      }
      if (car.edge === edges[15] && !car.bend && car.s > 1) break;
    }
    assert.deepEqual([...joins], [16, 15]);
    assert.equal(turns, 1);
    assert.ok(Math.abs(arc - Math.PI * edges[16].lane) < 0.3);
    assert.ok(car.edge === edges[15] && !car.forward);
    assert.equal(sim.traffic.cars.length, 60);
  });

  test('Rivera to Solano follows the physical speed through braking and release at ' + hz + ' Hz', (t) => {
    const cars = replay(t, 1);
    assert.equal(cars.length, 60);
    const car = cars[7];
    const { edges } = sim.traffic.graph;
    assert.equal(car.edge, edges[73]);
    let previous,
      speed,
      stopped = false;
    for (let i = 1; i <= 16 * hz; i++) {
      sim.update(1 / hz, state, 1, noon);
      const { x, y, heading } = car.body;
      if (previous) {
        const measured = Math.hypot(x - previous.x, y - previous.y) * hz;
        const delta = heading - previous.heading;
        assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) * hz < 3, 'yaw at tick ' + i);
        assert.ok(Math.abs(measured - car.v) < 0.05, 'speed at tick ' + i);
        // Maximum WASM deceleration is 6 m/s². Allow for numerical
        // integration of distance along the curve.
        if (speed !== undefined)
          assert.ok(Math.abs(measured - speed) * hz < 6.05, 'acceleration at tick ' + i);
        speed = measured;
      }
      if (hz === 30 && i === 125) assert.equal(car.edge, edges[75]);
      if (car.edge === edges[75] && car.v === 0) stopped = true;
      previous = { x, y, heading };
    }
    assert.ok(stopped && car.s > 10 && car.edge === edges[75] && car.v > 1);
  });
}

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
  // Still require release by 10 s. Allow the extra 10.3 m of physical
  // exit travel before demanding the queued car finish its own approach.
  for (let i = 0; i <= 360; i++) {
    traffic.update(i ? 1 / 30 : 0, sim.clock + i / 30);
    const b = link.body;
    assert.ok(!vehicleContact(b.x, b.y, b.heading, waiting.body, b));
    if (link.edge === edges[16] || (link.edge === edges[15] && link.s < 6)) assert.equal(waiting.v, 0);
    if (i === 300) assert.ok(link.edge !== edges[16] && waiting.v > 0);
  }
  assert.notEqual(link.edge, edges[16]);
  assert.notEqual(waiting.edge, edges[115]);
});

test('a car resting on the Rivera stop line does not launch on late amber', (t) => {
  const cars = replay(t, 1);
  const car = cars[37];
  const traffic = sim.traffic;
  const edge = traffic.graph.edges[10];
  const gate = traffic.gates.get(edge)[1];
  const s = edge.length - (gate.line + car.body.half) + 1e-12;
  const amber = 46 - gate.finish.offset + 20.9;
  assert.equal(traffic.lights.stateAt(gate.end.x, gate.end.y, [gate.dx, gate.dy], amber), 'yellow');
  Object.assign(car, { edge, forward: true, s, v: 0, heading: null, yellowStop: false });
  traffic.cars = [car];
  t.after(() => {
    traffic.cars = cars;
  });
  traffic.update(1 / 30, amber);
  assert.equal(car.v, 0);
  traffic.update(1 / 30, amber + 1);
  assert.equal(car.v, 0);
  traffic.update(1 / 30, amber + 26);
  assert.ok(car.v > 0);
});

for (const hz of [30, 60, 120]) {
  test('both Asturias approaches clear the Mahoma queues at full load at ' + hz + ' Hz', (t) => {
    const cars = replay(t, 3);
    assert.equal(cars.length, 150);
    const { edges } = sim.traffic.graph;
    const pairs = [
      [71, 121, 67, 63],
      [131, 33, 49, 65],
    ];
    const cleared = new Set();
    for (let i = 0; i < 15 * hz; i++) {
      sim.update(1 / hz, state, 3, noon);
      for (const [id, other, from, spur] of pairs) {
        const car = cars[id],
          waiting = cars[other];
        if (!i) assert.ok(car.edge === edges[from] && waiting.edge === edges[spur]);
        const b = car.body;
        assert.ok(!vehicleContact(b.x, b.y, b.heading, waiting.body, b));
        if (car.edge === edges[62]) cleared.add(id);
      }
    }
    assert.equal(cleared.size, pairs.length);
  });
}
