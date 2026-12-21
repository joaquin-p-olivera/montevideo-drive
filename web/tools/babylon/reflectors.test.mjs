import test from 'node:test';
import assert from 'node:assert/strict';
import { columns, side, stamp } from '../../src/babylon/reflectors.js';

test('the north-first field distinguishes roofs from overhead foliage without duplicate far LODs', () => {
  const grid = {
    nx: 3,
    ny: 2,
    w: 6,
    h: 4,
    cell: 2,
    height: [12, 12, 12, 13, 13, 13],
    roofTop: [0, 19, 0, 0, 0, 0],
  };
  const tree = (near, y) => ({
    name: 'tree-crowns',
    userData: { instanceLOD: { near } },
    count: 1,
    instanceMatrix: { array: [1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, -2, y, -1, 1] },
  });
  const a = columns(grid, [tree(true, 20), tree(false, 24)]);
  assert.deepEqual([...a.slice(0, 8)], [0, 12, 17, 23, 19, 12, 0, 0]);
  assert.deepEqual([...a.slice(12, 16)], [0, 13, 0, 0]);
});

test('traffic proxies rotate in world space, have lower bonnets and clip at the atlas border', () => {
  const bytes = new Uint8Array(side * side * 4);
  stamp(bytes, -32, -32, 0, 0, 1, 0, 1, 1, 0, 0.5);
  const at = (x, z) => bytes.slice((z * side + x) * 4, (z * side + x) * 4 + 4);
  assert.deepEqual([...at(64, 64)], [255, 0, 127, 70]);
  assert.equal(at(64, 67)[3], 68);
  assert.equal(at(67, 64)[3], 0);
  stamp(bytes, -32, -32, -32, 0, 1, 1, 0, 1, 1, 1);
  assert.equal(at(0, 64)[3], 70);
  assert.equal(at(side - 1, 63)[3], 0);
});
