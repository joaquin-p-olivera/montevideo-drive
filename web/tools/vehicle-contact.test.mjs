import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDrive } from '../src/rapier-drive.mjs';
import { carBlocked, resolveCarMove } from '../src/car-collision.mjs';
import { vehicleBody, vehicleContact, trafficContact } from '../src/vehicle-contact.mjs';
import { Car } from '../src/player.js';
import { buildParkedCars } from '../src/props.js';
import { buildCarModel } from '../src/carmodels.js';
import { Traffic } from '../src/traffic.js';

const flat = { heightAt: () => 1, roofAt: () => 0 };
const sedan = buildCarModel('sedan');
const origin = { x: 0, y: 0 };
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} vs ${expected}`);

test('the parking filter and both visual LODs produce a single collider per visible car', () => {
  const bodies = [];
  const cars = [
    [2, 0, 1, Math.PI / 2, 0],
    [12, 0, 1, Math.PI / 2, 1],
  ];
  const models = { sedan: { ...sedan, far: buildCarModel('sedan', false) } };
  buildParkedCars(cars, models, [[0, 0, 1, 0]], flat, bodies);
  assert.equal(bodies.length, 1);
  assert.equal(carBlocked(flat, 2, 0, 0, bodies), false);
  assert.equal(carBlocked(flat, 12, 0, 0, bodies), true);
  assert.equal(carBlocked(flat, 12, 3.3, Math.PI / 2, bodies), true);
  assert.equal(carBlocked(flat, 12, 3.3, 0, bodies), false);
});

test('parked vehicle blocks fast forward and reverse sweeps with clear destinations', () => {
  for (const sign of [-1, 1]) {
    const other = vehicleBody(sign * 9, 0, Math.PI / 2, 'truck');
    const move = resolveCarMove(flat, origin, 0, sign * 17, 0, 0, sign > 0 ? 33 : -7, [other]);
    assert.equal(move.collided, true);
    close(move.x, sign * (9 - other.width - vehicleBody(0, 0, 0).half));
    close(move.speed, 0);
    assert.equal(vehicleContact(move.x, move.y, move.heading, other), null);
  }
});

test('oblique side swipe slides down a stationary bus without crossing its side', () => {
  const bus = vehicleBody(6, 5, Math.PI / 2, 'bus', { wait: 2, v: 0 });
  const angle = Math.atan2(4, 3);
  const move = resolveCarMove(flat, origin, angle, 6, 8, angle, 10, [bus]);
  assert.equal(move.collided, true);
  assert.ok(move.x < 3);
  close(move.y, 8);
  close(move.speed, 6.4);
  assert.equal(bus.driver.v, 0);
  assert.equal(vehicleContact(move.x, move.y, angle, bus), null);
});

test('inelastic rear impact uses both velocities and mass, respects a separating target', () => {
  for (const model of ['sedan', 'bus']) {
    const npc = { v: 5 };
    const body = vehicleBody(12, 0, 0, model, npc);
    const move = resolveCarMove(flat, origin, 0, 10, 0, 0, 15, [body]);
    const expected = (1300 * 15 + body.mass * 5) / (1300 + body.mass);
    close(move.speed, expected);
    close(npc.v, expected);
    assert.equal(move.collided, true);
    assert.ok(model === 'bus' ? move.speed < 7 : move.speed === 10);
    const slower = resolveCarMove(flat, move, 0, 11, 0, 0, 3, [body]);
    close(slower.speed, 3);
    close(npc.v, expected);
  }
});

test('oncoming lane traffic cannot reverse or leak through after a head-on impact', () => {
  const other = vehicleBody(7, 0, Math.PI, 'sedan', { v: 9 });
  const move = resolveCarMove(flat, origin, 0, 9, 0, 0, 18, [other]);
  assert.equal(move.collided, true);
  close(move.speed, 0);
  close(other.driver.v, 0);
});

test('crossing sweeps include the side of a moving bus, excluding respawn jumps', () => {
  const bus = vehicleBody(6, -10, 0, 'bus', { v: 9 });
  const player = { pos: origin, heading: 0 };
  const next = { x: 6, y: 10, heading: 0 };
  // Offset the bus longitudinally: its back passes the sedan while the centre is clear.
  assert.ok(trafficContact(bus, next, player, false));
  assert.equal(trafficContact(bus, next, player, true), null);
  assert.ok(trafficContact(bus, { ...next, y: 0 }, player, true));
});

function street(x, heading = 0) {
  const network = [
    {
      pts: [
        [0, 0, 1],
        [100, 0, 1],
      ],
      width: 6,
      direction: 'both',
      lane: 2,
    },
  ];
  const sim = new Traffic(network, { sedan }, null, 1, flat);
  const car = sim.cars[0];
  Object.assign(car, { s: 10, v: 7.5, forward: true });
  const player = { mesh: { visible: true }, pos: { x, y: -2 }, heading, v: 0 };
  sim.attachPlayer(player);
  return { sim, car, player };
}

test('AI brakes before a crosswise player, resumes with drone and keeps the collider synced', () => {
  const { sim, car, player } = street(35, Math.PI / 2);
  for (let i = 0; i < 180; i++) {
    sim.update(1 / 30, i / 30);
    assert.equal(vehicleContact(player.pos.x, player.pos.y, player.heading, car.body), null);
    close(car.body.x, car.s);
  }
  close(car.v, 0);
  assert.ok(car.s > 29 && car.s < 31);
  player.mesh.visible = false;
  for (let i = 0; i < 90; i++) sim.update(1 / 30, i / 30);
  assert.ok(car.s > 35);
});

test('an unexpected player in the braking zone receives an impulse without NPC penetration', () => {
  const { sim, car, player } = street(14.7);
  let resets = 0;
  player.drive = { reset: () => resets++ };
  sim.update(1 / 20, 0);
  assert.equal(resets, 1);
  assert.ok(player.v > 0);
  assert.equal(car.v, 0);
  close(car.s, 10);
  assert.equal(vehicleContact(player.pos.x, player.pos.y, player.heading, car.body), null);
});

test('each selectable vehicle uses its own model dimensions and mass in both sweeps', () => {
  const sim = new Traffic([], {}, null, 0, flat);
  for (const [vehicle, length, width, mass] of [
    ['sedan', 4.45, 1.74, 1300],
    ['suv', 4.3, 1.79, 1700],
    ['van', 4.4, 1.76, 2050],
    ['hatch', 3.95, 1.7, 1050],
  ]) {
    const npc = vehicleBody(8, 0, 0, 'sedan', { v: 3 });
    const player = { vehicle, pos: origin, heading: 0 };
    sim.attachPlayer(player, [npc]);
    const move = resolveCarMove(flat, origin, 0, 9, 0, 0, 12, player.vehicles, player.vehicleShape);
    close(move.x, 8 - npc.half - length / 2 - 0.07);
    close(move.speed, (mass * 12 + 1300 * 3) / (mass + 1300));
    const y = npc.width + width / 2 + 0.02;
    assert.ok(trafficContact(npc, { x: 0, y: y - 0.001, heading: 0 }, player, true));
    assert.equal(trafficContact(npc, { x: 0, y: y + 0.001, heading: 0 }, player, true), null);
  }
});

for (const pilot of ['JS', 'Rapier']) {
  test(`${pilot} player stops at a parked vehicle and can reverse out`, async () => {
    const car = new Car(flat, new Geo.Assembly());
    if (pilot === 'Rapier') {
      await RAPIER.init();
      car.drive = createDrive(RAPIER, flat);
    }
    try {
      car.vehicles = [vehicleBody(10, 0, 0)];
      car.place(0, 0, 0);
      const input = { consumeLook() {}, down: () => false, axis: (keys) => (keys[0] === 'KeyS' ? 1 : 0) };
      for (let i = 0; i < 150; i++) car.update(1 / 60, input);
      close(car.pos.x, 5.41);
      close(car.v, 0);
      assert.equal(car.blocked(car.pos.x, car.pos.y), false);
      input.axis = (keys) => (keys[0] === 'KeyS' ? -1 : 0);
      for (let i = 0; i < 120; i++) car.update(1 / 60, input);
      assert.ok(car.v < -3 && car.pos.x < 4);
    } finally {
      car.drive?.dispose();
    }
  });
}
