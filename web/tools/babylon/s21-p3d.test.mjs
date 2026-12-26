import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { nearWalkers } from '../../src/babylon/people.js';
import { stageActors } from './s21-assets.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Match the web build's module resolution for P3D sources outside web/.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === '@babylonjs/core') return next(name, { ...context, parentURL: import.meta.url });
    return next(name, context);
  },
});
const { crowdLoader, p3dMotion } = await import('../../src/babylon/p3d.js');
hooks.deregister();

test('motion normalizes travel, brakes, wraps turns and resets when reassigned', () => {
  let sample;
  const mesh = { rotation: { y: 3.13 } };
  const animate = p3dMotion({ pose: (s) => (sample = s), place() {} }, mesh, 0.8, () => {}, {});
  const person = { travel: 0, phase: 0, scale: 1.25 };
  animate(0, true, true, person);
  assert.equal(sample.blend, 0);
  person.travel = 0.3;
  mesh.rotation.y = -3.13;
  animate(0.25, false, false, person);
  assert.equal(sample.travel, 0.3);
  assert.equal(sample.blend, 1);
  assert.ok(sample.anticipation > 0 && sample.anticipation < 0.1);
  animate(0.5, true, false, person);
  assert.equal(sample.blend, 0);
  person.travel = 0.5;
  person.reverseTravel = 0.2;
  animate(0.65, false, false, person);
  assert.ok(Math.abs(sample.travel - 0.1) < 1e-6);
  assert.ok(sample.speed > 0);
  animate(0.7, false, true, person);
  assert.equal(sample.anticipation, 0);
  assert.equal(sample.blend, 1);
});

test('two real P3D slots share materials, change LOD and hand back on exit', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const root = await mkdtemp(join(tmpdir(), 's21-pair-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { pages } = await stageActors(root);
  t.mock.method(
    globalThis,
    'fetch',
    async (url) => new Response(readFileSync(join(root, 'models/s21', url.split('/').pop())))
  );
  const load = crowdLoader(pages, new URLSearchParams());
  const commuter = await load(scene, 'commuter'),
    resident = await load(scene, 'resident');
  assert.equal(commuter.stats().p3d, 'f01');
  assert.equal(resident.stats().p3d, 'm04');
  assert.equal(commuter.assets.meshes[1].material, resident.assets.meshes[1].material);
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
    assert.ok(Number.isFinite(actor.assets.meshes[0].position.y));
  }
  people.reactions = new Map();
  for (const [i, actor] of [commuter, resident].entries()) {
    const person = people.people[i];
    const joint = (name) => actor.assets.transformNodes.find((n) => n.name === 'Bip01 ' + name);
    const head = joint('Head').rotationQuaternion,
      pelvis = joint('Pelvis').rotationQuaternion;
    const rest = head.clone(),
      walk = pelvis.clone();
    people.reactions.set(person, { turn: 0.6, startle: 1, lean: 0.1, stopped: false });
    select(candidates, people, 0, 2, new Set());
    assert.ok(!head.equalsWithEpsilon(rest, 1e-5));
    people.reactions.clear();
    person.run = 1;
    select(candidates, people, 0, 2, new Set());
    assert.ok(!pelvis.equalsWithEpsilon(walk, 1e-5));
    assert.ok(Number.isFinite(actor.assets.meshes[0].position.y));
    person.run = 0;
    select(candidates, people, 0, 2, new Set());
    assert.ok(head.equalsWithEpsilon(rest, 1e-5));
    assert.ok(pelvis.equalsWithEpsilon(walk, 1e-5));
  }
  select([...candidates].reverse(), people, 0.1, 2, new Set());
  assert.equal(commuter.mesh.position.x, 0);
  assert.equal(resident.mesh.position.x, 1);
  assert.equal(scene.skeletons.length, 2);
  for (const [distance, lod] of [
    [2, 0],
    [12, 1],
    [26, 2],
    [4, 0],
  ]) {
    scene.activeCamera = { globalPosition: new Vector3(distance, 0, 0) };
    select(candidates, people, 0.15, 2, new Set());
    assert.equal(commuter.stats().triangles, pages[0].actors[0].triangles[lod]);
  }
  scene.activeCamera = null;
  select([], people, 0.2, 2, new Set());
  for (const actor of [commuter, resident]) assert.ok(actor.assets.meshes.every((m) => !m.isEnabled()));

  const atlas = commuter.assets.meshes[1].material.albedoTexture;
  t.mock.method(atlas, 'isReady', () => false);
  assert.equal(commuter.p3d, null);
  assert.equal(resident.p3d, null);
  const variants = new Set();
  for (let outfit = 0; outfit < 4; outfit++)
    for (let pair = 0; pair < 4; pair++) {
      const trial = new Scene(engine);
      trial.useRightHandedSystem = true;
      const loader = crowdLoader(pages, new URLSearchParams({ pair, outfit }));
      for (const key of ['commuter', 'resident']) {
        const a = await loader(trial, key);
        a.animate(0, false, true, people.people[0]);
        assert.ok(Number.isFinite(a.assets.meshes[0].position.y));
        const stats = a.stats();
        const expected = pages[outfit].actors[pair * 2 + Number(key === 'resident')];
        assert.equal(stats.p3d, expected.key);
        assert.equal(stats.style, expected.style);
        variants.add(stats.p3d + '-' + stats.style);
      }
      trial.dispose();
    }
  assert.equal(variants.size, 32);
});
