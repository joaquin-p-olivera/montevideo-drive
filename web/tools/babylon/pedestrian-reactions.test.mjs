import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  articulate,
  honk,
  resetReactions,
  updateReactions,
} from '../../src/babylon/pedestrian-reactions.mjs';
import { nearWalkers } from '../../src/babylon/people.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { Vector3 } from '@babylonjs/core';

function fixture() {
  const part = (count) => ({
    count,
    instanceMatrix: { array: Float32Array.from({ length: count * 16 }, (_, i) => (i % 5 === 0 ? 1 : 0)) },
  });
  const walker = {
    travel: 1,
    scale: 1,
    dir: 1,
    s: 2,
    path: { dir: [1, 0], start: 1, end: 2, lengths: [0, 2, 10] },
  };
  const player = {
    mesh: { visible: true },
    pos: { x: 2, y: 5 },
    heading: 0,
    v: 0,
    vehicleShape: vehicleBody(2, 5, 0),
  };
  const traffic = { player, cars: [] };
  const people = {
    traffic,
    _packed: [0],
    people: [walker],
    torso: part(1),
    feet: part(2),
    arms: part(2),
    forearms: part(2),
  };
  const sample = (time, brake = false) => updateReactions(people, { x: 0, y: 0 }, time, brake)[0];
  return { people, player, walker, traffic, sample };
}
test('One horn per tick, independent of audio, pause and walker slot changes', () => {
  const { people, traffic, sample, player } = fixture();
  honk(traffic);
  honk(traffic);
  assert.equal(sample(0).reason, 'horn');
  assert.equal(sample(0.04).startle, 0);
  assert.ok(sample(0.27).startle > 0.35 && sample(0.27).startle < 0.5);
  const a = { ...sample(0.27) };
  assert.deepEqual(sample(0.27), a);
  people.people[0] = { travel: 0 };
  assert.equal(sample(0.31).startle, 0);
  honk(traffic);
  resetReactions(traffic);
  assert.equal(sample(0.32).reason, 'idle');
  player.parked = true;
  honk(traffic);
  assert.equal(sample(0.5).startle, 0);
  player.parked = false;
  player.pos.y = 30;
  honk(traffic);
  assert.equal(sample(0.6).startle, 0);
});
test('Signed approach, player braking and car deceleration require real motion', () => {
  const { sample, player, traffic } = fixture();
  player.pos = { x: -7, y: 2.75 };
  player.v = -5;
  assert.equal(sample(0).reason, 'idle');
  player.v = 5;
  assert.equal(sample(0.1).reason, 'approach');
  assert.equal(sample(0.2, true).reason, 'brake');
  player.v = 0;
  resetReactions(traffic);
  const car = { body: vehicleBody(-8, -2.7, 0), v: 6 };
  traffic.cars.push(car);
  assert.equal(sample(1).reason, 'approach');
  car.v = 5;
  assert.equal(sample(1).reason, 'approach');
  assert.equal(sample(1.1).reason, 'brake');
  assert.equal(sample(1.4).actor, 'traffic');
  car.v = 0;
  resetReactions(traffic);
  assert.equal(sample(2).reason, 'idle');
  car.bus = true;
  car.boarding = 8;
  car.s = 7;
  assert.equal(sample(2.1).reason, 'bus');
});
test('Curb scan ends on the first distance increment, even after the light changes', () => {
  const { sample, walker, traffic, people } = fixture();
  sample(0);
  assert.equal(sample(0.1).reason, 'crossing');
  assert.ok(sample(0.35).turn > 0);
  walker.travel += 0.1;
  walker.s += 0.1;
  assert.equal(sample(0.45).stopped, false);
  honk(traffic);
  sample(0.55);
  const state = structuredClone(walker),
    feet = people.feet.instanceMatrix.array.slice();
  const p = sample(0.85);
  articulate(people, [p]);
  assert.notEqual(people.torso.instanceMatrix.array[2], 0);
  assert.deepEqual(people.feet.instanceMatrix.array, feet);
  assert.deepEqual(walker, state);
  assert.notEqual(sample(1).reason, 'crossing');
});
test('The live actor remains argument four and the visual overlay is separate', () => {
  const { people, walker, sample } = fixture();
  const calls = [];
  const slot = () => ({
    mesh: { setEnabled() {}, position: new Vector3(), scaling: new Vector3(), rotation: new Vector3() },
    animate: (...args) => calls.push(args),
  });
  const select = nearWalkers(null, { commuter: slot(), resident: slot() });
  sample(0);
  const p = sample(0.1);
  select([{ id: 0, i: 0, d: 2, idle: false }], people, 0.1, 2, new Set());
  assert.deepEqual(calls[0], [0.1, true, true, walker, p]);
});

test('Horn glance eases in, holds and releases with bounded angular speed', () => {
  for (const fps of [12, 20, 30, 60]) {
    const { traffic, sample, walker } = fixture();
    walker.path = {};
    honk(traffic);
    let previous = 0,
      peak = 0;
    for (let i = 0; i <= fps * 2; i++) {
      const p = sample(i / fps);
      assert.ok(Math.abs(p.turn - previous) * fps <= 2.30001);
      assert.ok(p.startle <= 0.65 && Math.abs(p.lean) < 0.05);
      if (i / fps <= 0.25) assert.ok(p.turn < 0.22);
      previous = p.turn;
      peak = Math.max(peak, p.turn);
    }
    assert.ok(peak > 0.73 && peak < 0.86);
    assert.ok(Math.abs(previous) < 0.01);
  }
});
