import test from 'node:test';
import assert from 'node:assert/strict';
import { drive, sim } from './s19-budget-scene.mjs';
import { routeKeys } from '../src/babylon/stress.js';

const noon = { hour: 12 };
function reset() {
  drive.reset();
  sim.reset();
  sim.update(0, drive.state(), 1, noon);
}

function busState(bus) {
  const { body, s, v, boarding, wait, served } = bus;
  return { x: body.x, y: body.y, s, v, boarding, wait, served };
}

for (const hz of [30, 60]) {
  test('reset restores both Rivera bus stops at ' + hz + ' Hz', (t) => {
    let seed = 71;
    t.mock.method(Math, 'random', () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    reset();
    const electric = sim.traffic.cars.find((car) => car.bus && car.model === 'electric');
    const diesel = sim.traffic.cars.find((car) => car.bus && car.model === 'diesel');
    const start = busState(electric);
    const stop = busState(diesel);
    assert.equal(electric.boarding, undefined);
    assert.ok(electric.v > 0);
    assert.ok(Number.isFinite(diesel.boarding) && diesel.served && diesel.wait === 6);

    // Reach the approach with its own boarding point, then press R before arrival.
    function step(i) {
      drive.step(1 / hz, routeKeys(i));
      sim.update(1 / hz, drive.state(), 1, noon);
    }
    for (let i = 0; i < 18 * hz; i++) step(i);
    assert.equal(electric.boarding, stop.boarding);
    assert.ok(electric.s < electric.boarding && !electric.served);
    assert.ok(diesel.wait <= 0);

    for (let i = 0; i < 2; i++) {
      reset();
      assert.deepEqual(busState(electric), start);
      assert.deepEqual(busState(diesel), stop);
      step(0);
      assert.ok(electric.s > start.s && electric.wait === 0);
      assert.equal(diesel.wait, 6 - 1 / hz);
    }
    // The electric bus still serves the real stop on the next leg.
    for (let i = 1; i < 40 * hz && !electric.served; i++) step(i);
    assert.equal(electric.boarding, stop.boarding);
    assert.ok(electric.served && Math.abs(electric.s - stop.boarding) < 0.12);
    assert.equal(electric.v, 0);
    assert.equal(electric.wait, 6 - 1 / hz);
  });
}
