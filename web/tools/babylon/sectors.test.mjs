import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../../src/data.js';
import { partition } from './sectors.mjs';

test('sector ownership covers every original triangle exactly once, preserving the More access cut', async () => {
  const source = async (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const { arrays } = decodeCity(JSON.parse(await source('city.json')), await source('city.b64.txt'));
  const { retained, sectors } = partition(arrays);
  assert.ok(retained.buildings.includes(864));
  assert.ok(sectors.size > 1);
  let roofs = retained.indices.length,
    marks = 0;
  for (const {
    bounds: [x, y, X, Y],
    roof,
    mark,
  } of sectors.values()) {
    for (const group of [roof, mark]) {
      assert.equal(group.length % 21, 0);
      for (let i = 0; i < group.length; i += 7) {
        assert.ok(group[i] >= x && group[i] <= X && group[i + 1] >= y && group[i + 1] <= Y);
      }
    }
    roofs += roof.length / 7;
    marks += mark.length / 7;
  }
  assert.equal(roofs, arrays.roof_idx.length);
  assert.equal(marks, arrays.mark_pos.length / 3);
});

import { geometry, sectorCache } from '../../src/babylon/sectors.js';

test('a late sector reply cannot repopulate an abandoned view', async () => {
  const at = (x) => ({ x: x + 116, z: 188 });
  const index = [0, 700].map((x) => ({ file: String(x), bounds: [x, 0, x + 1, 1], roof: 3, mark: 0 }));
  const requests = new Map(),
    mounted = new Set();
  const view = sectorCache(
    index,
    (g) => {
      mounted.add(g);
      return g;
    },
    (g) => mounted.delete(g),
    (file) => new Promise((done) => requests.set(file, done))
  );
  view.select(at(0), 150);
  assert.equal(requests.size, 1);
  view.select(at(700), 150);
  for (const done of requests.values()) done(new ArrayBuffer(84));
  await view.ready();
  assert.equal(mounted.size, 1);
  assert.equal(view.stats().downloads, 1);
  view.select(at(0), 150);
  assert.equal(view.stats().released, 1);
  requests.get('0')(new ArrayBuffer(84));
  await view.ready();
  assert.equal(view.stats().downloads, 2);
  assert.equal(mounted.size, 1);
  assert.throws(() => geometry(index[0], new ArrayBuffer(4)), /incompleto/);
});

test('sector indices stay lossless on both sides of the WebGPU 16-bit boundary', async () => {
  const { geometry } = await import('../../src/babylon/sectors.js');
  for (const count of [6, 65535, 65538]) {
    const [mesh] = geometry({ roof: count, mark: 0 }, new Float32Array(7 * count).buffer);
    assert.equal(mesh.indices.at(-1), count - 1);
    assert.equal(mesh.indices.byteLength, count * (count > 65535 ? 4 : 2));
  }
});
