import { blockStops } from '../../src/rivera-lab/stop-sites.js';
import { releaseUnusedMaps } from '../../src/babylon/kit-textures.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadCity, Ground } from '../../src/data.js';
import { solanoDetails } from '../../src/solano.js';
import { TrafficLights } from '../../src/traffic.js';
import { inventory } from '../../src/babylon/rivera-models.js';
import { blockAssets } from '../../src/rivera-lab/block-assets.js';
import { pruneTrees } from '../../src/prop-instances.js';
import {
  blockTrees,
  blockContainers,
  blockTransform,
  detailAt,
  pruneCrown,
} from '../../src/babylon/rivera-block.js';

test('fit two street fronts and cut only the selected bays on the surveyed block', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path) => new Response(await readFile(new URL(path, import.meta.url)))
  );
  const city = await loadCity('../../public/assets');
  const sites = [];
  globalThis.Path2D = class {};
  globalThis.document = {
    createElementNS: () => ({ addEventListener() {} }),
    createElement: () => ({
      getContext: () =>
        new Proxy(
          {},
          { get: (_, key) => (key === 'measureText' ? (text) => ({ width: text.length * 48 }) : () => {}) }
        ),
    }),
  };
  const shop = { tenant: 'coffee', room: 'cafe' };
  solanoDetails(city, new Ground(city), undefined, undefined, true, true, true, shop, sites);

  assert.equal(sites.length, 10);
  assert.deepEqual(
    sites
      .filter((s) => s.family === 'apartments')
      .map((s) => s.id)
      .sort(),
    [856, 980]
  );
  assert.deepEqual(
    sites
      .filter((s) => s.family === 'windows')
      .map((s) => s.id)
      .sort(),
    [879, 879, 879, 978, 978, 978]
  );
  const entrance = sites.find((s) => s.model === 'bronze');
  assert.equal(entrance.id, 870);
  assert.equal(sites.find((s) => s.family === 'balconies').id, 978);
  for (const site of sites) {
    const m = blockTransform(site).asArray();
    assert.ok(m.every(Number.isFinite));
    assert.ok(site.scale.every((v) => v > 0));
    assert.ok(Math.abs(m[12] - 116 - site.x) < 1e-4 && Math.abs(m[14] - 188 + site.y) < 1e-4);
  }
  const props = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
  const ground = new Ground(city);
  const signals = new TrafficLights(props.lights, city.arrays, ground);
  const stands = pruneTrees(props.trees, signals.items);

  blockTrees(stands, sites);
  const trees = sites.filter((s) => s.family === 'trees');
  assert.deepEqual(trees.map((s) => s.model).sort(), ['tree-172', 'tree-273', 'tree-297']);
  const supply = inventory(stands, ground, sites);
  for (const site of trees) {
    assert.ok(!supply.sites.jacaranda.some((t) => t.x === site.x && t.y === site.y));
    const p = [0, 0, 0, 1, site.fork, 1, 2, site.tip, 2];
    const n = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    pruneCrown({ getVerticesData: (k) => (k === 'position' ? p : n), setVerticesData() {} }, site);
    const [, , z, h, , , clearance] = stands.find(([x, y]) => x === site.x && y === site.y);
    assert.ok(Math.abs(p[1]) < 1e-5);
    assert.ok(site.z + p[4] * site.scale[1] >= z + clearance - 1e-5);
    assert.ok(Math.abs(site.z + p[7] * site.scale[1] - z - h) < 1e-5);
    const src = new Float32Array(16);
    src[12] = site.x;
    src[14] = -site.y;
    const skip = supply.replaced(src);
    for (const [x, y] of [
      [site.x, site.y],
      [0, 0],
    ]) {
      supply.select(x, y);
      assert.ok(skip(0));
    }
  }
  const rest = blockContainers(props.containers, sites);
  assert.equal(rest.length, props.containers.length - 7);
  assert.equal(blockContainers(props.containers, null), props.containers);
  for (const { x, y, yaw, model, family } of sites) {
    assert.ok(blockAssets[family].includes(model));
    if (family === 'bins') {
      assert.ok(!rest.some(([u, v]) => x === u && y === v));
      assert.ok(props.containers.some(([u, v, , heading]) => x === u && y === v && heading === yaw));
    }
  }
});

test('approach, hold and retire each placement without switching at the same distance', () => {
  for (const family of Object.keys(blockAssets).filter((f) => f !== 'interiors')) {
    const bands = new Set();
    for (let d = 0; d < 300; d++) {
      const level = detailAt(family, d);
      bands.add(level);
      if (d > 0 && detailAt(family, d - 1) !== level) {
        assert.equal(detailAt(family, d + 4, level - 1), level - 1);
        assert.equal(detailAt(family, d + 5, level - 1), level);
      }
    }
    assert.deepEqual([...bands], [0, 1, 2, 3]);
  }
});

test('the selected TA kits keep one local origin and linear PBR data across three detail tiers', async () => {
  for (const [family, models] of Object.entries(blockAssets)) {
    for (const name of models) {
      for (const level of [0, 1, 2]) {
        const file = new URL(
          '../../../art/technical/rivera/' + family + '/' + name + '-' + level + '.glb',
          import.meta.url
        );
        const buf = await readFile(file);
        const doc = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)));
        assert.equal(doc.nodes.length, 1);
        for (const field of ['matrix', 'translation', 'rotation', 'scale'])
          assert.equal(doc.nodes[0][field], undefined);
        const shell = doc.materials.find((m) => m.name === 'Shell');
        if (['apartments', 'entrances', 'balconies', 'windows'].includes(family)) {
          assert.ok(
            shell.normalTexture && shell.pbrMetallicRoughness.metallicRoughnessTexture,
            name + '-' + level
          );
        }
        if (family === 'trees')
          assert.equal(doc.materials.find((m) => m.name === 'Sprays').alphaMode, 'MASK');
        if (family === 'interiors') {
          for (const part of doc.meshes[0].primitives) {
            const { min, max } = doc.accessors[part.attributes.POSITION];
            assert.ok(min[2] * 0.8 - 0.05 > -2.8 && max[2] * 0.8 - 0.05 < -0.15);
          }
        }
      }
    }
  }
});

test('release unused glTF wrappers without disposing a shared atlas or environment', () => {
  let disposed = 0;
  const live = { dispose: () => assert.fail('live texture disposed') };
  const duplicate = { dispose: () => disposed++ };
  const kit = {
    meshes: [{}, { material: { getActiveTextures: () => [live] } }],
    textures: [duplicate, live],
  };
  releaseUnusedMaps(kit);
  assert.equal(disposed, 1);
});

test('Buceo keeps all eleven stop anchors, including the open Asturias shelter, exactly once', async () => {
  const { stops } = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
  const sites = [];
  assert.equal(blockStops(stops, null), stops);
  const remaining = blockStops([...stops].reverse(), sites);
  assert.equal(sites.length, 10);
  assert.deepEqual(remaining, [stops[9]]);
  const expected = [
    'metal',
    'metal',
    'metal',
    'pole',
    'metal',
    'pole',
    'timber',
    'pole',
    'pole',
    null,
    'timber',
  ];
  for (const [index, [x, y, z, yaw]] of stops.entries()) {
    const matches = sites.filter((s) => s.x === x && s.y === y);
    assert.equal(matches.length, expected[index] ? 1 : 0);
    if (!matches.length) continue;
    const site = matches[0];
    assert.equal(site.model, expected[index]);
    assert.ok(blockAssets.stops.includes(site.model));
    assert.deepEqual([site.z, site.yaw], [z, yaw]);
    const m = blockTransform(site).asArray();
    assert.ok(Math.abs(m[0] - Math.cos(yaw)) < 1e-5 && Math.abs(m[2] + Math.sin(yaw)) < 1e-5);
  }
});

test('Confirmed stop positions override ambiguous exports and unconfirmed sites never invent wood', () => {
  const sites = [];
  const ad = [1, 2, 3, 4, 3];
  assert.deepEqual(
    blockStops(
      [
        [-124.89, 176.66, 1, 0, 2],
        [-124.98, 223.54, 1, 0],
        [-81.99, 219.28, 1, 0, 0],
        [1, 2, 3, 4],
        [5, 6, 7, 8, 2],
        [9, 10, 11, 12, 99],
        ad,
      ],
      sites
    ),
    [ad]
  );
  assert.deepEqual(
    sites.map((s) => s.model),
    ['pole', 'metal', 'timber', 'pole', 'metal', 'pole']
  );
});
