import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { streetSurvey } from './street-survey.mjs';
import { blockTrees, pruneCrown } from '../../src/babylon/rivera-block.js';
import { inventory } from '../../src/babylon/rivera-models.js';
import { treeFoot, fitTreePart } from '../../src/babylon/rivera-tree-fit.js';

test('only the matching Tipa replaces a district tree and all three crowns retain surveyed limits across LODs', async () => {
  const { stands } = await streetSurvey();
  const sites = [];
  blockTrees([...stands].reverse(), sites);
  assert.equal(sites.length, 3);
  const tipa = sites.find((s) => s.model === 'tree-172');
  assert.equal(tipa.x, -203.27);
  assert.equal(tipa.y, 121.72);
  const skipped = [];
  blockTrees(
    [
      [tipa.x, tipa.y, 19.89, 13.4, 4.6, 'Fresno americano', 4.4],
      [tipa.x + 0.2, tipa.y, 19.89, 13.4, 4.6, 'Tipa', 4.4],
    ],
    skipped
  );
  assert.deepEqual(skipped, []);
  for (const site of sites) {
    const [, , ground, height, radius, , clearance] = stands.find(([x, y]) => x === site.x && y === site.y);
    let first;
    for (let lod = 0; lod < 3; lod++) {
      const buf = readFileSync(
        new URL('../../../art/technical/rivera/trees/' + site.model + '-' + lod + '.glb', import.meta.url)
      );
      const end = 20 + buf.readUInt32LE(12);
      const doc = JSON.parse(buf.subarray(20, end));
      const leaf = doc.meshes[0].primitives.find((p) => doc.materials[p.material].name === 'Sprays');
      const get = (key) => {
        const acc = doc.accessors[leaf.attributes[key]];
        const view = doc.bufferViews[acc.bufferView];
        return new Float32Array(
          buf.buffer,
          buf.byteOffset + end + 8 + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0),
          acc.count * 3
        );
      };
      const p = get('POSITION'),
        n = get('NORMAL');
      pruneCrown({ getVerticesData: (k) => (k === 'position' ? p : n), setVerticesData() {} }, site);
      if (first) assert.deepEqual(p, first);
      first = p;
      let top = 0,
        base = Infinity,
        reach = 0;
      for (let i = 0; i < p.length; i += 3) {
        const y = site.z - ground + site.scale[1] * p[i + 1];
        base = Math.min(base, y);
        top = Math.max(top, y);
        reach = Math.max(reach, Math.hypot(p[i], p[i + 2]) * site.scale[0]);
      }
      assert.ok(base >= clearance - 1e-5);
      assert.ok(Math.abs(top - height) < 1e-5);
      assert.ok(Math.abs(radius - reach) < 1e-5);
    }
  }
});

test('the shared root collar stays on the verge and the same deformation joins the three materials', async () => {
  const { stands, ground } = await streetSurvey();
  const sites = [];
  blockTrees(stands, sites);
  const { jacaranda } = inventory(stands, ground, sites).sites;
  const data = { positions: [], normals: [], uvs: [], indices: [], colors: [] };
  treeFoot(data);
  const n = data.positions.length / 3;
  assert.equal(data.colors.length, n * 4);
  assert.equal(data.normals.length, n * 3);
  assert.equal(data.uvs.length, n * 2);
  assert.ok(data.indices.every((i) => i >= 0 && i < n));
  assert.equal(data.indices.length / 3, 240);
  for (const { matrix } of jacaranda) {
    const m = matrix.m;
    for (let i = 0; i < n; i++) {
      const [x, , z] = data.positions.slice(i * 3, i * 3 + 3);
      assert.equal(
        ground.roadAt(m[12] - 116 + x * m[0] + z * m[8], 188 - m[14] - x * m[2] - z * m[10]),
        undefined
      );
    }
  }
  const src = [0.1, 0.2, 0.3, 1, 2.2, 1, 12, 15, 9];
  const a = src.slice(),
    b = src.slice(),
    c = src.slice();
  fitTreePart(a, 'jacaranda_tree_branches');
  for (const colors of [fitTreePart(b, 'jacaranda_tree_trunk'), fitTreePart(c, 'jacaranda_tree_leaves')])
    assert.ok(colors.every(Number.isFinite));
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.ok(Math.hypot(a[6], a[8]) <= 12.90001);
});
