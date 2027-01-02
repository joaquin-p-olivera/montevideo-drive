import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import record from '../../pipeline/reference/places/buceo-solano-beach-access.json' with { type: 'json' };
import { tileBounds, tileId, worldGrid } from '../src/world/grid.mjs';
import { LAYERS, StreamManager } from '../src/world/streaming.mjs';
import { solanoLookup } from '../src/world/regional-solano.mjs';

const revision = 'a'.repeat(64);
const row = { ...record, tileXY: [189.4, 199.4] };
const packet = { revision, references: [row] };
function tile(y) {
  const bounds = tileBounds(1, y);
  return {
    id: tileId(1, y),
    index: [1, y],
    bounds,
    origin: [...bounds.slice(0, 2), 0],
    assets: Object.fromEntries(
      LAYERS.map((layer) => [layer, { sha256: revision, path: 'assets/' + revision + '.glb', bytes: 32 }])
    ),
    buildingIds: [],
    buildingDependencies: [],
    missingBuildingReferences: [],
  };
}
const a = tile(-9),
  b = tile(-8);
a.buildingIds.push('shared');
b.buildingDependencies.push({ tile: a.id, ids: ['shared'] });
const world = {
  kind: 'regional-world',
  schemaVersion: 1,
  revision,
  grid: worldGrid,
  verticalReference: 'native-municipal-lidar-z; datum unverified',
  axes: 'GLB east, up, -north',
  tiles: [a, b],
};

test('Solano rejects stale, absent, duplicate, misplaced and elevated references', () => {
  for (const references of [
    [],
    [row, row],
    [record],
    ...[
      { owner: b.id },
      { crs: 'EPSG:4326' },
      { worldXY: [0, 0] },
      { tileXY: [189.4, 199.41] },
      { source: { ...row.source, revision: '0'.repeat(40) } },
      { z: 1 },
    ].map((delta) => [{ ...row, ...delta }]),
  ])
    assert.throws(() => solanoLookup(world, { revision, references }), /incompatible/);
  assert.throws(() => solanoLookup({ ...world, revision: 'b'.repeat(64) }, packet), /incompatible/);
  assert.throws(() => solanoLookup({ ...world, tiles: [b] }, packet), /incompatible/);
});

test('one immutable 2D status per residency, independent of retained buildings', async () => {
  const lookup = solanoLookup(world, packet);
  let fail = true,
    current = null;
  const changes = [];
  const manager = new StreamManager(
    world,
    {
      load(task) {
        if (fail && task.layer === 'props') throw Error('offline');
        return task;
      },
      attach() {},
      dispose() {},
      change(s) {
        const next = lookup(s);
        if (next !== current) changes.push(next);
        current = next;
      },
    },
    { radius: 40 }
  );
  manager.update(...row.worldXY);
  await setImmediate();
  assert.equal(current, null);
  fail = false;
  manager.retry();
  await setImmediate();
  const first = current;
  assert.equal(first.verticalSupport, null);
  assert.deepEqual(first.tileXY, row.tileXY);
  assert.throws(() => {
    first.worldXY[0] = 0;
  }, TypeError);
  assert.equal(lookup({ ...manager.snapshot(), predicted: [a.id] }), null);
  manager.update(580445.4, 6137960);
  await setImmediate();
  assert.equal(manager.snapshot().owner, b.id);
  assert.equal(current, first);
  manager.update(580445.4, 6138050);
  assert.ok(manager.snapshot().loaded.includes(a.id + '/buildings'));
  assert.equal(current, null);
  manager.update(...row.worldXY);
  await setImmediate();
  manager.close();
  assert.deepEqual(changes, [first, null, first, null]);
});
