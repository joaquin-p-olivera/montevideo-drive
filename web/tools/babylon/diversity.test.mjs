import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Scene, NullEngine, Vector3 } from '@babylonjs/core';
import { catalog, pairIndex } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { restingRicardo } from '../../src/babylon/rest.js';
import { nearWalkers } from '../../src/babylon/people.js';
import { urbanCast } from '../../src/babylon/urban-cast.js';
import { socialRig } from '../../src/babylon/social.js';
import { publishCast } from './diversity-assets.mjs';

test('only explicit cast pairs replace the original two slots', () => {
  for (const v of [null, '', '02', '-1', '16', '0.1', 'foo']) assert.equal(pairIndex(v, 'commuter'), null);
  for (let i = 0; i < 16; i++) {
    assert.equal(pairIndex(String(i), 'commuter'), i * 2);
    assert.equal(pairIndex(String(i), 'resident'), i * 2 + 1);
  }
});

test('published cast shares one atlas per group and keeps its animated rig through LODs', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'reparto-'));
  const engine = new NullEngine();
  t.after(async () => {
    engine.dispose();
    await rm(tmp, { recursive: true, force: true });
  });
  await publishCast(join(tmp, 'babylon/diversity'));
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await readFile(join(tmp, path))));
  const ids = new Set();
  for (let page = 0; page < 4; page++) {
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const get = await catalog(scene);
    let shared;
    const pair = [];
    let round;
    for (let i = 0; i < 8; i++) {
      const look = await get(page * 8 + i);
      const { entry } = look;
      ids.add(entry.key);
      shared ??= look.materials;
      assert.equal(shared, look.materials);
      const key = i % 2 ? 'resident' : 'commuter';
      const p = await loadCivilian(scene, key, null, look);
      assert.equal(p.stats().bones, 80);
      const body = p.assets.meshes.find((m) => m.material === look.materials.body);
      assert.equal(body.hasVertexAlpha, false, 'contact shadows keep body opaque');
      const colors = body.getVerticesData('color');
      assert.ok(colors && colors.length >= body.getTotalVertices() * 3);
      // The original body stores baked occlusion. M09's eight distant
      // vertices store RGB cloth tint instead, checked separately below.
      const stride = colors.length / body.getTotalVertices();
      const ao = entry.key === 'm09' ? colors.slice(0, 4252 * stride) : colors;
      assert.ok(ao.every((v) => v >= 0.37 && v <= 1) && ao.some((v) => v < 0.8));
      const original = p.accessories.map((m) => Array.from(m.getIndices()));
      const rig = socialRig(p, p.motionKey);
      assert.ok(rig);
      checkExpression(p, rig);
      pair.push(rig);
      if (pair.length === 2) {
        const [a, b] = pair;
        b.mesh.position.x = 0.84;
        b.mesh.rotation.y = Math.PI;
        round ??= a.create(scene);
        for (const time of [2.2, 4.5, 7.5, 10.6, 12.2]) {
          a.listen(time);
          b.listen(time);
          round.pose(a, b, { social: 14, pause: 14 - time });
          const cup = scene.getMeshByName('Mate');
          assert.ok(cup.isEnabled());
          if (time === 7.5) {
            const straw = scene.getMeshByName('Bombilla');
            const tip = Vector3.TransformCoordinates(
              new Vector3(0, 0.1945, 0),
              straw.computeWorldMatrix(true)
            );
            assert.ok(Vector3.Distance(tip, b.lip()) < 0.001);
          }
        }
        round.hide();
        pair.length = 0;
      }
      assert.equal(p.accessories.length > 0, entry.wear.length > 0);
      p.animate(0.1, false, true, { travel: 0.1 });
      for (const [distance, lod] of [
        [1, 0],
        [14, 1],
        [28, 2],
        [1, 0],
      ]) {
        assert.equal(p.detail(distance), lod);
        assert.equal(p.stats().triangles, entry.triangles[lod]);
        const packs = {
          m09: [[7426, 3069, 850], 1.14126905, 0.01342617, -0.16439062, -0.351],
          m01: [[7440, 3125, 911], 1.1431334, 0.02608, -0.14381258, -0.351],
          f08: [[8276, 3523, 1053], 1.07342715, -0.013322, -0.18462214, -0.33968228],
          m05: [[7836, 3263, 934], 1.1379093, 0.01984465, -0.16410519, -0.36],
        };
        if (packs[entry.key]) {
          const [triangles, radius, z, near, far] = packs[entry.key];
          const roll = entry.key === 'm05';
          const vertices = roll ? 20 : 8;
          assert.equal(p.assets.meshes.filter((m) => m.skeleton).length, 2);
          assert.equal(p.accessories.length, roll ? 2 : 1);
          assert.equal(p.stats().triangles, triangles[lod]);
          // Original rig sphere at all LODs, pack box only in the far stream.
          const { boundingSphere, boundingBox } = body.getBoundingInfo();
          assert.ok(Math.abs(boundingSphere.radius - radius) < 1e-5);
          assert.ok(Math.abs(boundingSphere.center.z - z) < 1e-5);
          assert.ok(Math.abs(boundingBox.minimum.z - (lod === 2 ? far : near)) < 1e-5);
          const ids = body.getIndices();
          const start = body.getTotalVertices() - vertices;
          const pack = ids.filter((i) => i >= start);
          assert.equal(pack.length, lod === 2 ? (roll ? 96 : 36) : 0);
          if (lod === 2) {
            assert.equal(pack.filter((i) => i >= start + 8).length, roll ? 60 : 0);
            if (entry.key === 'm09') {
              assert.equal(start, 4252);
              for (const id of new Set(pack)) {
                const offset = id * stride;
                const rgb = Array.from(colors.slice(offset, offset + 3), (v) => Math.round(v * 255));
                assert.deepEqual(rgb, [0, 32, 119]);
              }
            }
            const positions = body.getPositionData(true);
            const joints = body.getVerticesData('matricesIndices');
            const weights = body.getVerticesData('matricesWeights');
            assert.equal(new Set(pack).size, vertices);
            for (const id of new Set(pack)) {
              assert.ok(id < body.getTotalVertices());
              const point = Vector3.FromArray(positions, id * 3);
              assert.ok(Vector3.Distance(point, boundingSphere.center) < boundingSphere.radius);
              assert.equal(p.rig.bones.find((b) => b.getIndex() === joints[id * 4]).name, 'Bip01 Spine2');
              assert.equal(weights[id * 4], 1);
            }
          }
        }
        for (const [j, m] of p.accessories.entries()) {
          const ids = Array.from(m.getIndices());
          assert.ok(ids.length > 0 && ids.length % 3 === 0 && ids.every((v) => v < m.getTotalVertices()));
          if (lod === 0) assert.deepEqual(ids, original[j]);
          if (lod === 1 && m.metadata?.outfitDetail) assert.ok(ids.length < original[j].length);
          assert.equal(m.isEnabled(), lod < 2);
          assert.ok(m.computeWorldMatrix(true).asArray().every(Number.isFinite));
        }
      }
    }
    scene.dispose();
  }
  assert.equal(ids.size, 32);
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  // The shared F08 file must also work for the unencumbered Play avatar.
  const cast = await urbanCast(scene);
  const player = await cast.loadPlayer();
  const equipped = await cast.loadPlayer({ backpack: true });
  for (const lod of [2, 0, 1, 2, 1]) {
    for (const actor of [player, equipped]) {
      actor.detail(42, lod);
      const body = actor.assets.meshes.find((m) => m.material?.name === 'body');
      const wearsPack = actor === equipped && lod === 2;
      const indices = body.getIndices().filter((i) => i >= body.getTotalVertices() - 8);
      assert.equal(indices.length, wearsPack ? 36 : 0);
      assert.equal(body.getBoundingInfo().minimum.z < -0.3, wearsPack);
      assert.equal(actor.stats().triangles, actor.entry.triangles[lod]);
    }
  }
  const rest = await restingRicardo(scene);
  assert.equal(rest.actor.entry.name, 'Ricardo');
  // Resting Ricardo shares the rig, but leaves the bag beside his mattress.
  for (const lod of [0, 1, 2, 1, 0]) {
    rest.actor.detail(40, lod);
    const body = rest.actor.assets.meshes.find((m) => m.material?.name === 'body');
    assert.equal(rest.actor.stats().triangles, [7836, 3263, 902][lod]);
    assert.ok(body.getIndices().every((i) => i < body.getTotalVertices() - 20));
    assert.ok(Math.abs(body.getBoundingInfo().minimum.z + 0.16410519) < 1e-5);
    assert.equal(rest.pack.parent, rest.root);
    assert.equal(rest.pack.isEnabled(false), lod < 2);
  }
  const get = await catalog(scene);
  const commuter = await loadCivilian(scene, 'commuter', null, await get(31));
  const select = nearWalkers(scene, { commuter, resident: { ...rest.actor, rest } });
  const people = {
    people: [{}, { travel: 0, scale: 1, social: 14 }],
    torso: { instanceMatrix: { array: new Float32Array(16) } },
    feet: { instanceMatrix: { array: new Float32Array(32) } },
  };
  const slots = [
    { i: 0, id: 1, d: 1, idle: true },
    { i: 1, id: 0, d: 2, idle: true },
  ];
  const chest = rest.actor.assets.transformNodes.find((n) => n.name === 'Bip01 Spine2');
  const initial = chest.scaling.clone();
  const pose = rest.actor.mesh.position.clone();
  assert.equal(select(slots, people, 1, 2, new Set()), 1);
  assert.ok(!initial.equals(chest.scaling));
  assert.ok(pose.equals(rest.actor.mesh.position));
  assert.ok(rest.bed.isEnabled());
  select([], people, 2, 0, new Set());
  assert.ok(!rest.bed.isEnabled());
  scene.dispose();
});

function checkExpression(actor, rig) {
  const nodes = new Map(actor.assets.transformNodes.map((n) => [n.name, n]));
  const node = (name) => nodes.get('Bip01 ' + name);
  const lid = node('LEyeBlinkTop');
  const foot = node('L Foot');
  const corner = node('LMouthCorner');
  const eyebrow = node('RInnerEyebrow');
  const stride =
    ((actor.motionKey === 'resident' ? 1.45652 : 1.21404) * actor.entry.height) / actor.entry.bind;
  const step = () => actor.animate(2, false, true, { travel: stride * 0.25 });
  actor.pose('walk', 0.25, 'wait', 0, 0);
  const planted = foot.computeWorldMatrix(true).getTranslation();
  const shoulder = node('L Clavicle').rotationQuaternion.clone();
  step();
  assert.ok(Vector3.Distance(planted, foot.computeWorldMatrix(true).getTranslation()) < 0.0001);
  assert.ok(!shoulder.equalsWithEpsilon(node('L Clavicle').rotationQuaternion, 0.00001));
  const head = node('Head').rotationQuaternion.clone();
  const lidPosition = lid.position.clone();
  step();
  assert.ok(head.equalsWithEpsilon(node('Head').rotationQuaternion, 1e-6));
  actor.animate(2, false, true, { travel: stride * 0.69 });
  assert.ok(lidPosition.equalsWithEpsilon(lid.position, 1e-6));
  const open = lid.position.x;
  let lowest = open;
  for (let i = 0; i < 30; i++) {
    rig.listen(i * 0.05);
    lowest = Math.min(lowest, lid.position.x);
  }
  assert.ok(open - lowest > 0.006, 'eyelid closes independently of stride');
  rig.listen(1.5);
  const neutral = corner.position.x;
  const rest = eyebrow.position.x;
  rig.talk(1.5, 0.9, 0);
  assert.ok(corner.position.x > neutral);
  rig.listen(1.5);
  rig.talk(1.5, 0.9, 0, true);
  assert.ok(corner.position.x < neutral && eyebrow.position.x < rest);
  rig.listen(1.5);
  assert.equal(corner.position.x, neutral);
  const hair = actor.assets.meshes.find((m) => m.material?.name === 'hair');
  if (hair) {
    const normals = hair.getVerticesData('normal');
    for (let i = 0; i < normals.length; i += 3)
      assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 0.0001);
  }
}
