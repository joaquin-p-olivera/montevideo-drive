import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, Color } from 'three';
import { triangles, paint } from '../../src/babylon/surface-data.js';

test('native facade channels retain WebGL winding, shared normals and linear tint', () => {
  const xyz = [0, 0, 0, 2, 0, 0, 0, 3, 0, 2, 3, -1];
  for (const indices of [
    [0, 1, 2, 2, 1, 3],
    [0, 2, 1, 2, 3, 1],
  ]) {
    const baseline = new BufferGeometry()
      .setAttribute('position', new Float32BufferAttribute(xyz, 3))
      .setIndex(indices);
    baseline.computeVertexNormals();
    const mesh = triangles(xyz, indices);
    assert.deepEqual(mesh.attributes.position.array, baseline.attributes.position.array);
    assert.deepEqual(mesh.attributes.normal.array, baseline.attributes.normal.array);
    assert.deepEqual(mesh.index.array, baseline.index.array);
  }
  for (const code of [0x434545, 0x595751, 0xd1d1ca, 0x1f2021]) {
    const expected = new Color(code);
    for (const key of ['r', 'g', 'b']) assert.ok(Math.abs(expected[key] - paint(code)[key]) < 1e-6);
  }
});
test('large surface streams keep indices above the 16-bit limit', () => {
  const mesh = triangles(new Float32Array(3 * 65538), [0, 65536, 65537]);
  assert.equal(mesh.index.array[1], 65536);
});
