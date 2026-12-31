import test from 'node:test';
import assert from 'node:assert/strict';
import { drive, sim } from './s19-budget-scene.mjs';

// Traffic writes the proposed body before the fleet accepts or rolls it back.
function propose(car, x, y) {
  Object.assign(car.body, { x, y, heading: 0 });
  car.fleet.setPose(car.slot, x, y, 0, 0, null, 0, 0, 0, 0);
  return car.body.x;
}

test('a committed car owns its new location and a rejected one keeps its old location', () => {
  sim.reset();
  sim.update(0, drive.state(), 1, { hour: 12 });
  const { traffic } = sim;
  const [first, second, third] = traffic.cars.filter((c) => !c.bus);
  const { x, y } = second.previous;
  assert.equal(propose(first, 1000, 1000), 1000);
  assert.equal(propose(second, 1000, 1000), x);
  assert.equal(propose(third, x, y), third.previous.x);
  assert.notEqual(third.previous.x, x);
});

test('a bus moved outside the fleet remains a live obstacle after reordering and resizing', () => {
  const { traffic } = sim;
  for (const level of [1, 3, 2]) {
    sim.reset();
    sim.update(0, drive.state(), level, { hour: 12 });
    const active = traffic.cars;
    const bus = active.find((c) => c.bus);
    assert.ok(bus);
    try {
      traffic.cars = active.slice().reverse();
      traffic.update(0, sim.clock);
      const car = traffic.cars.find((c) => !c.bus);
      Object.assign(bus.body, { x: 1000, y: 1000, heading: 0 });
      // The exact 6 m boundary must reach the rectangle check.
      assert.equal(propose(car, 1006, 1000), car.previous.x);
      assert.equal(propose(car, 1006.0000001, 1000), 1006.0000001);
    } finally {
      traffic.cars = active;
    }
  }
});
