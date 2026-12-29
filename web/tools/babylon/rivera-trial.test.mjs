import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { cloudField } from '../../src/babylon/rivera-sky.js';
import { assembleHero } from '../../src/babylon/hero.js';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { rig } from '../../src/babylon/blocks.js';

test('Rivera trial preserves GT contact, steering, brake lights and outward rims', async (t) => {
  const bytes = gunzipSync(
    await readFile(new URL('../../public/models/buceo/concept.glb.gz', import.meta.url))
  );
  const { parts } = assetStreams(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const { sedan } = CAR_TYPES;
  const { axles } = carContact(sedan);
  const pilot = { instances: [], riveraTrial: true, riveraDetail: true, start: { axles, radius: sedan.r } };
  const chassis = rig(scene, pilot);
  const shadow = { addShadowCaster() {}, removeShadowCaster() {} };
  const car = assembleHero(parts, scene, pilot, shadow);
  assert.ok(car.triangles > 75648 && car.triangles < 200000);
  const glass = scene.getMeshByName('GT glass').material;
  assert.ok(glass.twoSidedLighting && !glass.backFaceCulling && glass.needDepthPrePass);
  assert.ok(glass.alpha < 0.8 && glass.pluginManager.getPlugin('Coach finish'));
  const tyres = scene.meshes.filter((m) => m.name.startsWith('GT tyre'));
  const rims = scene.meshes.filter((m) => m.name.startsWith('GT alloy'));
  assert.equal(tyres.length, 4);
  assert.equal(rims.length, 4);
  const player = { x: -116, y: 188, z: 15, heading: 0, pitch: 0, roll: 0, distance: 0, steer: 0 };
  chassis.place(player, 0, 1);
  for (const tyre of tyres) {
    tyre.computeWorldMatrix(true);
    assert.ok(Math.abs(tyre.getBoundingInfo().boundingBox.minimumWorld.y) < 0.005);
  }
  const rear = scene.getMeshByName('GT rear').material.emissiveColor;
  const day = rear.r;
  chassis.place({ ...player, distance: 4.7, steer: 1, braking: true, bodyRoll: 0.05 }, 1, 1);
  assert.ok(rear.r > day);
  for (const rim of rims) {
    const normal = Vector3.TransformNormal(new Vector3(0, 0, -1), rim.computeWorldMatrix(true));
    assert.ok(normal.z * Math.sign(rim.parent.position.z) > 0.9);
    assert.ok(Math.abs(rim.parent.rotation.z) > 10);
    assert.equal(Math.abs(normal.x) > 0.1, rim.parent.position.x > 0);
  }
});

test('HDR sky has clear patches and cloud detail above the cropped horizon', async () => {
  const input = await readFile(
    new URL('../../public/textures/rivera/blouberg_sunrise_2_1k.hdr', import.meta.url)
  );
  const { data, width, height } = cloudField(input);
  assert.deepEqual([width, height, data.length], [1024, 512, 4 * 1024 * 512]);
  const row = data.slice(4 * width * 320, 4 * width * 321).filter((_, i) => i % 4 === 0);
  assert.ok(Math.max(...row) > 220 && Math.min(...row) < 30);
});
