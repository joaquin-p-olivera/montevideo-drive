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

test('shop spill follows the front side of each registered bay and saturates without wraparound', () => {
  const grid = { nx: 16, ny: 16, w: 16, h: 16, cell: 1 };
  const bay = { position: [0, 0, 0], angle: 0, width: 3, height: 2.7, tint: 0xffb073, display: true };
  const out = streetPools([], grid, [bay]);
  const at = (x, z) => 4 * (x + 8 + (z + 8) * 16);
  assert.ok(out[at(0, 1)] > out[at(0, 1) + 2]);
  assert.equal(out[at(0, -1)], 0);
  assert.equal(out[at(0, 6)], 0);
  const full = streetPools(
    [
      [0, 0],
      [0, 0],
    ],
    grid,
    [bay, bay]
  );
  assert.equal(full[at(0, 1)], 255);
  assert.equal(streetPools([], grid, [{ ...bay, angle: Math.PI }])[at(0, 1)], 0);
});

test('Play keeps lamp peaks but reduces overlap and preserves the shop spill', () => {
  const grid = { nx: 65, ny: 65, w: 65, h: 65, cell: 1 };
  const heads = [
    [0, 0],
    [32, 0],
  ];
  const standard = streetPools(heads, grid);
  const play = streetPools(heads, grid, [], true);
  const origin = 4 * (32 * 65 + 32);
  assert.equal(play[origin], standard[origin]);
  assert.ok(play[origin + 1] < standard[origin + 1]);
  assert.ok(play[origin + 64] < standard[origin + 64] * 0.6);
  const bay = { position: [0, 0, 0], width: 3, height: 2.7, angle: 0, tint: 0xfff4e2 };
  assert.deepEqual(streetPools([], grid, [bay], true), streetPools([], grid, [bay]));
});

test('Play connects both sides of a long lamp interval without filling an unlit block', () => {
  const grid = { nx: 101, ny: 101, w: 101, h: 101, cell: 1 };
  const play = streetPools(
    [
      [-16, 0],
      [16, 0],
    ],
    grid,
    [],
    true
  );
  const red = (x, y) => play[4 * ((50 + y) * 101 + 50 + x)];
  assert.equal(red(16, 0), 170);
  assert.ok(red(0, 0) >= 15 && red(0, 0) < 28);
  assert.equal(red(0, 43), 0);
});

test('Rivera recovers only existing scattered light on the far side of Solano', () => {
  const grid = { nx: 301, ny: 601, cell: 1, w: 301, h: 601 };
  // Round the surveyed heads to texel centres. Translate the same street
  // south for a control with the original Play attenuation.
  const heads = [
    [-107, 188],
    [-75, 204],
    [-55, 216],
    [-34, 230],
  ];
  function field(offset) {
    const lamps = heads.map(([x, y]) => [x, y + offset]);
    const bytes = streetPools(lamps, grid, [], true);
    return (x, y) => bytes[4 * ((300 - y - offset) * 301 + x + 150)];
  }
  const block = field(0);
  const control = field(-200);
  assert.ok(block(-64, 230) > control(-64, 230));
  assert.ok(block(-64, 230) < block(-61, 225));
  assert.ok(block(-61, 225) < block(-55, 216));
  for (const [x, y] of [...heads, [-75, 237], [-95, 204]]) assert.equal(block(x, y), control(x, y));
  assert.equal(block(-68, 247), 0);
});
