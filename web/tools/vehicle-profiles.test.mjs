import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildCarModel } from '../src/carmodels.js';
import { createDrive } from '../src/rapier-drive.mjs';

await RAPIER.init();

const vehicles = ['van', 'suv', 'sedan', 'hatch'];
const axles = new Map(vehicles.map((name) => [name, buildCarModel(name).axles]));
function run(vehicle, steerIn, ground = { heightAt: () => 0 }, fps = 60) {
  const drive = createDrive(RAPIER, ground, axles.get(vehicle) ?? axles.get('sedan'), vehicle);
  let state = { x: 0, y: 0, heading: 0, v: 6, steer: 0 };
  const frames = [];
  try {
    for (let i = 0; i < 2 * fps; i++) {
      state = drive.advance(1 / fps, { ...state, throttle: 1, steerIn });
      frames.push(state);
    }
    return frames;
  } finally {
    drive.dispose();
  }
}

test('missing or unknown vehicle uses the original sedan dynamics', () => {
  const sedan = run('sedan', 1);
  for (const other of [undefined, '', 'truck', 'constructor', '__proto__']) {
    assert.deepEqual(run(other, 1), sedan);
  }
  assert.ok(Math.abs(sedan[0].steer - 0.0975) < 1e-8);
});

test('steering response and turn increase from van to hatch at any frame rate', () => {
  let prev = { heading: 0, steer: 0 };
  for (const vehicle of vehicles) {
    const frames = run(vehicle, 1);
    const end = frames.at(-1);
    assert.ok(frames[0].steer > prev.steer && end.heading > prev.heading, vehicle);
    assert.deepEqual(run(vehicle, 1, undefined, 30).at(-1), end);
    prev = { steer: frames[0].steer, heading: end.heading };
  }
});

test('different suspensions return to the same ride height after a step', () => {
  const heights = new Set();
  for (const vehicle of vehicles) {
    const frames = run(vehicle, 0, { heightAt: (x) => (x >= 4 ? 0.1 : 0) });
    heights.add(frames[30].suspensionZ);
    const end = frames.at(-1);
    assert.equal(end.contacts, 4);
    assert.ok(Math.abs(end.suspensionZ - 0.62) < 0.005, vehicle);
  }
  assert.equal(heights.size, vehicles.length);
});
