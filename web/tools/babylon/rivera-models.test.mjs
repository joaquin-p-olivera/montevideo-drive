import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inventory, riveraTrees, terrace } from '../../src/babylon/rivera-models.js';

const load = (path) => readFileSync(new URL('../../public/' + path, import.meta.url));
const ground = { heightAt: (x, y) => 15 + x * 0.01 + y * 0.015 };
const stands = JSON.parse(load('assets/props.json')).trees;

test('a surveyed tree switches its trunk and crown together across shuffled instance batches', () => {
  const sites = riveraTrees(stands);
  assert.equal(sites.length, 8);
  const [x, y, z, h, r] = sites[0];
  assert.deepEqual(
    riveraTrees([
      [x, y, z, h, r, 'Casuarina'],
      [0, 0, z, h, r, 'LiDAR'],
      [x, y, z, 3, r, 'LiDAR'],
    ]),
    []
  );
  const m = inventory([sites[0]], ground);
  function batch(i) {
    const a = new Float32Array(32);
    a[16 * i + 12] = x;
    a[16 * i + 14] = -y;
    return m.replaced(a);
  }
  const trunk = batch(0),
    crown = batch(1);
  for (const [distance, visible] of [
    [36, false],
    [31, false],
    [29, true],
    [31, true],
    [35, false],
  ]) {
    m.select(x + distance, y);
    assert.equal(trunk(0), visible);
    assert.equal(crown(1), visible);
    assert.ok(!trunk(1) && !crown(0));
  }
  assert.ok(Math.abs(m.sites.jacaranda[0].matrix.m[13] - (z - 15 - 0.17)) < 0.001);
});

test('terrace feet rest on the corrected grade and keep the entrance and bin clear', () => {
  const places = terrace(ground);
  assert.equal(places.terrace.length, 2);
  assert.equal(places.planter.length, 5);
  for (const { x, y, matrix } of [...places.planter, ...places.terrace]) {
    assert.ok(Math.abs(matrix.m[13] + 15 - ground.heightAt(x, y) - 0.029) < 0.001);
    const u = (x + 33.72234) * 0.80540968 + (y - 116.12997) * 0.59271852 + 29;
    assert.ok(u < 2.1 || u > 6.5);
  }
});

test('the CC BY canopy and street assets fit a self-contained, seven-material pack', () => {
  const bytes = load('models/buceo/rivera/street.glb');
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.ok(bytes.length < 6 * 1024 * 1024);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  assert.match(doc.asset.copyright, /Matthew Guertin.*CC BY 4.0/);
  assert.deepEqual(
    doc.nodes.map((n) => n.name),
    ['jacaranda', 'terrace', 'planter']
  );
  assert.equal(doc.materials.length, 7);
  assert.equal(doc.materials[2].alphaMode, 'MASK');
  assert.equal(doc.materials[2].name, 'jacaranda_tree_leaves');
  for (const entry of [...doc.buffers, ...doc.images]) assert.ok(!entry.uri);
  for (const { byteOffset, byteLength } of doc.bufferViews) {
    assert.equal(byteOffset % 4, 0);
    assert.ok(byteOffset + byteLength <= doc.buffers[0].byteLength);
  }
  assert.deepEqual(
    doc.meshes.map((m) => m.primitives.reduce((n, p) => n + doc.accessors[p.indices].count / 3, 0)),
    [52045, 9828, 15922]
  );
});
