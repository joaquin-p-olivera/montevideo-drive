// Validate the browser coordinate contract against the Python-produced plan.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { worldGrid, tileAt, tileId, tileBounds, toRenderPosition } from '../src/world/grid.mjs';

const plan = JSON.parse(await readFile(process.argv[2], 'utf8'));
assert.deepEqual(plan.grid, worldGrid);
assert.equal(plan.kind, 'tile-plan');
assert.equal(plan.tiles.length, 20);
assert.equal(new Set(plan.tiles.map((t) => t.id)).size, 20);
for (const t of plan.tiles) {
  const [ix, iy] = t.index;
  assert.equal(tileId(ix, iy), t.id);
  assert.deepEqual(tileBounds(ix, iy), t.bounds);
  const [w, s, e, n] = t.bounds;
  assert.deepEqual(tileAt(w, s), [ix, iy]);
  assert.deepEqual(tileAt(e, n), [ix + 1, iy + 1]);
  assert.deepEqual(tileAt(e - 0.001, n - 0.001), [ix, iy]);
  const [x0, y0, x1, y1] = t.intersectionBounds;
  assert.ok(x0 < x1 && y0 < y1);
  assert.ok(x0 >= w && y0 >= s && x1 <= e && y1 <= n);
  assert.equal(t.status, 'planned');
}
const [x, y] = worldGrid.anchor;
assert.deepEqual(tileAt(x - 0.001, y - 0.001), [-1, -1]);
assert.deepEqual(tileAt(x, y), [0, 0]);
assert.deepEqual(toRenderPosition(x + 1, y + 2, 30, [x, y, 10]), [1, 20, -2]);
assert.throws(() => tileAt(Infinity, y), RangeError);
assert.throws(() => tileBounds(0.5, 0), RangeError);
assert.throws(() => toRenderPosition(x, y, 30, [x, y]), RangeError);
console.log('World-grid contract: 20 Buceo tiles, exact boundaries, signed IDs and coordinates validated.');
