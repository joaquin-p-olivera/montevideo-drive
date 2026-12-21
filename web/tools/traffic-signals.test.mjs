import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Traffic, TrafficLights } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';
import { allowsTravel } from '../src/street-rules.js';

const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const ground = { heightAt: () => 0 };
const models = { sedan: buildCarModel('sedan') };
const lights = new TrafficLights(props.lights, { road_pos: [] }, ground);

function atGate(sim, car, route, gap, speed) {
  const { edge, forward } = route;
  const gate = sim.gates.get(edge)[+forward];
  Object.assign(car, { edge, forward, v: speed, s: edge.length - gate.line - 2.3 - gap });
  return gate;
}

function realApproach(sim, group, street, from) {
  return sim.graph.routes.find(({ edge, forward }) => {
    const gate = sim.gates.get(edge)[+forward];
    return (
      gate.finish === lights.groups.get(group) &&
      edge.rules.name === street &&
      (!from || gate.from.id === from)
    );
  });
}

test('both Solano lanes see red at Rivera despite the final bend, stay right and restart on green', () => {
  for (const from of ['-11,39', '-55,98']) {
    const sim = new Traffic(props.network, models, lights, 1, ground);
    const car = sim.cars[0];
    const route = realApproach(sim, 34, 'AV MCAL FRANCISCO SOLANO LOPEZ', from);
    const gate = atGate(sim, car, route, 18, 11);
    const t = 46 - gate.finish.offset;
    sim.attachPlayer({ mesh: { visible: false } });
    for (let i = 0; i < 5 * 30; i++) sim.update(1 / 30, t + i / 30);
    assert.equal(car.v, 0);
    assert.ok(Math.abs(route.edge.length - car.s - gate.line - car.body.half) < 0.001);
    const right = (car.body.x - gate.end.x) * gate.dy - (car.body.y - gate.end.y) * gate.dx;
    assert.ok(right > 0.5, 'stays in the right-hand approach lane');
    for (let i = 0; i < 6 * 30; i++) {
      sim.update(1 / 30, t + 23 + i / 30);
      assert.notEqual(allowsTravel(car.edge.rules, car.forward), false);
    }
    assert.notEqual(car.edge, route.edge);
  }
});

test('Rivera and Asturias do not enter together, even when the light changes during a turn', () => {
  const sim = new Traffic(props.network, models, lights, 2, ground);
  const [through, cross] = sim.cars;
  const rivera = realApproach(sim, 132, 'AV GRAL RIVERA');
  const asturias = realApproach(sim, 132, 'ASTURIAS');
  const gate = atGate(sim, through, rivera, 0.2, 3);
  atGate(sim, cross, asturias, 0, 0);
  const t = 46 - gate.finish.offset;
  sim.update(0.1, t + 17.9);
  const line = cross.s;
  sim.update(0.1, t + 23);
  assert.ok(through.v > 3);
  assert.equal(cross.s, line);
  for (let i = 1; i < 8 * 30; i++) sim.update(1 / 30, t + 23 + i / 30);
  assert.notEqual(cross.edge, asturias.edge);
});

test('amber permits only vehicles too close to stop, red never admits an approach', () => {
  for (const [local, gap, advance] of [
    [18, 2, true],
    [18, 14, false],
    [21, 2, false],
    [22, 0, false],
  ]) {
    const sim = new Traffic(props.network, models, lights, 1, ground);
    const car = sim.cars[0];
    const route = realApproach(sim, 132, 'AV GRAL RIVERA');
    const gate = atGate(sim, car, route, gap, 10);
    const line = car.s + gap;
    for (let i = 0; i < 30; i++) sim.update(0.1, 46 - gate.finish.offset + local + i / 10);
    assert.equal(car.edge !== route.edge || car.s > line + 0.001, advance);
    if (!advance) assert.equal(car.v, 0);
  }
});

test('both midblock signals leave a complete pedestrian window, Rivera traffic stops for it', () => {
  for (const group of [1000, 1002]) {
    const g = lights.groups.get(group);
    const { heading } = g.heads[0];
    const across = [-Math.sin(heading), Math.cos(heading)];
    const t = 46 - g.offset;
    assert.equal(lights.canCross(g.x, g.y, across, t, 15), false);
    assert.equal(lights.canCross(g.x, g.y, across, t + 23, 15), true);
    assert.equal(lights.canCross(g.x, g.y, across, t + 27, 15), false);
  }
  assert.equal(lights.canCross(900, 900, [1, 0], 0, 10), null);
  const sim = new Traffic(props.network, models, lights, 1, ground);
  const car = sim.cars[0];
  const route = realApproach(sim, 1002, 'AV GRAL RIVERA');
  const gate = atGate(sim, car, route, 18, 10);
  for (let i = 0; i < 150; i++) sim.update(1 / 30, 46 - gate.finish.offset + 23 + i / 30);
  assert.equal(car.v, 0);
  assert.ok(route.edge.length - car.s > 5);
});

test('equal streets yield to the right, main streets take priority, independent of array order', () => {
  for (const major of [false, true])
    for (const reverse of [false, true]) {
      const network = [
        [-90, 0],
        [0, -90],
        [90, 0],
        [0, 90],
      ].map(([x, y], i) => ({
        pts: [
          [x, y, 0],
          [0, 0, 0],
        ],
        width: 8,
        direction: 'both',
        major: major && i === 0,
      }));
      const sim = new Traffic(network, models, null, 2, ground);
      const [east, north] = sim.cars;
      const approaches = sim.graph.routes.filter((r) => r.forward);
      atGate(sim, east, approaches[0], 0, 0);
      atGate(sim, north, approaches[1], 0, 0);
      if (reverse) sim.cars.reverse();
      sim.update(0.1, 0);
      assert.equal(east.v > 0, major);
      assert.equal(north.v > 0, !major);
      for (let i = 1; i < 12 * 30; i++) sim.update(1 / 30, i / 30);
      assert.notEqual(east.edge, approaches[0].edge);
      assert.notEqual(north.edge, approaches[1].edge);
    }
});

test('a terminal median link on the Rambla cannot reserve the crossing forever', () => {
  const sim = new Traffic(props.network, models, lights, 2, ground);
  const [exiting, waiting] = sim.cars;
  const route = sim.graph.routes.find(({ edge, forward }) => {
    const gate = sim.gates.get(edge)[+forward];
    return gate.start === lights.groups.get(86) && gate.finish === gate.start && gate.end.out.length === 1;
  });
  const approach = realApproach(sim, 86, 'AV MCAL FRANCISCO SOLANO LOPEZ');
  Object.assign(exiting, route, { s: 0, v: 9 });
  const gate = atGate(sim, waiting, approach, 0, 0);
  const t = 46 - gate.finish.offset + 23;
  const eye = { x: 80, z: 42 };
  sim.update(0.1, t, eye);
  assert.equal(waiting.v, 0);
  for (let i = 1; i < 30; i++) sim.update(0.1, t + i / 10, eye);
  assert.notEqual(exiting.edge, route.edge);
  assert.notEqual(allowsTravel(exiting.edge.rules, exiting.forward), false);
  assert.ok(waiting.v > 0);
});
