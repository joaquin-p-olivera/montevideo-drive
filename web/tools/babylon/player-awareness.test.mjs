import assert from 'node:assert/strict';
import test from 'node:test';
import { playerAwareness } from '../../src/babylon/player-awareness.js';
import { playerMotion } from '../../src/babylon/player-motion.js';
import { Walker } from '../../src/foot-controller.mjs';
import { createFootPhysics } from '../../src/foot-physics.mjs';

function street() {
  const array = new Float32Array(32);
  const torso = { count: 0, instanceMatrix: { array } };
  const traffic = { cars: [], ground: { heightAt: () => 15 } };
  const lamps = [];
  const walker = { pos: { x: -116, y: 188, z: 15 }, heading: 0, speed: 1.65, grounded: true };
  const read = playerAwareness({ torso }, traffic, lamps);
  const person = (x, y, z = 15) => {
    torso.count = 1;
    array.set([-116 + x, z, -188 - y], 12);
  };
  return { traffic, lamps, walker, torso, person, sense: (dt = 0.1) => read(walker, dt) };
}

test('a single glance targets a nearby walker, then a moving car, in survey coordinates', () => {
  const { traffic, person, sense, torso, walker } = street();
  person(-1, 1);
  assert.equal(sense().look, 0);
  person(1, 1, 18);
  assert.equal(sense().look, 0);
  person(1, 1);
  assert.ok(sense().look > 0.7);
  torso.count = 0;
  traffic.cars.push({ body: { x: -114, y: 186 }, v: 5 });
  for (let i = 0; i < 5; i++) sense();
  assert.equal(sense().look, 0);
  for (let i = 0; i < 22; i++) sense();
  assert.ok(sense().look < -0.7);
  assert.deepEqual(sense(0), { look: 0, brush: 0, contact: 0 });
  traffic.cars[0].v = 0;
  assert.equal(sense().look, 0);
  traffic.cars[0].v = 5;
  walker.speed = 5.4;
  assert.equal(sense().look, 0);
});

test('shoulder response has a side, proximity limit and independent reset', () => {
  const { person, torso, lamps, sense, walker } = street();
  person(0.45, 0.23);
  assert.ok(sense().brush > 0.4);
  assert.ok(sense().contact > 0.35);
  torso.count = 0;
  lamps.push([-115.78, 187.8, 15]);
  assert.ok(sense().brush < -0.4);
  assert.ok(sense().contact > 0.35);
  walker.speed = 0;
  assert.equal(sense().brush, 0);
  assert.equal(sense().contact, 0);
  assert.deepEqual(walker.pos, { x: -116, y: 188, z: 15 });
});

function run(fps, wall) {
  const physics = createFootPhysics({ ground: { heightAt: () => 15, roofAt: (x) => (x >= wall ? 20 : 0) } });
  const walker = new Walker(physics);
  walker.place(0, 0, 15);
  const update = playerMotion();
  update(walker, 0, 0);
  let gas = true;
  const input = {
    down: (k) => k === 'ShiftLeft',
    axis: (_, keys) => Number(gas && keys[0] === 'KeyW'),
  };
  const trace = [];
  for (let i = 0; i < fps * 3; i++) {
    gas = wall < Infinity || i < fps;
    const x = walker.pos.x;
    walker.update(1 / fps, input, 0);
    const state = update(walker, 1 / fps, walker.pos.x - x);
    trace.push({ ...state.playerPose, travel: state.travel, block: walker.blockedSpeed, x: walker.pos.x });
  }
  walker.place(1, 0, 15);
  assert.equal(walker.blockedSpeed, 0);
  const restored = update(walker, 0, 0).playerPose;
  for (const key of ['brace', 'brake', 'plant', 'bank', 'brush']) assert.equal(restored[key], 0);
  physics.dispose();
  return trace;
}
for (const hz of [30, 60, 120]) {
  test('a real wall, voluntary stop and held input differ at ' + hz + ' Hz', () => {
    const stop = run(hz, Infinity),
      wall = run(hz, 4);
    assert.ok(stop.every((f) => !f.brace && f.block < 0.001));
    assert.ok(stop.some((f) => f.brake > 0.95));
    assert.equal(stop.at(-1).plant, 1);
    assert.equal(stop.at(-1).travel, stop.at(-hz).travel);
    assert.ok(wall.some((f) => f.block > 5));
    assert.ok(wall.some((f) => f.brace > 0.5));
    assert.ok(wall.every((f) => f.lower <= 0.105 && f.x < 3.7));
    assert.ok(wall.at(-1).brace < 0.001);
    assert.equal(wall.at(-1).x, wall.at(-hz).x);
  });
}
