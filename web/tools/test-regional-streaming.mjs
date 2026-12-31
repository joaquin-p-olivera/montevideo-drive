import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { worldGrid, tileBounds, tileId } from '../src/world/grid.mjs';
import { labExit } from '../src/world/regional-lab-exit.mjs';
import { ResourceWindow, StreamManager, validateCatalog, planSelection } from '../src/world/streaming.mjs';

const sha = 'a'.repeat(64);
function tile(x, y, buildingIds = []) {
  const bounds = tileBounds(x, y);
  return {
    id: tileId(x, y),
    index: [x, y],
    bounds,
    origin: [bounds[0], bounds[1], 0],
    assets: Object.fromEntries(
      ['terrain', 'streets', 'buildings', 'props'].map((layer) => [
        layer,
        { sha256: sha, path: 'assets/' + sha + '.glb', bytes: 100 },
      ])
    ),
    buildingIds,
    buildingDependencies: [],
    missingBuildingReferences: [],
  };
}
function fixture() {
  const a = tile(0, -9, ['a', 'b']),
    b = tile(1, -9, ['c']);
  a.buildingDependencies.push({ tile: b.id, ids: ['c'] });
  b.buildingDependencies.push({ tile: a.id, ids: ['a'] });
  return {
    kind: 'regional-world',
    schemaVersion: 1,
    revision: sha,
    grid: worldGrid,
    verticalReference: 'native-municipal-lidar-z; datum unverified',
    axes: 'GLB east, up, -north',
    tiles: [a, b, tile(2, -9)],
  };
}
const A = [580100, 6137800],
  B = [580350, 6137800],
  OUT = [570000, 6120000];
const center = (t) => [(t.bounds[0] + t.bounds[2]) / 2, (t.bounds[1] + t.bounds[3]) / 2];
const tick = () => new Promise((r) => setImmediate(r));
const settled = async (manager) => {
  for (let i = 0; i < 30; i++) {
    await tick();
    if (!manager.pending.size) return;
  }
  throw Error('Not settled');
};
function checkExit(catalog) {
  const tiles = validateCatalog(catalog);
  for (const radius of [0, 80, 8 * worldGrid.tileSizeMeters]) {
    const exit = labExit(catalog.tiles, radius);
    assert.deepEqual(labExit([...catalog.tiles].reverse(), radius), exit);
    const plan = planSelection(tiles, ...exit, { radius });
    assert.equal(plan.missing, true);
    assert.deepEqual(plan.active, []);
    assert.equal(plan.tasks.size, 0);
    assert.equal(plan.bytes, 0);
  }
}

test('the lab exits beyond streaming range when batch seven changes the first tile', () => {
  const catalog = fixture();
  const first = tile(-10, -1);
  catalog.tiles = [first, tile(-10, -10), tile(-20, -11)];
  const [x, y] = first.bounds;
  const previous = planSelection(validateCatalog(catalog), x - 2500, y - 2500, { radius: 0 });
  assert.deepEqual(previous.active, ['x-20_y-11']);
  checkExit(catalog);
});

test('reject duplicate, forged path, inconsistent origin and unresolved internal dependency', () => {
  for (const mutate of [
    (x) => x.tiles.push(x.tiles[0]),
    (x) => (x.tiles[1].assets.props.path = '../other'),
    (x) => (x.tiles[0].origin[2] = 10),
    (x) => (x.tiles[0].buildingDependencies[0].ids = ['unknown']),
    (x) => x.tiles[1].buildingIds.push('a'),
  ]) {
    const x = fixture();
    mutate(x);
    assert.throws(() => validateCatalog(x));
  }
});
test('half-open selection, near-edge prefetch and building-only cross-tile dependencies', () => {
  const tiles = validateCatalog(fixture());
  const a = planSelection(tiles, ...A, { radius: 0 });
  assert.deepEqual(a.active, ['x0_y-9']);
  assert.equal(a.tasks.size, 5);
  assert.deepEqual(a.tasks.get('x1_y-9/buildings').ids, ['c']);
  assert.equal(a.tasks.has('x1_y-9/terrain'), false);
  const seam = planSelection(tiles, 580256, A[1], { radius: 0 });
  assert.deepEqual(seam.active, ['x1_y-9']);
  assert.deepEqual(seam.tasks.get('x0_y-9/buildings').ids, ['a']);
  const near = planSelection(tiles, 580245, A[1], { radius: 20 });
  assert.deepEqual(near.active, ['x0_y-9', 'x1_y-9']);
  assert.equal(near.tasks.get('x1_y-9/buildings').ids, null);
  assert.equal(near.tasks.size, 8);
  assert.equal(planSelection(tiles, ...OUT).missing, true);
});
test('bounded directional prefetch anticipates movement, preserving current core and budgets', () => {
  const tiles = validateCatalog(fixture());
  const stationary = planSelection(tiles, ...A, { radius: 80 });
  assert.deepEqual(stationary.active, ['x0_y-9']);
  const forward = planSelection(tiles, ...A, { radius: 80, velocity: [65, 0] });
  assert.ok(forward.predicted.includes('x1_y-9'));
  assert.equal(forward.lookAheadMeters, 192);
  assert.deepEqual(planSelection(tiles, ...A, { radius: 80, velocity: [-65, 0] }).active, stationary.active);
  assert.deepEqual(planSelection(tiles, ...A, { radius: 0, velocity: [65, 0] }).active, stationary.active);
  const limited = planSelection(tiles, ...A, { radius: 80, velocity: [65, 0], maxTiles: 1, maxBytes: 500 });
  assert.deepEqual(limited.active, stationary.active);
  assert.equal(limited.bytes, 500);
  assert.throws(() => planSelection(tiles, ...A, { velocity: [Infinity, 0] }));
});
test('byte budget admission includes dependencies atomically', () => {
  const tiles = validateCatalog(fixture());
  const none = planSelection(tiles, ...A, { radius: 0, maxBytes: 499 });
  assert.deepEqual(none.active, []);
  assert.equal(none.tasks.size, 0);
  const limited = planSelection(tiles, 580245, A[1], { radius: 40, maxBytes: 500 });
  assert.deepEqual(limited.active, ['x0_y-9']);
  assert.equal(limited.bytes, 500);
  assert.deepEqual(limited.skipped, ['x1_y-9']);
});
test('crossing updates building visibility, reuses both building layers and frees other resources', async () => {
  const attached = new Map(),
    disposed = [],
    starts = [];
  const manager = new StreamManager(
    fixture(),
    {
      async load(task) {
        starts.push(task.key);
        return { key: task.key };
      },
      attach(r) {
        attached.set(r.key, null);
      },
      visibility(r, t) {
        attached.set(r.key, t.ids);
      },
      dispose(r) {
        assert.ok(attached.delete(r.key));
        disposed.push(r.key);
      },
    },
    { radius: 0, maxConcurrent: 2, maxBytes: 500 }
  );
  manager.update(...A);
  await settled(manager);
  assert.equal(attached.size, 5);
  assert.deepEqual(attached.get('x1_y-9/buildings'), ['c']);
  manager.update(...B);
  await settled(manager);
  assert.equal(attached.size, 5);
  assert.deepEqual(attached.get('x0_y-9/buildings'), ['a']);
  assert.equal(attached.get('x1_y-9/buildings'), null);
  assert.equal(starts.filter((x) => x.endsWith('/buildings')).length, 2);
  assert.equal(disposed.length, 3);
  manager.update(...OUT);
  assert.equal(attached.size, 0);
  assert.equal(manager.snapshot().residentAndReservedBytes, 0);
  manager.close();
});
test('cancel obsolete inflight work; stale parse result is disposed, never attached', async () => {
  const pending = [],
    disposed = [],
    attached = [];
  const manager = new StreamManager(
    fixture(),
    {
      load(task, signal) {
        return new Promise((resolve) => pending.push({ task, signal, resolve }));
      },
      attach: (r) => attached.push(r),
      dispose: (r) => disposed.push(r),
    },
    { radius: 0, maxConcurrent: 1, maxBytes: 500 }
  );
  manager.update(...A);
  manager.update(...B);
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(manager.snapshot().residentAndReservedBytes, 100);
  pending[0].resolve('stale');
  await tick();
  assert.deepEqual(disposed, ['stale']);
  assert.deepEqual(attached, []);
  assert.equal(pending[1].task.tile.id, 'x1_y-9');
  manager.close();
  pending[1].resolve('closed');
  await tick();
  assert.deepEqual(disposed, ['stale', 'closed']);
  assert.equal(manager.pending.size, 0);
});
test('failed layer does not create an endless retry loop; explicit retry works', async () => {
  let fail = true,
    attempts = 0;
  const manager = new StreamManager(
    fixture(),
    {
      async load(t) {
        if (t.layer === 'terrain') {
          attempts++;
          if (fail) throw Error('offline');
        }
        return t;
      },
      attach() {},
      dispose() {},
    },
    { radius: 0 }
  );
  manager.update(...A);
  await settled(manager);
  assert.equal(manager.errors.size, 1);
  manager.update(...A);
  await tick();
  assert.equal(attempts, 1);
  fail = false;
  manager.retry();
  await settled(manager);
  assert.equal(manager.errors.size, 0);
  assert.equal(manager.loaded.size, 5);
  manager.close();
});

if (process.env.REGIONAL_CATALOG)
  test('real catalog: all assets and boundary dependencies are selectable', () => {
    const catalog = JSON.parse(fs.readFileSync(process.env.REGIONAL_CATALOG, 'utf8'));
    checkExit(catalog);
    const tiles = validateCatalog(catalog);
    for (const t of tiles.values()) {
      const plan = planSelection(tiles, ...center(t), { radius: 0 });
      assert.deepEqual(plan.active, [t.id]);
      assert.equal(plan.tasks.size, 4 + t.buildingDependencies.length);
    }
  });

test('a rejected fetch on a fast sector change does not poison a later revisit', async () => {
  const manager = new StreamManager(
    fixture(),
    {
      async load(task, signal) {
        await tick();
        signal.throwIfAborted();
        return task.key;
      },
      attach() {},
      dispose() {},
    },
    { radius: 0 }
  );
  manager.update(...A);
  assert.ok(manager.pending.size > 0);
  manager.update(...B);
  await settled(manager);
  assert.ok(manager.metrics.cancelled > 0);
  assert.deepEqual(manager.snapshot().errors, {});
  manager.update(...A);
  await settled(manager);
  const { loaded, desired, errors } = manager.snapshot();
  assert.deepEqual(errors, {});
  assert.deepEqual(loaded.sort(), desired.sort());
  manager.close();
});

test('reserve all measured packets before any estimate, even for the current sector', () => {
  const catalog = fixture();
  const tiles = validateCatalog(catalog);
  const [a, b] = catalog.tiles;
  const pos = [a.bounds[2] - 1, A[1]];
  const core = planSelection(tiles, ...pos, { radius: 3 });
  const measured = { bytes: 40 },
    estimate = { bytes: 30 };
  const mixed = { bytes: 70, measured, estimate };
  const facades = new Map([
    [a.id, mixed],
    [b.id, mixed],
  ]);
  const at = (extra) => planSelection(tiles, ...pos, { radius: 3, maxBytes: core.bytes + extra, facades });
  assert.equal(at(80).tasks.get(a.id + '/facades').asset, measured);
  assert.equal(at(80).tasks.get(b.id + '/facades').asset, measured);
  assert.equal(at(110).tasks.get(a.id + '/facades').asset, mixed);
  assert.equal(at(110).tasks.get(b.id + '/facades').asset, measured);
  assert.equal(at(140).bytes, core.bytes + 140);
  facades.set(a.id, { bytes: 30, estimate });
  assert.equal(at(40).tasks.has(a.id + '/facades'), false);
  assert.equal(at(40).tasks.get(b.id + '/facades').asset, measured);
});

test('changing facade allowance cancels pending upgrades and releases oversized resident batches', async () => {
  const catalog = fixture();
  const [a] = catalog.tiles;
  const key = a.id + '/facades';
  const measured = { bytes: 40 },
    mixed = { bytes: 70, measured, estimate: { bytes: 30 } };
  const mounted = [],
    disposed = [];
  let resolve;
  const manager = new StreamManager(
    catalog,
    {
      async load(task) {
        if (task.key === key && !resolve)
          await new Promise((done) => {
            resolve = done;
          });
        return task;
      },
      attach(task) {
        if (task.key === key) mounted.push(task.asset);
      },
      dispose(task) {
        if (task.key === key) disposed.push(task.asset);
      },
    },
    { radius: 3, maxBytes: 840, facades: new Map([[a.id, mixed]]) }
  );
  const edge = [a.bounds[2] - 1, A[1]];
  manager.update(...A);
  await tick();
  assert.equal(manager.pending.get(key).task.asset, mixed);
  manager.update(...edge);
  assert(manager.pending.get(key).controller.signal.aborted);
  resolve();
  await settled(manager);
  assert.deepEqual(mounted, [measured]);
  assert.deepEqual(disposed, [mixed]);
  assert.equal(manager.snapshot().residentAndReservedBytes, 840);
  manager.update(...A);
  await settled(manager);
  manager.update(...edge);
  await settled(manager);
  assert.deepEqual(mounted, [measured, mixed, measured]);
  assert.deepEqual(disposed, [mixed, measured, mixed]);
  assert.equal(manager.snapshot().residentAndReservedBytes, 840);
  manager.close();
});

const slot = 'x1_y-8/props';
const baseHash = 'd3dd5c6ff5ed81e621313f54e4fd535f9d868eee52bf58a9d60f759598dbd855';
const replacementHash = '92aad9d9321cc0d1f2a5572cfa192390e8ff3f3ca879133e3c170a910889f006';
function variant(hash, revision = sha) {
  const tile = { id: 'x1_y-8' };
  const asset = { sha256: hash, bytes: hash === baseHash ? 91420 : 91164 };
  const task = { key: slot, tile, layer: 'props', asset };
  return { revision, active: [tile.id], skipped: [], tasks: new Map([[slot, task]]), bytes: asset.bytes };
}
function probe(load) {
  const attached = [],
    disposed = [];
  const queue = new ResourceWindow(
    {
      load,
      attach(resource, task) {
        attached.push([resource, task.asset.sha256]);
      },
      dispose(resource) {
        disposed.push(resource);
      },
    },
    { maxConcurrent: 2, maxBytes: 91420 }
  );
  return { queue, attached, disposed };
}

test('resident content is reused by digest, replaced by hash or revision, and restored after eviction', async () => {
  const { queue, attached, disposed } = probe(async (t) => t.asset.sha256);
  const next = 'b'.repeat(64);
  for (const selection of [
    variant(baseHash),
    variant(baseHash),
    variant(replacementHash),
    variant(replacementHash, next),
    { tasks: new Map(), active: [], skipped: [], bytes: 0 },
    variant(baseHash),
  ]) {
    queue.apply(selection);
    await settled(queue);
    assert.equal(queue.snapshot().residentAndReservedBytes, selection.bytes);
  }
  assert.deepEqual(
    attached.map(([hash]) => hash),
    [baseHash, replacementHash, replacementHash, baseHash]
  );
  assert.deepEqual(disposed, [baseHash, replacementHash, replacementHash]);
  queue.close();
  assert.equal(queue.snapshot().residentAndReservedBytes, 0);
});

test('late props parse cannot attach under a new hash or a new generation of the original hash', async () => {
  for (const revisit of [false, true]) {
    const gate = Promise.withResolvers();
    let first;
    const { queue, attached, disposed } = probe(async (t, signal) => {
      if (!first) {
        first = signal;
        await gate.promise;
      }
      return t.asset.sha256;
    });
    queue.apply(variant(baseHash));
    queue.apply(variant(replacementHash));
    if (revisit) queue.apply(variant(baseHash));
    assert.equal(first.aborted, true);
    assert.equal(queue.snapshot().residentAndReservedBytes, 91420);
    assert.equal(queue.metrics.started, 1);
    gate.resolve();
    await settled(queue);
    const expected = revisit ? baseHash : replacementHash;
    assert.deepEqual(attached, [[expected, expected]]);
    assert.deepEqual(disposed, [baseHash]);
    assert.equal(queue.metrics.cancelled, 1);
    assert.equal(queue.metrics.started, 2);
    queue.close();
  }
});

test('integrity failure blocks only that version and never attaches corrupt bytes', async () => {
  const { queue, attached } = probe(async (t) => {
    if (t.asset.sha256 === replacementHash) throw Error('Checksum incorrecto');
    return t.asset.sha256;
  });
  queue.apply(variant(replacementHash));
  await settled(queue);
  queue.apply(variant(replacementHash));
  assert.equal(queue.metrics.started, 1);
  assert.equal(queue.errors.get(slot), 'Checksum incorrecto');
  assert.equal(queue.snapshot().residentAndReservedBytes, 0);
  queue.apply(variant(baseHash));
  await settled(queue);
  assert.equal(queue.errors.size, 0);
  assert.deepEqual(attached, [[baseHash, baseHash]]);
  queue.close();
});

test('equal byte counts cannot hide a hash, sector or layer change in the same slot', async () => {
  const { queue, attached, disposed } = probe(async (t) => t.asset.sha256);
  const other = 'c'.repeat(64);
  for (const [hash, id, layer] of [
    [replacementHash, 'x1_y-8', 'props'],
    [other, 'x1_y-8', 'props'],
    [other, 'x0_y-8', 'props'],
    [other, 'x0_y-8', 'buildings'],
  ]) {
    const selection = variant(hash);
    const task = selection.tasks.get(slot);
    task.tile.id = id;
    task.layer = layer;
    queue.apply(selection);
    await settled(queue);
  }
  assert.equal(attached.length, 4);
  assert.deepEqual(disposed, [replacementHash, other, other]);
  queue.close();
});

test('a reused props descriptor cannot lend cancelled bytes to terrain before settlement', async () => {
  for (const outcome of ['resolve', 'reject', 'revisit']) {
    const gate = Promise.withResolvers();
    const started = [],
      attached = [],
      disposed = [];
    const queue = new ResourceWindow(
      {
        async load(task) {
          const hash = task.asset.sha256;
          started.push(hash);
          if (started.length === 1) await gate.promise;
          return hash;
        },
        attach(resource) {
          attached.push(resource);
        },
        dispose(resource) {
          disposed.push(resource);
        },
      },
      { maxConcurrent: 2, maxBytes: 884544 }
    );
    const selection = variant(baseHash);
    const descriptor = selection.tasks.get(slot).asset;
    queue.apply(selection);
    Object.assign(descriptor, { sha256: replacementHash, bytes: 91164 });
    const terrain = 'x0_y-7/terrain';
    selection.tasks.set(terrain, {
      key: terrain,
      layer: 'terrain',
      tile: { id: 'x0_y-7' },
      asset: { bytes: 793380, sha256: sha },
    });
    selection.bytes = 884544;
    queue.apply(selection);
    assert.deepEqual(started, [baseHash]);
    assert.equal(queue.snapshot().residentAndReservedBytes, 91420);
    assert.equal(queue.metrics.cancelled, 1);
    if (outcome === 'revisit') {
      Object.assign(descriptor, { sha256: baseHash, bytes: 91420 });
      selection.tasks.delete(terrain);
      selection.bytes = 91420;
      queue.apply(selection);
    }
    if (outcome === 'reject') gate.reject(Error('cancelled'));
    else gate.resolve();
    await settled(queue);
    assert.deepEqual(disposed, outcome === 'reject' ? [] : [baseHash]);
    assert.deepEqual(attached, outcome === 'revisit' ? [baseHash] : [replacementHash, sha]);
    assert.equal(queue.errors.size, 0);
    descriptor.bytes = 1;
    assert.equal(queue.snapshot().residentAndReservedBytes, selection.bytes);
    queue.close();
    assert.equal(queue.snapshot().residentAndReservedBytes, 0);
  }
});

test('a changed descriptor cannot mount or restart before its next selection is applied', async () => {
  const { queue, attached, disposed } = probe(async (task) => task.asset.sha256);
  const selection = variant(baseHash);
  queue.apply(selection);
  Object.assign(selection.tasks.get(slot).asset, { sha256: replacementHash, bytes: 91164 });
  selection.bytes = 91164;
  await settled(queue);
  assert.deepEqual(attached, []);
  assert.deepEqual(disposed, [baseHash]);
  assert.equal(queue.metrics.started, 1);
  assert.equal(queue.snapshot().residentAndReservedBytes, 0);
  queue.apply(selection);
  await settled(queue);
  assert.deepEqual(attached, [[replacementHash, replacementHash]]);
  assert.equal(queue.snapshot().residentAndReservedBytes, 91164);
  queue.close();
});
