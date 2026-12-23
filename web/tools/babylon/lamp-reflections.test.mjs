import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestLights } from '../../src/babylon/lamp-reflections.js';

test('lamp highlights use the actual rebased fixture height, stay local and fade at rank changes', () => {
  const heads = [4, 40, 20, 10, 30, 90].map((x) => [x, 100, 15]);
  assert.deepEqual(nearestLights(heads, 500, 500), []);
  const near = nearestLights(heads, 116, 88);
  assert.deepEqual(
    near.map((l) => l.distance),
    [4, 10, 20, 30]
  );
  assert.deepEqual([near[0].x, near[0].z, near[0].weight], [120, 88, 1]);
  assert.ok(Math.abs(near[0].y - 8.29) < 1e-6);
  const tie = nearestLights([...heads, [-30, 100, 15]], 116, 88);
  assert.equal(tie[3].weight, 0);
  assert.deepEqual(nearestLights(heads.toReversed(), 116, 88), near);
  assert.ok(nearestLights([[53, 100, 15]], 116, 88)[0].weight < 0.12);
});
