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

import { wallField } from './wall-field.mjs';
test('reflected walls retain survey tint, floor pitch and orientation without painting the road', () => {
  const grid = {
    nx: 4,
    ny: 3,
    w: 4,
    h: 3,
    cell: 1,
    roofTop: new Float32Array(12),
    height: new Float32Array(12),
  };
  grid.roofTop[1] = 8;
  const city = {
    buildings: [[0, 8, 0, 0, 0, 0, 1, 0, 0.4, 3]],
    arrays: { wall_pos: [-2, 1, 0, 1, 1, 0, -2, 1, 8], wall_bld: [0, 0, 0], wall_front: [1, 1, 1] },
  };
  const field = wallField(city, grid);
  assert.deepEqual(Array.from(field.slice(0, 6)), [0, 0, 240, 198, 0, 0]);
  assert.deepEqual(Array.from(columns(grid, [], field).slice(4, 8)), [8, 0, 240, 198]);
});
