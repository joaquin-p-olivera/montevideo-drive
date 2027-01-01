import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { cloudField } from '../../src/babylon/rivera-sky.js';
import { assembleHero } from '../../src/babylon/hero.js';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { damageAt } from '../../src/crash-damage.mjs';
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

test('Rivera HDR resampling avoids repeated sky rows and clamps below the horizon', async () => {
  const input = await readFile(
    new URL('../../public/textures/rivera/blouberg_sunrise_2_1k.hdr', import.meta.url)
  );
  const { data, width, height } = cloudField(input);
  const row = (y) => data.subarray((height - y - 1) * width * 4, (height - y) * width * 4);
  // This HDR has detail throughout the upper hemisphere. Nearest rounding
  // repeats 54 entire scanlines when stretching its cropped latitude range.
  for (let y = 1; y < height / 2; y++) {
    assert.ok(
      row(y).some((value, i) => value !== row(y - 1)[i]),
      `repeated HDR row at ${y}`
    );
  }
  const horizon = row(height / 2);
  for (let y = height / 2 + 1; y < height; y++) assert.deepEqual(row(y), horizon);
});

test('Play concept apron keeps the canopy, sill and mesh intact through rear damage and repair', async (t) => {
  const bytes = gunzipSync(
    await readFile(new URL('../../public/models/buceo/concept.glb.gz', import.meta.url))
  );
  const { parts } = assetStreams(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const { attributes, index } = parts.find((p) => p.name === 'roof').geometry;
  const original = attributes.normal.array.slice();
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const { sedan } = CAR_TYPES;
  const pilot = {
    vehicle: 'gt',
    instances: [],
    riveraTrial: true,
    riveraDetail: true,
    stablePlay: true,
    start: { axles: carContact(sedan).axles, radius: sedan.r },
  };
  rig(scene, pilot);
  const car = assembleHero(parts, scene, pilot, { addShadowCaster() {}, removeShadowCaster() {} });
  const roof = scene.getMeshByName('GT roof');
  const positions = roof.getVerticesData('position').slice();
  const normals = roof.getVerticesData('normal').slice();
  const colors = roof.getVerticesData('color');
  assert.deepEqual(positions, attributes.position.array);
  assert.deepEqual(attributes.normal.array, original);
  assert.equal(roof.getTotalIndices(), index.array.length);
  let raised = false,
    recessed = false;
  for (let i = 0; i < normals.length; i += 3) {
    const delta = normals[i + 1] - original[i + 1];
    if (
      positions[i] >= -1.69 ||
      positions[i + 1] >= 0.36 ||
      positions[i + 1] <= 0.18 ||
      original[i] >= -0.65
    ) {
      for (let j = 0; j < 3; j++) assert.equal(normals[i + j], original[i + j]);
      assert.equal(colors[(4 * i) / 3], Math.fround(attributes.color.getX(i / 3)));
      continue;
    }
    assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-5);
    raised ||= delta > 0.25;
    recessed ||= delta < -0.08;
  }
  assert.ok(raised && recessed);
  car.suspend({ damage: damageAt(undefined, -2, 0.35, 12) });
  assert.notDeepEqual(roof.getVerticesData('position'), positions);
  assert.notDeepEqual(roof.getVerticesData('normal'), normals);
  car.suspend({});
  assert.deepEqual(roof.getVerticesData('position'), positions);
  assert.deepEqual(roof.getVerticesData('normal'), normals);
});
