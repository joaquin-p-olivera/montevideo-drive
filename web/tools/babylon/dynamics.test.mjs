import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../../src/babylon/drive.js';
import { advanceCar, carProfile } from '../../src/car-speed.mjs';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { deflect } from '../../src/impact-response.mjs';
import { CornerSuspension } from '../../src/corner-suspension.mjs';
import { panorama } from '../../src/babylon/car-panorama.js';

const dt = 1 / 60;
const flat = { heightAt: () => 10, roadAt: () => 10, roofAt: () => 0 };
function crash(model, offset, heading = 0, type = 'hatch', driver = { v: 0 }, hz = 60) {
  const d = createDrive({ size: [3000, 3000] }, flat, { model, x: 0, y: 0, heading: 0 }, true);
  d.setVehicles([vehicleBody(8, offset, heading, type, driver)]);
  d.car.v = 12.5;
  for (let i = 0; i < hz; i++) {
    d.step(1 / hz, new Set());
    const state = d.state();
    if (state.collided) return { driver, state, d };
  }
  assert.fail('Expected a bumper contact');
}
for (const model of ['gt', 'taxi']) {
  test(model + ' transfers momentum and turns away from the point of impact', () => {
    const straight = crash(model, 0),
      left = crash(model, 1),
      right = crash(model, -1);
    assert.ok(straight.driver.v > 0 && straight.state.speed < 12);
    assert.equal(straight.state.spin, 0);
    assert.ok(left.state.spin > 0 && left.state.spin === -right.state.spin);
    assert.ok(left.driver.deflection.omega > 0 && left.state.impact > 0);
    assert.ok(crash(model, 0, 0, 'pickup').state.speed < straight.state.speed);
    const parked = crash(model, 0, 0, 'hatch', null);
    assert.equal(parked.state.speed, 0);
    assert.equal(parked.state.spin, 0);
    assert.equal(crash(model, 0, 0, 'bus', { v: 0, bus: true }).driver.v, 0);
    left.d.reset();
    assert.equal(left.d.state().spin, 0);
    assert.equal(left.d.state().impact, 0);
  });
  test(model + ' side impact displaces the traffic body before it returns to lane', () => {
    const { driver } = crash(model, 0.42, Math.PI / 2);
    const pose = () => ({ x: 8, y: 0.42, heading: Math.PI / 2 });
    const next = pose();
    deflect(driver, next, dt, flat);
    assert.ok(next.x > 8 && next.heading !== Math.PI / 2);
    for (let i = 0; i < 600; i++) deflect(driver, pose(), dt, flat);
    assert.equal(driver.deflection, null);
  });
  test(model + ' has the same first contact at 30 and 120 Hz', () => {
    const hit = (hz) => crash(model, 0.93, 0, 'hatch', { v: 0 }, hz).driver.v;
    assert.equal(hit(30), hit(120));
  });
}

test('a kerb loads one corner, with different rebound on the two cars', () => {
  function bump(sport) {
    const s = new CornerSuspension([1.3, 0.75], sport);
    const car = { v: 6, pitch: 0, load: { patches: [0, 0, 0, 0] } };
    s.step(dt, car);
    car.load.patches[0] = 0.14;
    s.step(dt, car);
    assert.ok(s.roll < 0 && s.pitch < 0 && car.v < 6 && s.shock > 0);
    assert.equal(s.hubs[1].stroke, 0);
    for (let i = 0; i < 8; i++) s.step(dt, car);
    const bounce = s.lift;
    for (let i = 0; i < 120; i++) s.step(dt, car);
    assert.ok(Math.abs(s.lift) < 0.00001);
    return bounce;
  }
  assert.notEqual(bump(true), bump(false));
});

test('a drop removes propulsion and braking until the wheels land', () => {
  const s = new CornerSuspension([1.3, 0.75], true);
  const car = { v: 9, pitch: 0, load: { patches: [0, 0, 0, 0] } };
  s.step(dt, car);
  car.load.patches.fill(-0.25);
  s.step(dt, car);
  assert.equal(s.contacts, 0);
  assert.ok(s.offsets.every((x) => x > 0.24));
  const move = (brake) =>
    advanceCar(
      dt,
      { x: 0, y: 0, v: 9, heading: 0, steer: 0, steerIn: 1, throttle: 1, brake, contacts: s.contacts },
      carProfile('gt')
    );
  assert.deepEqual(move(true), move(false));
  assert.ok(move(false).v < 9 && move(false).heading === 0);
  for (let i = 0; i < 20 && !s.contacts; i++) s.step(dt, car);
  assert.ok(s.contacts === 4 && s.shock > 0.6);
  s.reset();
  assert.equal(s.lift, 0);
  assert.equal(s.shock, 0);
});

test('the car panorama follows buildings, foliage and moving traffic', () => {
  const p = { x: 0, y: 0, z: 10 };
  const draw = (ground = flat, trees = [], traffic = []) => {
    const data = new Uint8Array(192 * 64 * 4);
    panorama(data, ground, trees, traffic, p);
    return data;
  };
  const empty = draw();
  assert.ok(empty.every((v) => !v));
  assert.ok(draw({ roofAt: (x) => (x > 7 ? 24 : 0) }).some((v) => v));
  assert.ok(draw(flat, [[8, 0, 10, 7, 3]]).some((v) => v));
  const car = vehicleBody(7, 0, 0);
  const render = () => draw(flat, [], [car]);
  const near = render();
  car.y = 6;
  assert.ok(near.some((v, i) => v !== empty[i]));
  const moved = render();
  assert.ok(moved.some((v, i) => v !== near[i]));
  car.x = 40;
  assert.ok(render().every((v) => !v));
});
