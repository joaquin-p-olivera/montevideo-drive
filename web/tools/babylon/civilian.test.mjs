import { NullEngine, Scene } from '@babylonjs/core';
import { nearWalkers } from '../../src/babylon/people.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glbAccessors } from '../../src/babylon/asset-streams.js';
import { commuterCamera, loadCivilian, locomotion, strideMetres } from '../../src/babylon/civilian.js';

const file = readFileSync(new URL('../../public/models/buceo/rocketbox/civilian.glb', import.meta.url));
const { read, json } = glbAccessors(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

test('Civilian keeps the original rig, mesh weights, clothing, skin and hair mask', () => {
  const rig = json.skins[0];
  assert.equal(rig.joints.length, 80);
  assert.equal(json.accessors[rig.inverseBindMatrices].count, 80);
  assert.deepEqual(
    json.materials.map((m) => m.name),
    ['body', 'head', 'hair']
  );
  assert.equal(json.materials[2].alphaMode, 'MASK');
  let triangles = 0;
  for (const { attributes, indices, material } of json.meshes[0].primitives) {
    triangles += read(indices).array.length / 3;
    const joints = read(attributes.JOINTS_0).array,
      weights = read(attributes.WEIGHTS_0).array;
    assert.ok(joints.every((j) => j < rig.joints.length));
    assert.equal(weights.length, joints.length);
    for (let i = 0; i < weights.length; i += 4) {
      const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
      assert.ok(Math.abs(sum - 1) < 1e-5);
    }
    if (material < 2) {
      assert.ok(json.materials[material].normalTexture);
      assert.ok(json.materials[material].pbrMetallicRoughness.metallicRoughnessTexture);
    }
  }
  assert.equal(triangles, 7588);
  assert.ok(file.byteLength < 3 * 1024 ** 2);
});

test('Extracted travel must never stretch the spine or move the pelvis down the street', () => {
  assert.deepEqual(json.animations.map((a) => a.name).sort(), ['left', 'right', 'wait', 'walk']);
  for (const { channels, samplers } of json.animations) {
    for (const { target, sampler } of channels) {
      const { input, output } = samplers[sampler];
      const times = read(input).array,
        values = read(output).array;
      assert.ok(times.every((v, i) => !i || v > times[i - 1]));
      assert.ok(values.every(Number.isFinite));
      if (target.path !== 'translation') continue;
      const node = json.nodes[target.node];
      for (let i = 0; i < values.length; i += 3) {
        const [x, y, z] = values.subarray(i, i + 3);
        if (node.name === 'Bip01 Pelvis') assert.ok(Math.hypot(x, z) < 0.35);
        else assert.ok(Math.abs(Math.hypot(x, y, z) - Math.hypot(...node.translation)) < 0.02, node.name);
      }
    }
  }
});

test('Gait follows ground distance and actor scale, freezes with the clock and resets on reassignment', () => {
  const mesh = { position: { x: 0, z: 0 }, scaling: { y: 1.08 } };
  let sample;
  const step = locomotion(mesh, (...args) => (sample = args));
  step(0, true, true);
  assert.deepEqual(sample, ['walk', 0, 'wait', 0, 1]);
  mesh.position.z += (strideMetres * mesh.scaling.y) / 4;
  step(0.25, false, false);
  assert.equal(sample[1], 0.25);
  assert.equal(sample[4], 0);
  const previous = sample;
  step(0.25, true, false);
  assert.deepEqual(sample, previous);
  step(0.35, true, false);
  assert.ok(sample[4] > 0 && sample[4] < 1);
  step(0.5, true, false);
  assert.equal(sample[4], 1);
  step(0.55, false, true);
  assert.deepEqual(sample, ['walk', 0, 'wait', 0, 0]);
});

test('Inspection follows a scaled pedestrian at a right angle without touching the actor', () => {
  const mesh = { position: { x: 5, y: 1, z: -3 }, rotation: { y: Math.PI / 2 }, scaling: { y: 1.1 } };
  const original = structuredClone(mesh);
  const wide = commuterCamera(mesh, 1),
    close = commuterCamera(mesh, 2);
  assert.deepEqual(close.aim, [5, 1 + 1.35 * 1.1, -3]);
  assert.ok(Math.abs(close.eye[2] + 4.24) < 1e-6);
  assert.ok(Math.abs(wide.eye[0] - 3.95) < 1e-6);
  assert.deepEqual(mesh, original);
});

test('Two complete rigs share the live pool, move their eyes and leave no duplicate actors', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const commuter = await loadCivilian(scene, 'commuter', new Uint8Array(file));
  const resident = await loadCivilian(
    scene,
    'resident',
    new Uint8Array(readFileSync(new URL('../../public/models/buceo/rocketbox/resident.glb', import.meta.url)))
  );
  assert.equal(resident.stats().triangles, 9032);
  const select = nearWalkers(scene, { commuter, resident });
  const torso = new Float32Array(32),
    feet = new Float32Array(64);
  const people = {
    people: [{ scale: 1 }, { scale: 1.06 }],
    torso: { instanceMatrix: { array: torso } },
    feet: { instanceMatrix: { array: feet } },
  };
  for (let i = 0; i < 2; i++) {
    torso[16 * i] = 1;
    torso[16 * i + 12] = i - 116;
    torso[16 * i + 14] = -188;
    feet[32 * i + 13] = feet[32 * i + 29] = 15 + 0.073 * people.people[i].scale;
  }
  const replaced = new Set();
  const choices = [0, 1].map((id) => ({ i: id, id, d: 1, idle: false }));
  assert.equal(select(choices, people, 0, 2, replaced), 2);
  assert.deepEqual([...replaced], [0, 1]);
  for (const [index, actor] of [commuter, resident].entries()) {
    assert.equal(actor.mesh.position.x, index);
    assert.equal(actor.stats().bones, 80);
    assert.ok(actor.camera(1));
    const bone = (name) => actor.rig.bones.find((b) => b.name === 'Bip01 ' + name).getTransformNode();
    const head = bone('Head'),
      lid = bone('REyeBlinkTop'),
      eye = bone('REye');
    actor.pose('walk', 0, 'wait', 0, 0);
    const rest = lid.position.clone(),
      orientation = head.rotationQuaternion.clone(),
      gaze = eye.rotationQuaternion.clone();
    actor.pose('walk', 0, 'wait', index ? 94 / 134 : 48 / 139, 0);
    assert.ok(lid.position.subtract(rest).length() > 0.006);
    assert.ok(head.rotationQuaternion.equalsWithEpsilon(orientation));
    actor.pose('walk', 0.4, 'wait', 11 / 139, 0);
    assert.ok(!eye.rotationQuaternion.equalsWithEpsilon(gaze));
  }
  select([], people, 0.1, 2, new Set());
  for (const actor of [commuter, resident]) {
    assert.equal(actor.camera(1), null);
    assert.ok(actor.assets.meshes.every((m) => !m.isEnabled()));
  }
});

test('A walker returning to a near slot every frame still alternates both legs', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const commuter = await loadCivilian(scene, 'commuter', new Uint8Array(file));
  const walker = { travel: 0, scale: 1.07 };
  const leg = (side) =>
    commuter.rig.bones.find((b) => b.name === 'Bip01 ' + side + ' Thigh').getTransformNode();
  const left = leg('L'),
    right = leg('R');
  commuter.mesh.scaling.setAll(walker.scale);
  const samples = [];
  for (let i = 0; i <= 20; i++) {
    walker.travel = (i * walker.scale * strideMetres) / 20;
    // Simulate the driver and inspection views alternating at every render.
    commuter.animate(i / 20, false, true, { travel: 0 });
    commuter.animate(i / 20, false, true, walker);
    samples.push([left, right].map((n) => n.rotationQuaternion.clone()));
  }
  for (const side of [0, 1]) {
    const angles = samples.map(([a, b]) =>
      [a, b][side].asArray().reduce((sum, v, j) => sum + v * samples[0][side].asArray()[j], 0)
    );
    assert.ok(Math.min(...angles.map(Math.abs)) < 0.99);
    assert.ok(Math.abs(angles.at(-1)) > 0.9999);
  }
  const fixed = left.rotationQuaternion.clone();
  commuter.animate(1, false, true, walker);
  assert.ok(left.rotationQuaternion.equalsWithEpsilon(fixed));
});
