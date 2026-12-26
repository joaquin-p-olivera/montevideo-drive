import test from 'node:test';
import assert from 'node:assert/strict';
import { Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';

const models = { sedan: buildCarModel('sedan') };
const street = (x, y, u, v) => ({
  pts: [
    [x, y, 0],
    [u, v, 0],
  ],
  direction: 'both',
  width: 8,
});
const ground = { heightAt: () => 0 };

test('nearby unsignalled endpoints serialize traffic without adding turns between streets', () => {
  const sim = new Traffic([street(-90, 0, 0, 0), street(3, -90, 3, 3)], models, null, 2, ground);
  const [first, second] = sim.cars;
  const [a, b] = sim.graph.edges;
  const approach = (car, edge) =>
    Object.assign(car, { edge, forward: true, s: edge.length - sim.gates.get(edge)[1].line - 2.3, v: 0 });
  approach(first, a);
  approach(second, b);
  const ga = sim.gates.get(a)[1],
    gb = sim.gates.get(b)[1];
  assert.notEqual(ga.end, gb.end);
  assert.equal(ga.finish, gb.finish);
  sim.update(0.1, 0);
  assert.equal(sim.cars.filter((c) => c.v > 0).length, 1);
  for (let i = 1; i < 110; i++) sim.update(0.1, i / 10);
  assert.equal(first.edge, a);
  assert.equal(second.edge, b);
  assert.ok(!first.forward && !second.forward);
});

test('short links clear the paired crossing without extending its lock down the block', () => {
  const sim = new Traffic(
    [street(-90, 0, 0, 0), street(0, 0, 16, 0), street(16, 0, 31, 0), street(31, 0, 110, 0)],
    models,
    null,
    1,
    ground
  );
  const [entry, link, next] = sim.graph.edges;
  const lock = sim.gates.get(entry)[1].finish;
  assert.equal(sim.gates.get(link)[1].finish, lock);
  assert.notEqual(sim.gates.get(next)[1].finish, lock);
  const [car] = sim.cars;
  Object.assign(car, { edge: entry, forward: true, s: 70, v: 7 });
  for (let i = 0; i < 100; i++) sim.update(0.1, i / 10);
  assert.equal(car.edge, sim.graph.edges[3]);
});

test('a nearby uncontrolled node cannot acquire a signal or bypass a red light', () => {
  const group = { heads: [] };
  const lights = { groupAt: (x, y) => (x === 0 && y === 0 ? group : null), stateAt: () => 'red' };
  const sim = new Traffic([street(-90, 0, 0, 0), street(3, -90, 3, 3)], models, lights, 1, ground);
  const [a, b] = sim.graph.edges;
  assert.equal(sim.gates.get(a)[1].finish, group);
  assert.notEqual(sim.gates.get(b)[1].finish, group);
  const [car] = sim.cars;
  Object.assign(car, { edge: a, forward: true, s: 70, v: 7 });
  for (let i = 0; i < 100; i++) sim.update(0.1, i / 10);
  assert.equal(car.v, 0);
  assert.ok(car.s < a.length - 7);
});

test('a short uncontrolled cul-de-sac keeps its legal turnaround instead of recycling a car', () => {
  const sim = new Traffic([street(-90, 0, 0, 0), street(0, 0, 14, 0)], models, null, 1, ground);
  const [car] = sim.cars;
  const [, short] = sim.graph.edges;
  Object.assign(car, { edge: short, forward: true, s: short.length });
  sim.nextEdge(car);
  assert.equal(car.edge, short);
  assert.equal(car.forward, false);
  assert.equal(car.s, 0);
});
