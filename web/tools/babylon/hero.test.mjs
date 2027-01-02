import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import { Material, NullEngine, Scene, Mesh } from '@babylonjs/core';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { rig } from '../../src/babylon/blocks.js';
import { assembleHero } from '../../src/babylon/hero.js';
import { damageAt } from '../../src/crash-damage.mjs';

test('GT sedan fits the existing axles, casts and steers without extra v3 shells', async () => {
  const data = await readFile(new URL('../../public/models/hero-sedan.glb', import.meta.url));
  const { parts: model } = assetStreams(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const { sedan } = CAR_TYPES;
    const { axles } = carContact(sedan);
    const pilot = { instances: [], start: { axles, radius: sedan.r } };
    const chassis = rig(scene, pilot);
    const casters = new Set();
    const shadow = { removeShadowCaster: (m) => casters.delete(m), addShadowCaster: (m) => casters.add(m) };
    for (const kind of ['contact', 'car-plate', 'car-paint', 'wheel', 'hub', 'cabin', 'seals']) {
      const m = new Mesh(kind, scene);
      chassis.parent(m);
      if (kind !== 'contact') casters.add(m);
    }
    const car = assembleHero(model, scene, pilot, shadow);
    assert.ok(car.triangles > 25000);
    // The glass shader replaces exactly two baked 224-triangle wiper blades.
    const body = model.find((m) => m.name === 'body').geometry;
    assert.equal(scene.getMeshByName('GT body').getTotalIndices(), body.index.array.length - 2 * 224 * 3);
    assert.equal(scene.getMeshByName('car-paint'), null);
    assert.ok(scene.getMeshByName('car-plate'));
    assert.ok(scene.getMeshByName('contact'));
    // The mirror used by sedan.js is centred at 1.276 m under the raked glass.
    assert.ok(scene.getMeshByName('cabin').scaling.y * (1.276 + 0.065 / 2) < 1.29);
    assert.equal(
      scene.meshes.filter((m) => m.name.startsWith('wheel') || m.name.startsWith('hub')).length,
      0
    );
    assert.ok(casters.has(scene.getMeshByName('GT paint')));
    const glass = scene.getMeshByName('GT glass').material;
    assert.equal(glass.sideOrientation, Material.CounterClockWiseSideOrientation);
    assert.ok(glass.backFaceCulling && glass.alpha < 1 && glass.needDepthPrePass);
    assert.ok(glass.clearCoat.isEnabled);
    assert.ok(glass.pluginManager.getPlugin('Coach finish'));
    assert.ok(!casters.has(scene.getMeshByName('GT glass')));
    assert.ok(![...casters].some((m) => m.isDisposed()));
    const tyres = scene.meshes.filter((m) => m.name.startsWith('GT tyre'));
    assert.equal(tyres.length, 4);
    const alloys = scene.meshes.filter((m) => m.name.startsWith('GT alloy'));
    assert.equal(alloys.length, 4);
    for (const tyre of tyres) {
      const rim = alloys.find((m) => m.parent === tyre.parent);
      assert.ok(rim);
      assert.equal(rim.getTotalVertices(), 1722);
      assert.equal(rim.getTotalIndices(), 1508 * 3);
      assert.equal(rim.material, alloys[0].material);
    }
    const alloy = model.find((m) => m.name === 'alloy').geometry;
    const { position, normal } = alloy.attributes;
    for (let i = 0; i < position.count; i++) {
      assert.ok(Math.hypot(position.getX(i), position.getY(i)) <= 0.236221);
      assert.ok(position.getZ(i) >= 0.025 && position.getZ(i) <= 0.101501);
      assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 0.0001);
    }
    // At the throat of each fork both flanks must face out of the
    // spoke. Inward-facing strips vanish on the near side at an angle.
    for (let pair = 0; pair < 5; pair++) {
      for (const offset of [922, 1022]) {
        const a = offset + pair * 160 + 24;
        const b = a + 20;
        const dx = position.getX(a) - position.getX(b);
        const dy = position.getY(a) - position.getY(b);
        assert.ok(normal.getX(a) * dx + normal.getY(a) * dy > 0);
        assert.ok(normal.getX(b) * dx + normal.getY(b) * dy < 0);
      }
    }
    const player = { x: -116, y: 188, z: 15, roll: 0, pitch: 0, steer: 0, heading: 0, distance: 0 };
    chassis.place(player, 0, 1);
    for (const tyre of tyres) {
      tyre.computeWorldMatrix(true);
      assert.ok(Math.abs(tyre.getBoundingInfo().boundingBox.minimumWorld.y) < 0.00001);
      assert.equal(Math.abs(tyre.parent.position.x), axles[0]);
    }
    chassis.place({ ...player, steer: 1, distance: 1 }, 1, 1);
    for (const { parent: axle } of tyres) {
      const expected = (axle.position.x > 0 ? 0.43 : 0) + (axle.position.z < 0 ? Math.PI : 0);
      assert.equal(axle.rotation.y, expected);
    }
    assert.ok(tyres.every((t) => Math.abs(t.parent.rotation.z) > 3));
    const rear = scene.getMeshByName('GT rear').material.emissiveColor;
    const day = rear.r;
    car.night(true);
    assert.ok(rear.r > 4 * day && rear.r <= 1);
    car.night(false);
    assert.equal(rear.r, day);
    const left = scene.getMeshByName('Left indicator');
    const right = scene.getMeshByName('Right indicator');
    for (const lens of [left, right]) {
      const box = lens.getBoundingInfo().boundingBox;
      assert.ok(box.minimum.x < -1.5 && box.maximum.x > 1.5);
      assert.ok(lens === left ? box.maximum.z < 0 : box.minimum.z > 0);
      assert.equal(lens.isEnabled(), false);
    }
    car.lighting({ lights: 'alta', flashing: 1, filament: 0.35 });
    assert.equal(left.material.alpha, 0.35);
    assert.ok(left.isEnabled() && !right.isEnabled());
    assert.ok(scene.getMeshByName('GT front').material.emissiveColor.r > 2);
    car.lighting({ lights: 'apagada', flashing: 2, braking: true });
    assert.ok(left.isEnabled() && right.isEnabled() && rear.r > 1);
    car.night(true);
    car.lighting({ lights: 'apagada', flashing: 0 });
    assert.equal(rear.r, day);
    assert.ok(!left.isEnabled() && !right.isEnabled());
  } finally {
    engine.dispose();
  }
});

test('drone and pedestrian reflections follow the surveyed slope below them, independent of parked car', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const ground = { heightAt: (x, y) => 5 + 0.02 * x - 0.035 * y };
  const model = rig(scene, { instances: [], start: { axles: [1, 0.7], radius: 0.3 }, ground });
  const driver = { x: 20, y: 70, z: 10, roll: 0, pitch: 0, heading: 1, steer: 0, distance: 0 };
  for (const mode of ['drone', 'walk']) {
    model.place(driver, 0, 1, { mode, x: -12, y: 100, z: 60 });
    assert.equal(model.focus.y, 45);
    assert.equal(model.center.y, -5);
    for (const [x, y] of [
      [-12, 100],
      [-5, 101],
      [-20, 112],
    ]) {
      const sample = model.center.clone().set(x + 116, ground.heightAt(x, y) - 15, 188 - y);
      assert.ok(Math.abs(model.floor.signedDistanceTo(sample)) < 1e-6);
    }
  }
  model.place(driver, 0, 1);
  assert.ok(Math.abs(model.floor.signedDistanceTo(model.center)) < 1e-6);
});

test('GT floor turns up inside the valance and clears the diffuser', async () => {
  const data = await readFile(new URL('../../public/models/hero-sedan.glb', import.meta.url));
  const { parts } = assetStreams(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  const { position, normal } = parts.find((m) => m.name === 'body').geometry.attributes;
  let rear = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getX(i) > -1.8 || normal.getY(i) > -0.99 || position.getY(i) > 0.3) continue;
    rear++;
    assert.ok(position.getY(i) > 0.25 && Math.abs(position.getZ(i)) < 0.61);
  }
  assert.equal(rear, 3);
});

test('contact shade follows individual loads, airborne wheels and diagonal kerb travel', async () => {
  const { tyreShade } = await import('../../src/babylon/tyre-shade.js');
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const root = new Mesh('Car', scene);
    const place = tyreShade(root, [1.3, 0.74]);
    place({ wheelTwist: 0.03, wheelAir: [0, 0, 0.12, 0], wheelLoad: [0.12, 0.4, 0.18, 0.3] });
    const mesh = root.getChildMeshes()[0],
      n = mesh.getTotalVertices() / 4;
    const colors = mesh.getVerticesData('color'),
      positions = mesh.getVerticesData('position');
    assert.ok(colors[3] < colors[4 * n + 3]);
    assert.equal(colors[8 * n + 3], 0);
    assert.ok(Math.abs(positions[1] - positions[n * 3 + 1] - 0.06) < 1e-6);
  } finally {
    engine.dispose();
  }
});

test('GT bumper shading keeps the authored mesh and survives rear damage and repair', async () => {
  const bytes = await readFile(new URL('../../public/models/hero-sedan.glb', import.meta.url));
  const { parts } = assetStreams(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const { attributes, index } = parts.find((p) => p.name === 'paint').geometry;
  const source = attributes.normal.array.slice();
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const { sedan } = CAR_TYPES;
    const pilot = {
      vehicle: 'gt',
      instances: [],
      start: { axles: carContact(sedan).axles, radius: sedan.r },
    };
    rig(scene, pilot);
    const car = assembleHero(parts, scene, pilot, { addShadowCaster() {}, removeShadowCaster() {} });
    const paint = scene.getMeshByName('GT paint');
    const positions = paint.getVerticesData('position').slice();
    const normals = paint.getVerticesData('normal').slice();
    assert.deepEqual(positions, attributes.position.array);
    assert.equal(paint.getTotalIndices(), index.array.length);
    assert.deepEqual(attributes.normal.array, source);
    let lip = false,
      recess = false;
    for (let i = 0; i < normals.length; i += 3) {
      const delta = normals[i + 1] - source[i + 1];
      if (!delta) continue;
      assert.ok(positions[i] < -1.89 && positions[i + 1] < 0.65);
      assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-5);
      lip ||= delta > 0.2;
      recess ||= delta < -0.1;
    }
    assert.ok(lip && recess);
    car.suspend({ damage: damageAt(undefined, -2, 0.42, 12) });
    assert.notDeepEqual(paint.getVerticesData('position'), positions);
    assert.notDeepEqual(paint.getVerticesData('normal'), normals);
    car.suspend({});
    assert.deepEqual(paint.getVerticesData('position'), positions);
    assert.deepEqual(paint.getVerticesData('normal'), normals);
  } finally {
    engine.dispose();
  }
});
