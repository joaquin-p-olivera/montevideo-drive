import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Material, NullEngine, Scene, Mesh } from '@babylonjs/core';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { rig } from '../../src/babylon/blocks.js';
import { installHero } from '../../src/babylon/hero.js';
import { gameSession } from '../../src/babylon/session.js';
import { vehicleShape } from '../../src/babylon/vehicles.js';

test('desktop remembers the taxi separately from the simulation body', () => {
  const memory = new Map();
  const storage = () => ({
    getItem: (key) => memory.get(key),
    setItem: (key, value) => memory.set(key, value),
  });
  gameSession(new URLSearchParams('vehicle=taxi'), storage).session.remember();
  const { settings } = gameSession(new URLSearchParams(), storage);
  assert.equal(settings.vehicle, 'taxi');
  assert.equal(vehicleShape(settings.vehicle), 'sedan');
  assert.equal(gameSession(new URLSearchParams('vehicle=gt'), storage).settings.vehicle, 'gt');
});

test('taxi GLB uses the four sedan pivots, shared atlas and independent stop lamps', async (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  const { sedan } = CAR_TYPES;
  const pilot = {
    vehicle: 'taxi',
    instances: [],
    start: { axles: carContact(sedan).axles, radius: sedan.r },
  };
  const chassis = rig(scene, pilot);
  for (const name of ['wheel', 'contact', 'car-plate', 'car-glass', 'cabin'])
    chassis.parent(new Mesh(name, scene));
  const source = await readFile(new URL('../../public/models/elysee-taxi.glb', import.meta.url));
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, './models/elysee-taxi.glb');
    return new Response(source);
  });
  const hero = await installHero(scene, pilot, { removeShadowCaster() {}, addShadowCaster() {} });
  const part = (name) => scene.getMeshByName('C-Elysée ' + name);
  assert.ok(scene.getMeshByName('contact'));
  for (const old of ['wheel', 'car-plate', 'car-glass', 'cabin'])
    assert.equal(scene.getMeshByName(old), null);
  assert.ok(part('Paint').material.albedoTexture);
  const glass = part('Glass').material;
  assert.equal(glass.sideOrientation, Material.CounterClockWiseSideOrientation);
  assert.ok(glass.backFaceCulling && glass.alpha < 1 && glass.needDepthPrePass);
  assert.ok(glass.clearCoat.isEnabled);
  assert.ok(glass.pluginManager.getPlugin('Coach finish'));
  assert.equal(part('Dispatch').material.emissiveTexture, part('Paint').material.albedoTexture);
  const player = {
    x: -116,
    y: 188,
    z: 15,
    heading: 0,
    pitch: 0,
    roll: 0,
    steer: 0,
    distance: 0,
    lights: 'apagada',
  };
  chassis.place(player, 0, 1);
  const wheels = ['RearLeft', 'RearRight', 'FrontLeft', 'FrontRight'].map(part);
  assert.equal(new Set(wheels.map((w) => w.parent)).size, 4);
  for (const wheel of wheels) {
    wheel.computeWorldMatrix(true);
    assert.ok(Math.abs(wheel.getBoundingInfo().boundingBox.minimumWorld.y) < 0.001);
  }
  chassis.place({ ...player, steer: 0.5, distance: 0.31, braking: true, flashing: 1 }, 1, 1);
  for (const wheel of wheels) {
    assert.equal(Math.abs(wheel.parent.rotation.z), 1);
    assert.equal(
      wheel.parent.rotation.y,
      (wheel.name.endsWith('Left') ? Math.PI : 0) + (wheel.name.includes('Front') ? 0.215 : 0)
    );
  }
  assert.ok(part('Tail').material.emissiveColor.r > 1);
  const left = scene.getMeshByName('Left indicator'),
    right = scene.getMeshByName('Right indicator');
  assert.ok(left.isEnabled() && !right.isEnabled());
  hero.lighting({ lights: 'apagada', flashing: 2, filament: 0.4, braking: true });
  assert.equal(left.material.alpha, 0.4);
  assert.equal(right.material.emissiveTexture, left.material.emissiveTexture);
  assert.ok(left.material.diffuseTexture.hasAlpha);
  assert.ok(part('Tail').material.emissiveColor.r > 1);
  hero.lighting({ lights: 'alta', flashing: 2 });
  assert.ok(right.isEnabled() && left.isEnabled());
  assert.ok(part('Lights').material.emissiveColor.r > 2);
  for (const lens of [left, right]) {
    const uv = lens.getVerticesData('uv');
    assert.equal(uv.length, lens.getTotalVertices() * 2);
    assert.ok(uv.every(Number.isFinite));
    const box = lens.getBoundingInfo().boundingBox;
    assert.ok(box.minimum.x < -1.5 && box.maximum.x > 1.5);
  }
});
