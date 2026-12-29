import test from 'node:test';
import assert from 'node:assert/strict';
import { Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';
import { canClear, queueSnapshot } from '../src/queue-control.mjs';

const models = { sedan: buildCarModel('sedan') };
const street = (x, y) => ({
  pts: [
    [x, y, 0],
    [0, 0, 0],
  ],
  direction: 'both',
  width: 8,
});
function junction(side = false) {
  const network = [street(-90, 0), street(90, 0)];
  if (side) network.push(street(0, 90));
  const sim = new Traffic(network, models, { stateAt: () => 'green' }, 2, { heightAt: () => 0 });
  const [incoming, queue] = sim.cars;
  const [entry, exit, alternative] = sim.graph.edges;
  Object.assign(incoming, { edge: entry, forward: true, s: 63, v: 9 });
  Object.assign(queue, { edge: exit, forward: false, s: 11, v: 0 });
  // A stable, stopped tail of a downstream queue. Its rear is beyond
  // the crossing lock, yet an additional sedan would straddle the box.
  exit.speed = 0;
  sim.attachPlayer({ mesh: { visible: false } });
  return { sim, incoming, queue, entry, exit, alternative };
}

test('a green signal does not admit a car into a full exit, and departure resumes after the tail clears', () => {
  for (const hz of [15, 30, 60]) {
    const { sim, incoming, entry, exit } = junction();
    if (hz === 30) sim.cars.reverse();
    const line = entry.length - sim.gates.get(entry)[1].line - incoming.body.half;
    for (let k = 0; k < 6 * hz; k++) {
      sim.update(1 / hz, k / hz);
      assert.ok(incoming.s <= line + 1e-6);
    }
    assert.ok(Math.abs(incoming.v) < 1e-6);
    assert.ok(Math.abs(incoming.s - line) < 1e-5);
    exit.speed = 9;
    for (let k = 0; k < 6 * hz; k++) sim.update(1 / hz, 6 + k / hz);
    assert.ok(incoming.edge === exit);
    assert.equal(incoming.forward, false);
    assert.ok(incoming.s > 6 + incoming.body.half);
  }
});

test('turn selection excludes a backed-up lane while allowing a free turn', () => {
  const { sim, incoming, alternative } = junction(true);
  sim.rnd = () => 0;
  for (let k = 0; k < 5 * 30; k++) sim.update(1 / 30, k / 30);
  assert.ok(incoming.edge === alternative);
  assert.equal(incoming.forward, false);
});

test('fixed-route buses need their own exit, full length and a fresh queue snapshot', () => {
  const { sim, incoming, queue, entry, exit } = junction(true);
  const bus = {
    edge: entry,
    bus: true,
    path: [
      { edge: entry, forward: true },
      { edge: exit, forward: false },
    ],
  };
  queue.s = 18;
  const fits = queueSnapshot(sim.cars, sim.gates, sim.kernel.fits);
  assert.equal(fits(incoming, bus.path[1]), true);
  assert.equal(canClear(bus, entry.b, fits), false);
  queue.s = 28;
  assert.equal(canClear(bus, entry.b, fits), false);
  assert.equal(canClear(bus, entry.b, queueSnapshot(sim.cars, sim.gates, sim.kernel.fits)), true);
  queue.s = 11;
  queue.forward = true;
  assert.equal(canClear(bus, entry.b, queueSnapshot(sim.cars, sim.gates, sim.kernel.fits)), true);
});
