import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldGrid, tileBounds } from '../src/world/grid.mjs';
import { StreamManager, planSelection, validateCatalog } from '../src/world/streaming.mjs';
import { nearIndex, loadGroups, loadNearIndex } from '../src/world/regional-near.mjs';

const sha = 'c'.repeat(64);
const id = 'x0_y0';
const origin = [...worldGrid.anchor, 0];
const assets = Object.fromEntries(
  ['terrain', 'buildings', 'streets', 'props'].map((name) => [
    name,
    { path: 'assets/' + sha + '.glb', sha256: sha, bytes: 100 },
  ])
);
const catalog = {
  kind: 'regional-world',
  schemaVersion: 1,
  grid: worldGrid,
  axes: 'GLB east, up, -north',
  verticalReference: 'native-municipal-lidar-z; datum unverified',
  revision: sha,
  tiles: [
    {
      id,
      origin,
      assets,
      index: [0, 0],
      bounds: tileBounds(0, 0),
      buildingIds: [],
      buildingDependencies: [],
      missingBuildingReferences: [],
    },
  ],
};
const descriptor = {
  kind: 'regional-stream-detail',
  schemaVersion: 1,
  inspectionOnly: true,
  worldRevision: sha,
  integration: sha,
  tiles: [
    {
      id,
      origin,
      package: sha,
      base: { terrain: sha, buildings: sha, streets: sha },
      members: ['shell.glb', 'near.glb'].map((name) => ({ name, sha256: sha, bytes: 150 })),
    },
  ],
};
const near = nearIndex(descriptor, catalog);
const position = worldGrid.anchor.map((x) => x + 128);
test('reject a mixed base, partial pair, repeated owner or forged model path', () => {
  for (const mutate of [
    (d) => (d.worldRevision = 'b'.repeat(64)),
    (d) => d.tiles[0].origin[0]++,
    (d) => (d.tiles[0].base.streets = 'b'.repeat(64)),
    (d) => d.tiles[0].members.pop(),
    (d) => d.tiles.push(d.tiles[0]),
    (d) => (d.tiles[0].members[0].name = '../shell.glb'),
  ]) {
    const index = structuredClone(descriptor);
    mutate(index);
    assert.throws(() => nearIndex(index, catalog));
  }
});
test('pin the raw index bytes before interpreting paths', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(descriptor)));
  await assert.rejects(loadNearIndex('https://example.org/world.json', catalog, sha), /checksum/);
});
test('reserve all members or keep the complete base when a single byte short', () => {
  const tiles = validateCatalog(catalog);
  assert.equal(planSelection(tiles, ...position, { near, maxBytes: 699 }).bytes, 400);
  assert.equal(planSelection(tiles, ...position, { near, maxBytes: 700 }).bytes, 700);
  const neighbor = planSelection(tiles, origin[0] - 1, origin[1] + 128, { near, radius: 80 });
  assert.equal(neighbor.bytes, 400);
});
test('discard partial groups after corruption or cancellation', async () => {
  for (const abort of [false, true]) {
    const control = new AbortController();
    let released = 0;
    const task = { tile: catalog.tiles[0], layer: 'near', asset: near.get(id), key: id + '/near' };
    await assert.rejects(
      loadGroups(task, control.signal, async (asset) => {
        if (asset.name === 'near.glb') {
          if (!abort) throw new Error('Invalid checksum');
          control.abort();
        }
        return {
          container: {
            dispose() {
              released++;
            },
          },
        };
      })
    );
    assert.equal(released, abort ? 2 : 1);
  }
});
test('evict and restore detail while leaving an adjacent base resident', async () => {
  const released = [];
  const manager = new StreamManager(
    catalog,
    {
      async load(task) {
        return task.key;
      },
      attach() {},
      dispose(key) {
        released.push(key);
      },
    },
    { near, maxBytes: 700 }
  );
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  manager.update(...position);
  await settle();
  assert.equal(manager.snapshot().residentAndReservedBytes, 700);
  manager.update(origin[0] - 1, origin[1] + 128);
  assert.deepEqual(released, [id + '/near']);
  manager.update(...position);
  await settle();
  assert.equal(manager.snapshot().residentAndReservedBytes, 700);
  manager.close();
  assert.equal(manager.snapshot().residentAndReservedBytes, 0);
});
