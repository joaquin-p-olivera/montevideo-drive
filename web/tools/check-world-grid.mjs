// Validate the browser coordinate contract against the Python-produced plan.
import { execFileSync } from 'node:child_process';
import { StreamManager, LAYERS } from '../src/world/streaming.mjs';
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

// Exercise the regional lab's real window with a test-only props adapter. No GLB, elevation or Play changes.
// Export each tile independently, as separate workers would. Never deduplicate the result in this test.
const owner = 'x1_y-9',
  neighbor = 'x1_y-8';
const pair = [owner, neighbor].map((id) => plan.tiles.find((tile) => tile.id === id));
const packets = JSON.parse(
  execFileSync(
    'python',
    [
      '-B',
      '-c',
      `
import json, sys, tempfile
from pathlib import Path
from place_reference import export_beach_access
record = json.loads(Path("reference/places/buceo-solano-beach-access.json").read_bytes())
packets = {}
with tempfile.TemporaryDirectory() as tmp:
    for tile in json.load(sys.stdin):
        out = Path(tmp) / (tile["id"] + ".json")
        export_beach_access(record, [tile], out)
        packets[tile["id"]] = json.loads(out.read_bytes())
print(json.dumps(packets))
`,
    ],
    { cwd: new URL('../../pipeline/', import.meta.url), input: JSON.stringify(pair) }
  )
);

// The synthetic northern neighbor references an owner's building, never its props.
const sha = 'a'.repeat(64);
const catalog = {
  kind: 'regional-world',
  schemaVersion: 1,
  revision: sha,
  grid: worldGrid,
  verticalReference: 'native-municipal-lidar-z; datum unverified',
  axes: 'GLB east, up, -north',
  tiles: pair.map(({ id, index, bounds }) => ({
    id,
    index,
    bounds,
    origin: [bounds[0], bounds[1], 0],
    assets: Object.fromEntries(
      LAYERS.map((layer) => [layer, { sha256: sha, path: 'assets/' + sha + '.glb', bytes: 100 }])
    ),
    buildingIds: id === owner ? ['crossing'] : [],
    buildingDependencies: id === neighbor ? [{ tile: owner, ids: ['crossing'] }] : [],
    missingBuildingReferences: [],
  })),
};
const live = [];
let mounts = 0;
const manager = new StreamManager(catalog, {
  load({ tile, layer }) {
    return { tile, rows: layer === 'props' ? packets[tile.id] : [] };
  },
  attach(resource) {
    if (resource.rows.length) {
      live.push(resource);
      mounts++;
    }
  },
  dispose(resource) {
    if (resource.rows.length) assert.equal(live.shift(), resource);
  },
});
const [east, north] = packets[owner][0].worldXY;
const boundary = pair[1].bounds[1];
assert.ok(Math.abs(boundary - north - 56.6) < 1e-6);
async function visit(y, expectedOwner, count) {
  manager.update(east, y);
  await new Promise((resolve) => setImmediate(resolve));
  const state = manager.snapshot();
  assert.equal(state.owner, expectedOwner);
  assert.deepEqual(state.errors, {});
  assert.deepEqual(state.pending, []);
  assert.ok(state.loaded.includes(neighbor + '/props'));
  assert.ok(state.loaded.includes(owner + '/buildings'));
  assert.equal(state.loaded.includes(owner + '/props'), Boolean(count));
  assert.equal(live.length, count);
  if (count) {
    // Local point plus rebased tile origin must give the same signed offset from the viewer.
    const { tile, rows } = live[0];
    assert.equal(tile.id, owner);
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.owner, owner);
    assert.equal(row.id, 'buceo-solano-beach-access');
    const [dx, , dz] = toRenderPosition(...tile.origin, [east, y, 0]);
    assert.ok(Math.abs(dx + row.tileXY[0]) < 0.01);
    assert.ok(Math.abs(dz - row.tileXY[1] - (y - north)) < 0.01);
  }
}
await visit(north, owner, 1);
await visit(boundary - 0.001, owner, 1);
await visit(boundary, neighbor, 1);
await visit(boundary + 80, neighbor, 1);
await visit(boundary + 80.001, neighbor, 0);
await visit(north, owner, 1);
manager.close();
assert.equal(live.length, 0);
assert.equal(mounts, 2);
assert.equal(manager.snapshot().residentAndReservedBytes, 0);
console.log('Solano reference: one live owner across the seam, eviction and re-entry verified.');
