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

import { rootCollar } from '../../src/babylon/street-grove.js';
test('Collar wraps the buried stem without spikes or open seams', () => {
  const data = { positions: [0, 0, 0], normals: [], uvs: [], indices: [] };
  rootCollar(data);
  assert.equal(data.indices.length, 14 * 3 * 6);
  assert.ok(data.indices.every((i) => i >= 1 && i < data.positions.length / 3));
  for (let j = 0; j < 4; j++) {
    const p = 3 + j * 45;
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(data.positions[p + k] - data.positions[p + 42 + k]) < 1e-6);
  }
  assert.ok(data.positions.every((v, i) => i % 3 !== 1 || (v >= 0 && v < 0.065)));
});
