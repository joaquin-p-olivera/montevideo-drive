import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perimeterHeight } from './backdrop.mjs';
import { perimeterTree } from '../../src/babylon/backdrop.js';

test('coastal support follows both triangles of the skirt, including flooded edges', () => {
  const p = {
    count: 4,
    getX: (i) => (i % 2) * 40,
    getZ: (i) => -40 * Math.floor(i / 2),
    getY: (i) => [-4, 4, 8, 8][i],
  };
  assert.equal(perimeterHeight(p, 5, 5), -1.5);
  assert.equal(perimeterHeight(p, 20, 20), 6);
  assert.equal(perimeterHeight(p, 30, 30), 7);
  assert.equal(perimeterHeight(p, 44, 10), -Infinity);
});

test('perimeter trees have an opaque stem overlapping crown and soil', () => {
  const tree = perimeterTree();
  const ys = tree.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.min(...ys) < 0);
  assert.ok(Math.max(...ys) > 0.9);
  assert.equal(tree.colors.length, ys.length * 4);
  assert.ok(tree.positions.every(Number.isFinite));
  assert.ok(Math.max(...tree.indices) < ys.length);
});
