import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldGrid, tileBounds } from '../src/world/grid.mjs';
import { StreamManager, planSelection, validateCatalog } from '../src/world/streaming.mjs';
import { nearIndex, loadGroups, loadNearIndex } from '../src/world/regional-near.mjs';
import {
  checkedBytes,
  crossing,
  groupKey,
  readRiveraGroup,
  RiveraInspection,
  syncRiveraProps,
} from '../src/world/rivera-inspection.mjs';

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

// The independent southern inspection keeps its original roots resident.
const south = {
  ...catalog,
  tiles: [0, 1].map((x) => {
    const bounds = tileBounds(x, -8);
    return {
      ...catalog.tiles[0],
      id: 'x' + x + '_y-8',
      index: [x, -8],
      origin: [bounds[0], bounds[1], 0],
      bounds,
    };
  }),
};
const group = {
  revision: sha,
  bytes: 300,
  members: ['x0_y-8/props', 'x1_y-8/props', 'x1_y-8/fallbackBuildings'].map((name) => ({ name, bytes: 100 })),
};
const flush = () => new Promise((resolve) => setImmediate(resolve));

function inspection(maxBytes, prepare = () => {}, mount = () => {}) {
  const live = new Set(),
    released = [];
  const manager = new RiveraInspection(
    south,
    {
      load(task, signal) {
        return loadGroups(task, signal, async (asset, name) => {
          if (task.layer === groupKey) await prepare(asset.name);
          return {
            name,
            enabled: true,
            setEnabled(value) {
              this.enabled = value;
            },
            container: {
              dispose() {
                released.push(name);
              },
            },
          };
        });
      },
      attach(resource) {
        for (const root of resource.groups) {
          mount(root.name);
          live.add(root);
        }
        syncRiveraProps(live);
      },
      dispose(resource) {
        for (const root of resource.groups) {
          live.delete(root);
          root.container.dispose();
        }
        syncRiveraProps(live);
      },
    },
    group,
    maxBytes
  );
  manager.update(...crossing);
  return { manager, live, released };
}

test('Rivera reserves all members on top of the base and leaves the original roots intact', async () => {
  assert.throws(() => new RiveraInspection(south, {}, { ...group, revision: 'bad' }), /revision/);
  const short = inspection(1099);
  await flush();
  assert.equal(short.manager.snapshot().residentAndReservedBytes, 800);
  assert.equal(short.live.size, 8);
  short.manager.close();
  const gate = Promise.withResolvers();
  const { manager, live, released } = inspection(1100, (name) =>
    name.endsWith('fallbackBuildings') ? gate.promise : null
  );
  await flush();
  const original = [...live];
  assert.equal(original.length, 8);
  assert.ok(original.every((g) => g.enabled));
  assert.equal(manager.snapshot().residentAndReservedBytes, 1100);
  gate.resolve();
  await flush();
  assert.equal(live.size, 11);
  assert.equal(original.filter((g) => !g.enabled).length, 2);
  assert.equal(manager.snapshot().residentAndReservedBytes, 1100);
  manager.update(...crossing);
  manager.selectGroup(false);
  assert.deepEqual([...live], original);
  assert.ok(original.every((g) => g.enabled));
  assert.equal(manager.snapshot().residentAndReservedBytes, 800);
  assert.equal(released.length, 3);
  manager.close();
  assert.equal(released.length, 11);
});

test('late third member cannot mount after leaving and revisiting the inspection', async () => {
  const gate = Promise.withResolvers();
  const { manager, live, released } = inspection(1100, (name) =>
    name.endsWith('fallbackBuildings') ? gate.promise : null
  );
  await flush();
  manager.update(0, 0);
  manager.update(...crossing);
  assert.equal(manager.snapshot().cancelled, 1);
  assert.equal(manager.snapshot().residentAndReservedBytes, 1100);
  assert.equal(live.size, 8);
  gate.resolve();
  await flush();
  assert.equal(released.length, 3);
  assert.equal(live.size, 11);
  assert.equal(manager.snapshot().completed, 9);
  manager.close();
  assert.equal(released.length, 14);
  assert.equal(manager.snapshot().residentAndReservedBytes, 0);
});

test('failed member or synchronous mount releases only the optional group', async () => {
  for (const failMount of [false, true]) {
    const fail = (name) => {
      if (name.endsWith('fallbackBuildings')) throw Error('damaged');
    };
    const { manager, live, released } = inspection(
      1100,
      failMount ? undefined : fail,
      failMount ? fail : undefined
    );
    await flush();
    assert.equal(manager.errors.get(groupKey), 'damaged');
    assert.equal(live.size, 8);
    assert.ok([...live].every((g) => g.enabled));
    assert.equal(manager.snapshot().residentAndReservedBytes, 800);
    assert.equal(released.length, failMount ? 3 : 2);
    assert.ok(released.every((name) => name.startsWith(groupKey + '/')));
    manager.close();
  }
});

test('reject wrong length, same-length corruption and unpinned inspection manifests', async () => {
  await assert.rejects(checkedBytes(new Response('abc'), { bytes: 4, sha256: sha }), /Tamaño/);
  await assert.rejects(checkedBytes(new Response('abc'), { bytes: 3, sha256: sha }), /Checksum/);
  await assert.rejects(readRiveraGroup(new Response('{}'), south), /Checksum/);
});
