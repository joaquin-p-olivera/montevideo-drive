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
