import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lowerCrown } from '../../src/babylon/street-grove.js';
test('folded leaf fans remain inside the municipal clearance and footprint', () => {
  for (const near of [false, true]) {
    const data = { positions: [], normals: [], colors: [], uvs: [], indices: [] };
    lowerCrown(data, near);
    const n = data.positions.length / 3;
    assert.equal(data.indices.length, near ? 324 : 108);
    assert.equal(data.normals.length, 3 * n);
    assert.equal(data.colors.length, 4 * n);
    assert.equal(data.uvs.length, 2 * n);
    assert.ok(data.indices.every((i) => i < n));
    for (let i = 0; i < n; i++) {
      const [x, y, z] = data.positions.slice(3 * i, 3 * i + 3);
      assert.ok(Math.hypot(x, z) <= 1 && Math.abs(y) <= 1);
    }
  }
});
