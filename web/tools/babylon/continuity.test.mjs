import test from 'node:test';
import assert from 'node:assert/strict';
import { ledge } from '../../src/babylon/edge-volume.js';

test('bay ledges close both ends and slope away from the wall', () => {
  const faces = [];
  ledge(
    (kind, color, ...points) => faces.push(points),
    (x, z, d) => [x, d, z],
    0,
    2,
    3,
    0.62
  );
  assert.equal(faces.length, 5);
  const normal = ([a, b, c]) =>
    a.map((_, i) => {
      const u = (i + 1) % 3,
        v = (i + 2) % 3;
      return (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]);
    });
  const [top, front, base, left, right] = faces.map(normal);
  assert.ok(top[2] > 0 && top[1] > 0 && front[1] > 0 && base[2] < 0 && left[0] < 0 && right[0] > 0);
});
