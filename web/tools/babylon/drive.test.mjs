import { routeKeys } from '../../src/babylon/stress.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler, wheelPose } from '../../src/wheel-contact.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';

const asset = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const { axles } = carContact(CAR_TYPES.sedan);
const start = { x: -113.4, y: 187.66, heading: 0.559, axles };
const up = new Set(['ArrowUp']),
  gas = new Set(['KeyW']);
const brake = new Set(['Space']);
const reverse = new Set(['KeyS']);

test('Rivera to Verdi on the real road triangles with the production car and camera', () => {
  const drive = createDrive(city, ground, start);
  const initial = drive.pose();
  for (let i = 0; i < 520; i++) {
    drive.step(1 / 60, routeKeys(i));
    const { x, y, z, heading, pitch, roll, collided } = drive.state();
    assert.equal(collided, false);
    assert.ok(Number.isFinite(ground.roadAt(x, y)), 'off road at tick ' + i);
    assert.deepEqual({ z, pitch, roll }, wheelPose(ground, x, y, heading, axles));
    const { eye, aim, fov } = drive.pose();
    assert.ok(fov >= Math.PI / 3 && fov <= Math.PI / 3 + 0.095);
    assert.ok(eye.every(Number.isFinite) && aim.every(Number.isFinite));
    assert.ok(eye[1] + 15 > z + 2);
    assert.ok(Math.abs(aim[1] + 15 - z - 1.2) < 0.001);
  }
  const { x, y, heading, distance } = drive.state();
  assert.ok(Math.hypot(x + 33.72234, y - 116.12997) < 3);
  assert.ok(Math.abs(heading + 0.931) < 0.02 && distance > 115);
  for (let i = 0; i < 3; i++) drive.step(1, brake);
  assert.equal(drive.state().speed, 0);
  drive.reset();
  assert.equal(drive.state().distance, 0);
  assert.deepEqual(drive.pose(), initial);
});

test('input aliases and frame rates reproduce the same state and respect the district edge', () => {
  const first = createDrive(city, ground, start),
    second = createDrive(city, ground, start);
  for (let i = 0; i < 120; i++) first.step(1 / 30, up);
  for (let i = 0; i < 480; i++) second.step(1 / 120, gas);
  assert.deepEqual(first.state(), second.state());
  assert.deepEqual(first.pose(), second.pose());
  for (let i = 0; i < 8; i++) first.step(1, up);
  const { x, y, speed, edge, collided } = first.state();
  assert.ok(edge && collided && Math.hypot(x + 108, y - 191) < 168);
  assert.equal(speed, 0);
  first.step(1, reverse);
  assert.ok(first.state().speed < 0 && first.state().x < x);
});

test('swept contacts stop the player at buildings and live vehicle positions', () => {
  const flat = { roadAt: () => 3, heightAt: () => 3, roofAt: (x) => (x >= -90 ? 15 : 0) };
  const drive = createDrive(city, flat, { x: -108, y: 191, heading: 0, axles });
  const body = vehicleBody(-98, 191, 0);
  drive.setVehicles([body]);
  drive.step(1, gas);
  drive.step(1, gas);
  assert.ok(drive.state().collided && drive.state().x < body.x - 4.5);
  body.y += 10;
  drive.step(1, gas);
  drive.step(1, gas);
  drive.step(1, gas);
  const { x, speed, collided } = drive.state();
  assert.ok(collided && Math.abs(x + 92.2) < 0.001);
  assert.equal(speed, 0);
});
