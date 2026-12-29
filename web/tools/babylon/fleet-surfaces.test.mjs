import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Material, Mesh, NullEngine, PBRMaterial, Scene, VertexData } from '@babylonjs/core';
import { rig } from '../../src/babylon/blocks.js';
import { finishPlayer } from '../../src/babylon/hero.js';
import { playerModel } from '../../src/babylon/vehicle-streams.js';
import { FleetSurface } from '../../src/babylon/fleet-surfaces.js';

for (const shape of ['sedan', 'hatch', 'suv', 'van']) {
  test(shape + ' keeps its original player meshes and reflects on the outer panes', async (t) => {
    const engine = new NullEngine();
    t.after(() => engine.dispose());
    const scene = new Scene(engine);
    const bytes = await readFile(
      new URL('../../public/models/buceo/' + shape + '-player.glb', import.meta.url)
    );
    const model = playerModel(Uint8Array.from(bytes).buffer, shape, true);
    const pilot = {
      vehicle: shape,
      instances: [],
      start: { axles: model.axles, radius: model.running.radius },
    };
    const chassis = rig(scene, pilot);
    const parts = {};
    for (const kind of ['paint', 'glass', 'front', 'rear']) {
      const mesh = (parts[kind] = new Mesh('car-' + kind, scene));
      mesh.material = new PBRMaterial(mesh.name, scene);
      const data = new VertexData();
      data.positions = model[kind].attributes.position.array;
      data.indices = model[kind].index.array;
      data.applyToMesh(mesh);
      chassis.parent(mesh);
    }
    const removed = [];
    const count = scene.meshes.length;
    const hero = finishPlayer(scene, pilot, { removeShadowCaster: (m) => removed.push(m) }, shape);
    assert.equal(scene.meshes.length, count + 2, 'only the two existing indicators are added');
    assert.deepEqual(removed, [parts.glass]);
    const mat = parts.glass.material;
    assert.equal(mat.sideOrientation, Material.CounterClockWiseSideOrientation);
    assert.ok(mat.backFaceCulling && mat.needDepthPrePass && mat.alpha < 1);
    assert.ok(mat.pluginManager.getPlugin('Fleet surface').glass);
    assert.equal(parts.paint.material.pluginManager.getPlugin('Fleet surface').glass, false);
    hero.lighting({ lights: 'alta', braking: true });
    assert.ok(parts.front.material.emissiveColor.r > 2 && parts.rear.material.emissiveColor.r > 1);
  });
}

test('bus glass reads the cabin opacity and current light without making extra textures', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const mat = new PBRMaterial('bus-glass', scene);
  const count = scene.textures.length;
  const film = new FleetSurface(mat, { bus: true, glass: true });
  const readings = [];
  for (const [light, alpha] of [
    [1, 0.87],
    [0.21, 0.12],
  ]) {
    mat.alpha = alpha;
    scene.environmentIntensity = light;
    film.bindForSubMesh({ updateFloat3: (...args) => readings.push(args) }, scene);
  }
  assert.deepEqual(readings, [
    ['fleetSky', 1, 0.87, 0],
    ['fleetSky', 0.21, 0.12, 0],
  ]);
  assert.equal(scene.textures.length, count);
});
