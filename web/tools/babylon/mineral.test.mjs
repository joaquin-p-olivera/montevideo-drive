import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mineralWash } from '../../src/babylon/mineral.js';

test('wall deposits are deterministic and run vertically across a repeating metre tile', () => {
  const bytes = mineralWash();
  assert.deepEqual(bytes, mineralWash());
  assert.equal(bytes.length, 256 * 256 * 2);
  let along = 0,
    across = 0,
    wrap = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const streak = (u, v) => bytes[2 * ((v % 256) * 256 + (u % 256)) + 1];
      const d = Math.abs(streak(x, y) - streak(x + 1, y));
      across += d;
      along += Math.abs(streak(x, y) - streak(x, y + 1));
      if (x === 255) wrap += d;
    }
  }
  assert.ok(across > 1.5 * along);
  assert.ok(wrap * 256 < 1.5 * across);
});
