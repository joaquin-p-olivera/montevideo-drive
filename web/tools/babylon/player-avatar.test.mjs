import { playerClearance } from './player-clearance.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NullEngine, Scene } from '@babylonjs/core';
import { catalog } from '../../src/babylon/cast.js';
import { urbanCast } from '../../src/babylon/urban-cast.js';
import { playerAvatar } from '../../src/babylon/explore.js';

test('Play keeps one independent 80-bone F08 through exit, motion, camera occlusion and restore', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const read = (path) => readFileSync(new URL('../../../art/characters/' + path, import.meta.url));
  const files = new Map([
    ['./babylon/diversity/cast.json', 'diversity/cast.json'],
    ['./babylon/diversity/0/f08.glb.gz', 'crowd/assets/f08.glb.gz'],
  ]);
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => new Response(read(files.get(url))));
  const cast = await urbanCast(scene);
  const actor = await cast.loadPlayer();
  const sibling = await cast.loadPlayer({ backpack: true });
  assert.ok(!actor.entry.wear.includes('pack'));
  assert.equal(actor.accessories.length, 0);
  assert.ok(sibling.entry.wear.includes('pack'));
  assert.equal(sibling.accessories.length, 1);
  assert.notEqual(actor.rig, sibling.rig);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(actor.entry.key, 'f08');
  const avatar = playerAvatar(actor);
  const hair = actor.assets.meshes.find((m) => m.material?.name === 'hair');
  const scalp = Array.from(hair.getVerticesData('position'));
  const equipped = playerAvatar(sibling);
  const bag = sibling.accessories[0];
  const rest = bag.position.clone();
  assert.equal(actor.rig.bones.length, 80);
  assert.equal(actor.motionKey, 'resident');

  assert.equal(actor.mesh.isEnabled(), false);
  const walker = {
    pos: { x: -116, y: 188, z: 15 },
    speed: 0,
    heading: 0,
    grounded: true,
    physics: { floorAt: () => 15 },
  };
  avatar.mesh.visible = true;
  avatar.update(walker, 0);
  equipped.update(walker, 0);
  avatar.sync();
  assert.ok(actor.mesh.isEnabled());
  assert.deepEqual(actor.mesh.position.asArray(), [0, 0, 0]);
  const joint = (name) =>
    actor.assets.transformNodes.find((n) => n.name === 'Bip01 ' + name).rotationQuaternion.asArray();
  const idle = joint('Head');
  const step = (speed) => {
    walker.speed = speed;
    for (let i = 0; i < 30; i++) {
      walker.pos.x += speed / 60;
      avatar.update(walker, 1 / 60);
      equipped.update(walker, 1 / 60);
    }
  };
  step(0);
  assert.notDeepEqual(joint('Head'), idle);
  const leg = joint('L Thigh');
  step(1.65);
  assert.notDeepEqual(joint('L Thigh'), leg);
  step(5.4);
  const moving = hair.getVerticesData('position');
  let tips = 0;
  for (let i = 0; i < scalp.length; i += 3) {
    const delta = Math.hypot(scalp[i] - moving[i], scalp[i + 2] - moving[i + 2]);
    if (scalp[i + 1] >= 1.55) assert.equal(delta, 0);
    tips = Math.max(tips, delta);
  }
  assert.ok(tips > 0.003 && tips < 0.04);
  assert.ok(!bag.position.equals(rest));
  assert.ok(Math.abs(actor.mesh.position.x - 3.525) < 1e-8);
  walker.grounded = false;
  walker.pos.z += 0.6;
  step(0);
  assert.ok(Math.abs(actor.mesh.position.y - 0.6) < 1e-8);
  avatar.mesh.visible = false;
  avatar.sync();
  assert.equal(actor.mesh.isEnabled(), false);
  walker.grounded = true;
  walker.pos = { x: 20, y: 5, z: 15 };
  walker.heading = 1.1;
  avatar.mesh.visible = true;
  avatar.update(walker, 0);
  equipped.update(walker, 0);
  avatar.sync();
  assert.deepEqual(actor.mesh.position.asArray(), [136, 0, 183]);
  assert.equal(actor.mesh.rotation.y, 1.1);
  assert.ok(joint('L Thigh').every(Number.isFinite));
  assert.deepEqual(Array.from(hair.getVerticesData('position')), scalp);
  assert.ok(bag.position.equals(rest));
  assert.equal(scene.skeletons.length, 2);
  assert.equal(sibling.mesh.isEnabled(), false);
  for (const [profile, result] of Object.entries(playerClearance(actor, avatar))) {
    assert.ok(result.maxPenetrationMm < 3, profile + ': toe sinks into ground');
    assert.ok(result.contacts >= 10, profile + ': missing ground contact');
  }
  // The same cached catalog entry must still dress the F08 pedestrians.
  const npc = await (await catalog(scene))(4);
  assert.ok(npc.entry.wear.includes('pack'));
  assert.notEqual(actor.entry, npc.entry);
});
