import test from 'node:test';
import assert from 'node:assert/strict';
import { level } from './levels.mjs';

test('initial assignment and teleports select the expected detail', () => {
  assert.deepEqual(
    [3, 9, 15, 24, 40].map((d) => level(d)),
    [0, 1, 1, 2, 2]
  );
  assert.equal(level(40, 0), 2);
  assert.equal(level(3, 2), 0);
});
test('camera jitter does not swap geometry inside either dead band', () => {
  let previous;
  const levels = [5, 9.5, 8.2, 10, 9.8, 24.9, 25, 23, 22.9, 8, 7.9].map((distance) => {
    previous = level(distance, previous);
    return previous;
  });
  assert.deepEqual(levels, [0, 0, 0, 1, 1, 1, 2, 2, 1, 1, 0]);
});
