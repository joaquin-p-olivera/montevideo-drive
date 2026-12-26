import { NullEngine, Scene } from '@babylonjs/core';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadP3D, p3dMotion, p3dStride } from '../../src/babylon/p3d.js';
import { nearWalkers } from '../../src/babylon/people.js';

test('P3D uses scaled path distance, blends at a stop and seeks on reassignment', () => {
  let sample;
  const animate = p3dMotion((...args) => (sample = args));
  const person = { travel: 0, phase: 0, scale: 1.1 };
  assert.ok(Math.abs(p3dStride - 1.18077) < 1e-5);
  animate(0, true, true, person);
  assert.deepEqual(sample, ['walk', 0, 'wait', 0, 1]);
  person.travel = (p3dStride * person.scale) / 4;
  animate(0.25, true, false, person);
  assert.equal(sample[1], 0.25);
  assert.equal(sample[4], 0);
  animate(0.5, false, false, person);
  assert.equal(sample[1], 0.25);
  assert.equal(sample[4], 1);
  const frozen = sample;
  animate(0.5, false, false, person);
  assert.deepEqual(sample, frozen);
  animate(0.5, false, true, { ...person, phase: Math.PI });
  assert.equal(sample[1], 0.75);
  assert.equal(sample[4], 0);
});

test('P3D loads both real GLBs into the existing two slots and hands them back on exit', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const load = (key, style) =>
    loadP3D(
      scene,
      key,
      new Uint8Array(readFileSync(new URL('../../../art/characters/v2/' + style + '.glb', import.meta.url)))
    );
  const commuter = await load('commuter', 'jacket');
  const resident = await load('resident', 'scarf');
  assert.equal(commuter.stats().p3d, 'jacket');
  assert.equal(resident.stats().p3d, 'scarf');
  assert.equal(commuter.stats().triangles, 7352);
  assert.equal(resident.stats().triangles, 7588);
  const select = nearWalkers(scene, { commuter, resident, showcase: true });
  const matrix = (slots) => ({ instanceMatrix: { array: new Float32Array(16 * slots) } });
  const people = {
    people: [
      { scale: 1, travel: 0, phase: 0 },
      { scale: 1.06, travel: 0.5, phase: 0 },
    ],
    torso: matrix(2),
    feet: matrix(4),
  };
  const torso = people.torso.instanceMatrix.array;
  const feet = people.feet.instanceMatrix.array;
  const candidates = people.people.map(({ scale }, i) => {
    torso[16 * i + 2] = -1;
    torso[16 * i + 12] = i - 116;
    torso[16 * i + 14] = -188;
    feet[32 * i + 13] = feet[32 * i + 29] = 15 + 0.073 * scale;
    return { id: i, i, d: 1, idle: false };
  });
  const replaced = new Set();
  assert.equal(select(candidates, people, 0, 2, replaced), 2);
  assert.deepEqual([...replaced], [0, 1]);
  for (const [i, actor] of [commuter, resident].entries()) {
    assert.equal(actor.stats().bones, 80);
    assert.equal(actor.mesh.position.x, i);
    assert.ok(Math.abs(actor.mesh.position.y) < 1e-5);
    assert.equal(actor.mesh.rotation.y, Math.PI / 2);
    assert.ok(Math.abs(actor.assets.rootNodes[0].scaling.y * 1.8095901 - 1.76) < 1e-5);
  }
  select([...candidates].reverse(), people, 0.1, 2, new Set());
  assert.equal(commuter.mesh.position.x, 0);
  assert.equal(resident.mesh.position.x, 1);
  assert.equal(scene.skeletons.length, 2);
  select([], people, 0.2, 2, new Set());
  for (const actor of [commuter, resident]) assert.ok(actor.assets.meshes.every((m) => !m.isEnabled()));
});
