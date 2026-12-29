import { releaseUnusedMaps } from '../../src/babylon/kit-textures.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadCity, Ground } from '../../src/data.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { gameSession } from '../../src/babylon/session.js';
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
  // Exercise the same placement with the rest of the block disabled, as in Play.
  const single = [];
  const sample = await loadCity('../../public/assets');
  const terrain = new Ground(sample);
  solanoDetails(sample, terrain, undefined, undefined, false, false, false, null, null, true, single);
  assert.deepEqual(single, [sites.find((s) => s.id === 980)]);
  const [front] = single;
  assert.equal(front.model, 'front-plaster');
  assert.equal(front.family, 'apartments');
  assert.ok(Math.abs(front.scale[0] * 9.38 - 9.377) < 0.001);
  assert.ok(Math.abs(front.z + front.scale[1] * 12.16 - sample.buildings[980][0] - 13.28) < 0.001);

  // Measure both jambs and the middle of the 6 cm sill after the terrain correction.
  flattenSetbacks(sample, terrain);
  const matrix = blockTransform(front).asArray();
  for (const u of [-1.02, -0.14, 0.74]) {
    for (const depth of [-0.95, 0.14]) {
      const x = matrix[12] - 116 + matrix[0] * u + matrix[8] * depth;
      const y = 188 - matrix[14] - matrix[2] * u - matrix[10] * depth;
      const grade = terrain.heightAt(x, y);
      assert.ok(front.z <= grade && grade <= front.z + 0.06 * front.scale[1], 'sill meets grade');
    }
  }

  const props = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
  const ground = new Ground(city);
  const signals = new TrafficLights(props.lights, city.arrays, ground);
  const stands = pruneTrees(props.trees, signals.items);

  blockTrees(stands, sites);
  const trees = sites.filter((s) => s.family === 'trees');
  assert.deepEqual(trees.map((s) => s.model).sort(), ['tree-273', 'tree-297']);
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

test('the single front is session-local and stays out of unrelated studies', () => {
  const memory = new Map();
  const storage = () => ({
    getItem: (key) => memory.get(key),
    setItem: (key, value) => memory.set(key, value),
  });
  const launch = (query) => gameSession(new URLSearchParams(query), storage);
  const review = launch('front980=1');
  assert.equal(review.settings.front980, true);
  review.session.remember();
  assert.equal(launch('').settings.front980, false);
  for (const other of [
    'civilian=0',
    'stability=0',
    'rivera=showcase',
    'solano=1',
    'pair=temporal',
    'corridor=rivera',
    'frontage=1',
  ]) {
    assert.equal(launch('front980=1&' + other).settings.front980, false, other);
  }
});

test('front 980 uses the three shared-atlas meshes at the apartment distances', async () => {
  for (const [lod, distance, triangles] of [
    [0, 31, 1584],
    [1, 32, 870],
    [2, 78, 388],
  ]) {
    assert.equal(detailAt('apartments', distance), lod);
    const path = '../../../art/technical/rivera/apartments/front-plaster-' + lod + '.glb';
    const bytes = await readFile(new URL(path, import.meta.url));
    const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    const [mesh] = doc.meshes;
    assert.equal(mesh.primitives.length, 1);
    assert.equal(doc.accessors[mesh.primitives[0].indices].count / 3, triangles);
    assert.deepEqual(doc.images.map(({ uri }) => uri).sort(), ['normal.png', 'paint.png', 'surface.png']);
  }
  assert.equal(detailAt('apartments', 260), 3);
});
