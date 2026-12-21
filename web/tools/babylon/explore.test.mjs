import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Scene, NullEngine } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import { createExplore } from '../../src/babylon/explore.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';

const flat = { heightAt: () => 5, roadAt: () => 5, roofAt: () => 0 };
const none = new Set(),
  gas = new Set(['KeyW']);
function setup(
  t,
  ground = flat,
  city = { arrays: {}, size: [200, 200] },
  start = { x: 0, y: 0, heading: 0 }
) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  t.after(() => engine.dispose());
  scene.useRightHandedSystem = true;
  const drive = createDrive(city, ground, start, true);
  const obstacles = [];
  drive.setVehicles(obstacles);
  const canvas = new EventTarget();
  const explore = createExplore({ scene, drive, ground, city, canvas });
  function move(keys = none, n = 30) {
    for (let i = 0; i < n; i++) explore.step(1 / 60, keys);
  }
  return { drive, explore, obstacles, scene, canvas, move };
}

test('exit on Rivera, show the articulated GE driver, jump, return to the same car', (t) => {
  const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const { drive, explore, scene, move } = setup(t, ground, city, { x: -113.43, y: 187.66, heading: 0.559 });
  const car = drive.state();
  const hips = scene.getMeshByName('hips');
  assert.ok(!hips.isEnabled());
  assert.deepEqual(explore.pose(), drive.pose());
  assert.ok(explore.toggle('KeyF'), explore.state().message);
  move();
  const p = explore.state();
  assert.equal(p.mode, 'walk');
  assert.equal(p.parked, true);
  assert.ok(hips.isEnabled());
  const world = hips.computeWorldMatrix(true).getTranslation();
  assert.ok(Math.abs(world.x - p.x - 116) < 0.05);
  assert.ok(Math.abs(world.z + p.y - 188) < 0.05);
  assert.ok(Math.abs(world.y - p.z + 15 - 1) < 0.15);
  assert.ok(explore.pose().eye.every(Number.isFinite));
  move(new Set(['Space']), 10);
  assert.ok(explore.state().z > p.z + 0.25);
  assert.equal(explore.toggle('KeyF'), false);
  move(none, 65);
  assert.ok(explore.toggle('KeyF'));
  assert.equal(explore.walker(), null);
  assert.equal(hips.isEnabled(), false);
  move();
  assert.deepEqual(explore.pose(), drive.pose());
  assert.equal(drive.state().x, car.x);
  assert.equal(drive.state().y, car.y);
});

test('walker hits walls, moving cars block doors and drone preserves the person and car', (t) => {
  const { explore, drive, move, obstacles } = setup(t, { ...flat, roofAt: (x) => (x >= 3 ? 10 : 0) });
  const left = vehicleBody(0, 2.4, 0);
  obstacles.push(left, vehicleBody(0, -2.4, 0));
  assert.equal(explore.toggle('KeyF'), false);
  assert.match(explore.state().message, /bloqueadas/);
  left.x = 15;
  assert.ok(explore.toggle('KeyF'));
  move(new Set(['KeyW', 'ShiftLeft']), 70);
  const foot = explore.state();
  assert.ok(foot.x > 2 && foot.x < 2.7);
  assert.ok(!explore.toggle('KeyF'));
  assert.ok(explore.toggle('KeyC'));
  assert.equal(explore.state().mode, 'drone');
  const before = explore.state().z;
  move(new Set(['KeyE', 'KeyW']), 25);
  assert.ok(explore.state().z > before);
  assert.ok(explore.walker());
  assert.ok(!explore.toggle('KeyF'));
  assert.ok(explore.pick(500, 500));
  assert.deepEqual([explore.state().x, explore.state().y], [83, 83]);
  move(new Set(['KeyQ', 'ShiftLeft']), 60);
  assert.ok(explore.state().z >= 11.6);
  assert.ok(explore.toggle('KeyC'));
  assert.equal(explore.state().mode, 'walk');
  assert.equal(explore.state().x, foot.x);
  assert.equal(drive.state().x, 0);
  explore.reset();
  assert.equal(explore.state().mode, 'drive');
  assert.equal(explore.state().parked, false);
  move(gas, 25);
  assert.equal(explore.toggle('KeyF'), false);
  assert.match(explore.state().message, /Frená/);
});

test('resume a drone over a parked driver and reject invalid or newly obstructed car poses', (t) => {
  const ground = { ...flat, inside: (x, y) => Math.abs(x) < 100 && Math.abs(y) < 100 };
  const { drive, explore, obstacles, move } = setup(t, ground);
  assert.ok(drive.restore({ x: 15, y: 1, heading: 0.25 }));
  assert.ok(explore.toggle('KeyF'));
  move(none, 5);
  assert.ok(explore.toggle('KeyC'));
  move(gas, 8);
  const before = explore.snapshot();
  assert.ok(before.walker && before.drone);
  explore.reset();
  drive.reset();
  assert.ok(drive.restore({ x: 15, y: 1, heading: 0.25 }));
  explore.restore(before);
  assert.deepEqual(explore.snapshot(), before);
  assert.ok(explore.toggle('KeyC'));
  assert.equal(explore.state().mode, 'walk');
  explore.reset();
  assert.ok(!drive.restore({ x: 110, y: 0, heading: 0 }));
  obstacles.push(vehicleBody(30, 1, 0, 'sedan'));
  assert.ok(!drive.restore({ x: 30, y: 1, heading: 0 }));
  assert.equal(drive.state().x, 15);
});
