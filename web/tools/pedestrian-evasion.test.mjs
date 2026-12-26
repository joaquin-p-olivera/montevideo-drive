import test from 'node:test';
import assert from 'node:assert/strict';
import { Pedestrians } from '../src/pedestrians.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { gaitDistance } from '../src/walk-cycle.mjs';
import { honk, resetReactions } from '../src/babylon/pedestrian-reactions.mjs';

const camera = { position: { x: 0, y: 0, z: 0 } };
function fixture(start = 9.6, count = 1) {
  const car = { body: vehicleBody(10, 12, -Math.PI / 2), v: 8 };
  const traffic = { cars: [car] };
  const crowd = new Pedestrians([Array.from({ length: 41 }, (_, i) => [i / 2, 0, 0])], count, traffic);
  const [p, b] = crowd.people;
  Object.assign(p, { s: start, side: 0, speed: 1.25, dir: 1 });
  const step = (dt = 1 / 30) => crowd.update(dt, 0, camera, () => false);
  return { p, b, crowd, traffic, car, step };
}

test('retreat crosses straight elevation samples, waits and resumes without reversing the route', () => {
  for (const fps of [20, 30, 60]) {
    const { p, step, car } = fixture();
    for (let frame = 0; frame < fps; frame++) {
      step(1 / fps);
      car.body.y -= 8 / fps;
    }
    assert.ok(p.s < 8.6 && p.s > 8.1 && p.pause > 0);
    assert.ok(gaitDistance(p) < -1 && p.travel > 1);
    assert.equal(p.dir, 1);
    const start = p.s;
    for (let i = 0; i < fps * 2; i++) {
      step(1 / fps);
      car.body.y -= 8 / fps;
    }
    assert.ok(p.s > start + 1 && !p.escape);
  }
});

test('fast forward escape blends into running and keeps a visible or hidden pair together', () => {
  const { p, b, step, crowd } = fixture(10.3, 2);
  Object.assign(p, { side: -0.42, pair: 1 });
  Object.assign(b, { s: p.s, side: 0.42, dir: 1, pair: -1 });
  for (let i = 0; i < 7; i++) step();
  assert.ok(p.s > 10.9 && p.run > 0.99);
  assert.equal(p.s, b.s);
  assert.equal(b.travel, p.travel);
  assert.equal(b.run, p.run);
  const pos = p.s;
  crowd.update(0, 0, camera);
  assert.equal(pos, p.s);
});

test('no escape across a red light, into a vehicle, around a corner or through a neighbour', () => {
  for (const block of ['light', 'second', 'turn', 'person']) {
    const { p, b, traffic, step } = fixture(9.6, 2);
    Object.assign(b, { s: block === 'person' ? 8.6 : 17, side: 0, dir: 1 });
    if (block === 'light') {
      Object.assign(p.path, { dir: [1, 0], start: 18, end: 26 });
      traffic.lights = { canCross: () => false };
    }
    if (block === 'second') traffic.cars.push({ body: vehicleBody(7.5, 0, Math.PI / 2), v: 0 });
    if (block === 'turn') p.path.pts[17] = [9, 0.5, 0];
    step();
    assert.equal(p.escape, null, block);
    assert.ok(p.s >= 9.6);
  }
});

test('stationary horn is local and single use, pause discards it and reversing works', () => {
  const { p, step, traffic } = fixture();
  traffic.cars = [];
  const player = (traffic.player = {
    pos: { x: 10, y: 3 },
    heading: -Math.PI / 2,
    v: 0,
    mesh: { visible: true },
    vehicleShape: vehicleBody(0, 0, 0),
  });
  p.pause = 2;
  honk(traffic);
  resetReactions(traffic);
  step();
  assert.equal(p.travel, 0);
  honk(traffic);
  step();
  assert.ok(p.escape.back);
  assert.equal(traffic.pedestrianHorn, false);
  const other = fixture();
  other.traffic.cars = [];
  other.traffic.player = { ...player, pos: { x: 10, y: 11 }, heading: Math.PI / 2, v: -7 };
  other.step();
  assert.ok(other.p.escape.back);
});

test('slow approaches outside the lane yield and receding cars do not trigger escape', () => {
  const { p, car, step } = fixture(8);
  car.v = 2;
  car.body.y = 5;
  step();
  assert.equal(p.travel, 0);
  car.v = -8;
  step();
  assert.ok(p.s > 8 && !p.escape);
});
