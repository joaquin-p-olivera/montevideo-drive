import test from 'node:test';
import assert from 'node:assert/strict';
import { historySample } from '../../src/babylon/play-history.js';

const first = historySample(null, [0, 0, 0], [0, 0, 1], 1);
test('temporal history favors stationary views and retains nearby samples on motion', () => {
  const still = historySample(first, [0, 0, 0], [0, 0, 2], 1);
  const move = historySample(first, [0.05, 0, 0], [0.05, 0, 1], 1);
  assert.equal(first.cut, true);
  assert.equal(still.cut, false);
  assert.ok(still.factor > 0 && still.factor < move.factor && move.factor < 1);
});
test('teleports, abrupt turns and lens changes discard history', () => {
  for (const sample of [
    historySample(first, [4, 0, 0], [4, 0, 1], 1),
    historySample(first, [0, 0, 0], [1, 0, 0], 1),
    historySample(first, [0, 0, 0], [0, 0, 1], 0.7),
  ]) {
    assert.equal(sample.cut, true);
    assert.equal(sample.factor, 1);
  }
});
