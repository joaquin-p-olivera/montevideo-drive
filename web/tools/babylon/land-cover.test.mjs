import assert from 'node:assert/strict';
import test from 'node:test';
import { surfaceField, vegetation } from '../../src/babylon/land-cover.js';

test('Back the sloped verge up to the street while keeping surveyed paths and roofs clear', () => {
  const ground = { nx: 3, ny: 1, w: 6, h: 2, cell: 2, roofTop: [0, 0, 9], flags: [1, 4, 0] };
  const pixels = [142, 130, 77, 255, 100, 160, 60, 255, 120, 130, 60, 255];
  const zones = new Uint8Array(48);
  zones.set([255, 0, 0, 255], 4);
  zones.set([255, 255, 255, 255], 12);
  const { data } = surfaceField(ground, pixels, zones);
  assert.ok(vegetation(142, 130, 77));
  assert.equal(vegetation(157, 142, 145), false);
  assert.deepEqual(
    [3, 7, 11, 15, 19, 23].map((i) => data[i]),
    [255, 0, 0, 255, 0, 0]
  );
});
test('Roof occlusion is local and preserves red tile chroma', () => {
  const field = { nx: 4, ny: 1, w: 4, h: 1, cell: 1, roofTop: [6, 6, 14, 14], flags: [0, 0, 0, 0] };
  const { data } = surfaceField(field, Array(4).fill([180, 100, 78, 255]).flat(), new Uint8Array(16));
  assert.ok(data[4] < data[0]);
  assert.ok(data[0] > 1.5 * data[1]);
  assert.equal(data[8], data[12]);
});

test('A lone rust-coloured pixel cannot recolor a neutral slab', () => {
  const field = { nx: 3, ny: 1, w: 3, h: 1, cell: 1, roofTop: [14, 14, 14], flags: [0, 0, 0] };
  const { data } = surfaceField(
    field,
    [120, 120, 120, 255, 180, 100, 78, 255, 130, 130, 130, 255],
    new Uint8Array(12)
  );
  assert.ok(data[4] < 1.1 * data[5]);
});

test('Reserve the dune pass for the beach while retaining parks for vegetation', async () => {
  const { duneCover } = await import('../../src/coastal-cover.js');
  assert.equal(duneCover(-55, -58), 1);
  assert.equal(duneCover(-55, -58, false), null);
  assert.equal(duneCover(-55, -126, false), duneCover(-55, -126));
  assert.equal(duneCover(-55, -200, false), 0);
});
