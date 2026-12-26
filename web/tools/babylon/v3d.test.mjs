import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Mesh, Scene, NullEngine, TransformNode } from '@babylonjs/core';
import { loadV3D } from '../../src/babylon/v3d.js';

function district(t) {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const player = new TransformNode('Player', scene);
  const shell = new TransformNode('Suspension', scene);
  shell.parent = player;
  const previous = new Mesh('car-paint', scene);
  previous.parent = shell;
  const contact = new Mesh('contact', scene);
  contact.parent = player;
  const casters = new Set([previous]);
  const shadow = {
    addShadowCaster: (m) => casters.add(m),
    removeShadowCaster: (m) => casters.delete(m),
  };
  const pilot = { hero: {}, start: { shape: 'sedan' } };
  return { pilot, scene, shadow, player, shell, previous, contact, casters };
}

test('V3D keeps the original sedan, contact and shadows when the model is missing', async (t) => {
  const { pilot, scene, shadow, previous, contact, casters } = district(t);
  const before = pilot.hero;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(loadV3D(pilot, 'taxi', shadow, scene), /HTTP 404/);
  assert.equal(pilot.hero, before);
  assert.deepEqual(scene.meshes, [previous, contact]);
  assert.deepEqual([...casters], [previous]);
  pilot.start.shape = 'hatch';
  await assert.rejects(loadV3D(pilot, 'civil', shadow, scene), /sedan chassis/);
});

// Run both production GLBs when #394 is present, or supply its directory
// separately when reviewing the two branches together before merge.
const dir = process.env.V3D_DIR ?? fileURLToPath(new URL('../../../art/vehicles/', import.meta.url));
for (const key of ['civil', 'taxi']) {
  const path = join(dir, key + '-0.glb');
  if (!existsSync(path)) continue;
  test(
    key + ' attaches authored wheels to the unsprung chassis and keeps lights and suspension',
    async (t) => {
      const { pilot, scene, shadow, player, shell, previous, contact, casters } = district(t);
      t.mock.method(globalThis, 'fetch', async (url) => {
        assert.equal(url, './models/s21/' + key + '-0.glb');
        return new Response(await readFile(path));
      });
      const hero = await loadV3D(pilot, key, shadow, scene);
      assert.ok(previous.isDisposed());
      assert.equal(contact.parent, player);
      assert.equal(hero.variant, key);
      assert.ok(hero.triangles > 0);
      assert.equal(casters.has(previous), false);
      assert.equal(casters.has(scene.getMeshByName('car-glass')), false);
      assert.equal(casters.has(scene.getMeshByName('car-paint')), true);
      const hub = scene.getMeshByName('FrontLeft');
      assert.equal(hub.parent, player);
      assert.equal(scene.getMeshByName('car-paint').parent.parent, shell);
      hero.suspend({ distance: 0.31, steer: 1, bodyRoll: 0.1, braking: true });
      const rot = hub.rotationQuaternion.toEulerAngles();
      assert.ok(Math.abs(rot.y - 0.43) < 1e-5 && Math.abs(rot.z + 1) < 1e-5);
      assert.equal(shell.rotation.x, 0.1);
      const tail = scene.getMeshByName('Tail').material.emissiveColor;
      assert.ok(tail.r > 1);
      hero.suspend({ distance: -0.31, steer: 0, braking: false });
      assert.ok(Math.abs(hub.rotationQuaternion.toEulerAngles().z - 1) < 1e-5);
      assert.ok(tail.r < 0.5);
      hero.night(true);
      assert.ok(tail.r > 0.5);
      await assert.rejects(loadV3D(pilot, key, shadow, scene), /sedan chassis/);
    }
  );
}
