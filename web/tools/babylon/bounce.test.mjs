import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundCoords, streetPools } from '../../src/babylon/bounce.js';

test('north-first irradiance, projected from the Babylon render origin', () => {
  const ground = { w: 100, h: 100, nx: 50, ny: 50, cell: 2 };
  const g = { kind: 'road', positions: [66, -15, 138, 166, 0, 238] };
  groundCoords(g, ground);
  assert.deepEqual([...g.uv2], [0, 0, 1, 1]);
  const data = streetPools([[19, 21]], ground);
  const head = (14 * 50 + 34) * 4;
  assert.ok(data[head] > data[head + 1] && data[head + 1] > data[head + 2]);
  assert.ok(data[head] > data[head + 20]);
  assert.equal(data[(35 * 50 + 34) * 4], 0);
});
