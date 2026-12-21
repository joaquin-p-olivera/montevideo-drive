import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCarModel } from '../src/carmodels.js';
import { findLeaders, followingLimit } from '../src/following.mjs';
import { Traffic } from '../src/traffic.js';
import { playerAhead } from '../src/vehicle-contact.mjs';

const flat = { heightAt: () => 1 };
const sedan = buildCarModel('sedan');

function road(
  count = 2,
  pts = [
    [0, 0, 1],
    [200, 0, 1],
  ]
) {
  const sim = new Traffic(
    [{ pts, width: 7, major: true, direction: 'both', lane: 2 }],
    { sedan },
    null,
    count,
    flat
  );
  sim.cars.forEach((car, i) => Object.assign(car, { s: 10 + 22 * i, v: 11, forward: true }));
  sim.attachPlayer({ mesh: { visible: false }, pos: { x: 66, y: -2 }, heading: 0, v: 0 });
  return sim;
}

test('nearest leader respects route direction and stable fleet order, including ties', () => {
  const cars = [0, 3, 2, 4, 4, 12].map((s, i) => ({ edge: i === 1 ? 2 : 1, forward: i !== 2, s }));
  const out = new Int32Array(cars.length);
  assert.equal(findLeaders(cars, out), out);
  assert.deepEqual([...out], [3, -1, -1, 5, 5, -1]);
});

test('braking limit depends on bumper gap and closing speed', () => {
  assert.equal(followingLimit(1, 0), 0);
  assert.ok(followingLimit(12, 0) < followingLimit(20, 0));
  assert.ok(followingLimit(12, 0) < followingLimit(12, 10));
  assert.equal(followingLimit(12, -5), followingLimit(12, 0));
});

test('a queue brakes progressively for the player and restarts at different frame rates', () => {
  for (const fps of [15, 30, 60]) {
    const sim = road();
    const [rear, front] = sim.cars;
    sim.player.mesh.visible = true;
    let peakBrake = 0,
      finalBrake = 0;
    for (let i = 0; i < 10 * fps; i++) {
      const v = front.v;
      sim.update(1 / fps, i / fps);
      assert.ok(front.s - rear.s - front.body.half - rear.body.half > 1.3);
      const braking = (v - front.v) * fps;
      if (v > 5) peakBrake = Math.max(peakBrake, braking);
      if (v > 0.5 && v < 1) finalBrake = Math.max(finalBrake, braking);
    }
    assert.ok(peakBrake > finalBrake && finalBrake > 0 && peakBrake <= 3.3);
    assert.equal(front.v, 0);
    assert.equal(rear.v, 0);
    const gap = playerAhead(front.body, sim.player).gap;
    assert.ok(gap > 1.3 && gap < 1.6);
    sim.player.mesh.visible = false;
    for (let i = 0; i < 3 * fps; i++) sim.update(1 / fps, 10 + i / fps);
    assert.ok(front.v > rear.v && rear.v > 2);
  }
});

test('decisions use one snapshot, independent of update order', () => {
  const a = road(),
    b = road();
  b.cars.reverse();
  for (const sim of [a, b]) {
    sim.player.mesh.visible = true;
    for (let i = 0; i < 150; i++) sim.update(1 / 30, i / 30);
  }
  const state = (car) => [car.s, car.v];
  assert.deepEqual(a.cars.map(state), b.cars.reverse().map(state));
});

test('a player in another lane does not brake the queue and signed speed is projected', () => {
  const sim = road(1);
  const body = sim.cars[0].body;
  sim.player.pos.y = 2;
  assert.equal(playerAhead(body, sim.player), null);
  sim.player.pos.y = -2;
  sim.player.v = 9;
  sim.player.heading = Math.PI;
  assert.equal(playerAhead(body, sim.player).speed, -9);
  sim.player.heading = 0;
  assert.equal(playerAhead(body, sim.player).speed, 9);
});

test('lane centre remains continuous where the road tangent changes', () => {
  const sim = road(1, [
    [0, 0, 1],
    [11, 0, 1],
    [140, 60, 1],
  ]);
  const car = sim.cars[0];
  for (let i = 0; i < 16; i++) {
    const { x, y } = car.body;
    sim.update(1 / 60, i / 60);
    assert.ok(Math.hypot(car.body.x - x, car.body.y - y) < 0.3);
  }
});

test('traffic waits for a walker while the unattended car stays parked', () => {
  const sim = road(1);
  sim.player.mesh.visible = true;
  sim.player.parked = true;
  const [car] = sim.cars;
  sim.walker = {
    pos: { x: 35, y: -2 },
    heading: 0,
    vehicleShape: { half: 0.31, width: 0.31, radius: 0.44 },
  };
  for (let i = 0; i < 300; i++) sim.update(1 / 30, i / 30);
  assert.equal(car.v, 0);
  assert.ok(playerAhead(car.body, sim.walker).gap > 1.3);
  sim.walker.pos.y = 8;
  for (let i = 300; i < 600; i++) sim.update(1 / 30, i / 30);
  assert.ok(car.s > 55);
  assert.equal(car.v, 0);
  assert.equal(sim.player.v, 0);
  assert.ok(playerAhead(car.body, sim.player).gap > 1.3);
});
