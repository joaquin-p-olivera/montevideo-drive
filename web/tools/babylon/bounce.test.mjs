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

import { wallField } from '../../src/babylon/wall-bounce.js';

test('facade bounce keeps canopy coverage intact and packs terrain in quarter metres', () => {
  const street = Uint8Array.of(24, 20, 18, 77, 13, 12, 7, 42);
  const out = wallField(new Uint8Array(8), street, [15.5, 16.25]);
  assert.deepEqual([...out], [24, 20, 18, 62, 13, 12, 7, 65]);
  assert.equal(street[3], 77);
});
