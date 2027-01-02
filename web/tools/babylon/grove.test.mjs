import * as Geo from '../../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NullEngine, Scene } from '@babylonjs/core';
import { buildTrees } from '../../src/props.js';
import { grove, plantData } from '../../src/babylon/grove.js';

function plants() {
  const types = ['Tipa', 'Arce blanco', 'Cipres calvo', 'Fresno americano'];
  const trees = types.map((kind, i) => [-116 + i * 25, 188, 15, 8, 3, kind, 3.4]);
  const map = () => new Geo.Raster({});
  return buildTrees(
    trees,
    { default: [0.12, 0.24, 0.07] },
    {
      terminal: true,
      foliage: { ash: map(), oak: map(), pine: map() },
      bark: { map: map(), normalMap: map(), roughnessMap: map(), aoMap: map() },
    },
    'summer'
  );
}

test('Buceo trunks and forked sprays stay inside the crown survey and preserve far budgets', () => {
  for (const source of plants()) {
    const near = source.userData.instanceLOD.near;
    const data = plantData(source, near);
    const count = data.positions.length / 3;
    assert.ok(data.positions.every(Number.isFinite));
    assert.ok(data.normals.every(Number.isFinite));
    assert.equal(data.normals.length, 3 * count);
    assert.equal(data.uvs.length, 2 * count);
    assert.ok(data.indices.every((i) => i < count));
    if (near) assert.ok(data.indices.length > source.geometry.index.count);
    else assert.equal(data.indices.length, source.geometry.index.count);
    if (source.name === 'tree-trunks') continue;
    assert.equal(data.colors.length, count * 4);
    assert.ok(data.colors.every(Number.isFinite));
    for (let i = 0; i < count; i++) {
      const [x, y, z] = data.positions.subarray(3 * i, 3 * i + 3);
      assert.ok(Math.hypot(x, z) <= 1.0001 && Math.abs(y) <= 1);
    }
  }
});

test('Wind bends near leaves and palm tips while stems, origins and LOD ownership stay stable', (t) => {
  // Palm maps only require drawing methods. No browser or bitmap needed.
  const saved = globalThis.document;
  const ctx = {
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    stroke() {},
  };
  const engine = new NullEngine();
  const scene = new Scene(engine);
  t.after(() => {
    if (saved) globalThis.document = saved;
    else delete globalThis.document;
    engine.dispose();
  });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const palms = [
    [-116, 188, 15, 10, 0],
    [-116, 191, 15, 10, 1],
  ];
  const groups = grove(scene, { instances: plants(), palms }, () => ({}));
  const crowns = groups.filter((g) => g.leaves);
  for (const x of [-116, -31, 30, 500, -116]) {
    const count = crowns.reduce((n, g) => n + g.select(x, 188, 204), 0);
    assert.equal(count, x === 500 ? 0 : 6);
    assert.ok(crowns.every((g) => g.mesh.hasThinInstances));
  }
  for (const g of groups) {
    const mesh = g.mesh;
    const count = g.select(-116, 188, 204);
    assert.equal(mesh.isEnabled(), count > 0);
    const update = mesh.thinInstanceBufferUpdated;
    mesh.thinInstanceBufferUpdated = () => assert.fail('Repeated selection uploaded unchanged instances');
    assert.equal(g.select(-116, 188, 204), count);
    mesh.thinInstanceBufferUpdated = update;
    const vertex = () => mesh.getVerticesData('position').slice();
    g.sway(0.1);
    const before = vertex();
    g.sway(1.8);
    const after = vertex();
    if (g.leaves && g.near) {
      assert.notDeepEqual(after, before);
      if (mesh.name === 'palm-crowns') {
        const uv = mesh.getVerticesData('uv');
        for (let i = 0; i < uv.length / 2; i++) {
          if (uv[2 * i + 1] === 0)
            assert.deepEqual(after.slice(i * 3, i * 3 + 3), before.slice(i * 3, i * 3 + 3));
        }
      }
      g.sway(0.1);
      assert.deepEqual(vertex(), before);
    } else assert.deepEqual(after, before);
  }
  const trunk = groups.find((g) => g.near && g.mesh.name === 'tree-trunks').mesh;
  assert.equal(trunk.material.bumpTexture.gammaSpace, false);
  const near = groups.find((g) => g.near && g.mesh.name === 'palm-crowns');
  const far = groups.find((g) => !g.near && g.mesh.name === 'palm-crowns');
  assert.ok(far.mesh.getTotalIndices() < near.mesh.getTotalIndices() / 2);
});

test('Far trees keep the final camera buffers until submission, including turns and re-entry', async (t) => {
  const { rig } = await import('../../src/babylon/blocks.js');
  function setup(deferStatic, actors) {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    t.after(() => engine.dispose());
    const pilot = {
      instances: plants(),
      palms: [],
      ground: {},
      start: { axles: [1.4, 0.85], radius: 0.34 },
      integral: true,
      trackStatic: true,
      deferStatic,
      actors,
    };
    const model = rig(scene, pilot, () => ({}));
    const trunks = scene.meshes
      .filter((m) => m.name === 'tree-trunks')
      .sort((a, b) => a.getTotalIndices() - b.getTotalIndices());
    const far = trunks[0];
    const updates = [];
    const update = far.thinInstanceBufferUpdated.bind(far);
    far.thinInstanceBufferUpdated = (k) => {
      updates.push(k);
      update(k);
    };
    function place(x) {
      updates.length = 0;
      model.place({ x, y: 188, z: 15, roll: 0, heading: 0, pitch: 0, steer: 0, distance: 0, speed: 0 }, 0, 3);
      return updates.slice();
    }
    function state() {
      return [
        model.stats(),
        ...scene.meshes
          .filter((m) => m.name.startsWith('tree-'))
          .map((m) => {
            if (!m.isEnabled()) return null;
            const s = m._thinInstanceDataStorage;
            return [
              m.thinInstanceCount,
              ...[s.matrixData, s.previousMatrixData].map((a) => a.slice(0, m.thinInstanceCount * 16)),
              m.getBoundingInfo().boundingBox.minimum.asArray(),
              m.getBoundingInfo().boundingBox.maximum.asArray(),
            ];
          }),
      ];
    }
    return { place, state, model, updates };
  }
  const control = setup(false, {}),
    candidate = setup(true, {}),
    withoutActors = setup(true, null);
  const both = ['matrix', 'previousMatrix'];
  const hide = { skip: () => true };
  for (const x of [-215, -210, -210, 500, -209, -206]) {
    const base = control.place(x);
    assert.deepEqual(withoutActors.place(x), base);
    assert.deepEqual(candidate.place(x), x === -215 ? both : []);
    assert.deepEqual(candidate.model.stats(), control.model.stats());
    const view = x === -215 || x === -209 ? hide : undefined;
    for (const test of [control, candidate, withoutActors]) test.model.submitStatic(view);
    assert.deepEqual(candidate.state(), control.state());
    if (x === -210 && base.length) assert.deepEqual(candidate.updates, both);
  }
});

test('only rigid far trees opt into whole-batch single sun rejection', async (t) => {
  const { Matrix, Observable } = await import('@babylonjs/core');
  const { cascadeCulling } = await import('../../src/babylon/cascade-culling.js');
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  for (const trackStatic of [false, true]) {
    const scene = new Scene(engine);
    const groups = grove(scene, { instances: plants(), palms: [], trackStatic }, () => ({}));
    const trunks = groups.filter((g) => g.mesh.name === 'tree-trunks');
    const far = trunks.find((g) => !g.near);
    const near = trunks.find((g) => g.near);
    assert.ok(far.select(-190, 188, 204));
    assert.ok(near.select(-116, 188, 204));
    const meshes = [near.mesh, far.mesh];
    const counts = meshes.map((m) => m.thinInstanceCount);
    const map = { getRenderWidth: () => 2048, onAfterUnbindObservable: new Observable() };
    let transform = Matrix.Translation(1000, 0, 0);
    cascadeCulling({ getShadowMap: () => map, getTransformMatrix: () => transform }, true);
    const list = () => map.getCustomRenderList(0, meshes, 2).map((m) => m.uniqueId);
    assert.deepEqual(list(), [near.mesh.uniqueId]);
    transform = Matrix.Scaling(0.001, 0.001, 1);
    assert.deepEqual(list(), meshes.map((m) => m.uniqueId));
    assert.deepEqual(meshes.map((m) => m.thinInstanceCount), counts);
  }
});
