import test from 'node:test';
import assert from 'node:assert/strict';
import { grassTint, strawAt } from '../../src/babylon/grass.js';

test('coastal grass colour follows the same survey location across batch changes', () => {
  const buffer = new Float32Array(8);
  grassTint(buffer, 0, 74, 62);
  grassTint(buffer, 4, 74, 62);
  assert.deepEqual(buffer.slice(0, 4), buffer.slice(4));
  for (let i = 0; i < 1024; i++) {
    const a = strawAt(i, 62);
    assert.ok(a >= 0 && a <= 1);
    assert.ok(Math.abs(a - strawAt(i + 0.1, 62)) < 0.02);
  }
});
