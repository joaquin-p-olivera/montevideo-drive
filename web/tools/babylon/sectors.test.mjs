import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../../src/data.js';
import { partition } from './sectors.mjs';

test('sector ownership covers every original triangle exactly once, preserving the More access cut', async () => {
  const source = async (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const { arrays } = decodeCity(JSON.parse(await source('city.json')), await source('city.b64.txt'));
  const { retained, sectors } = partition(arrays);
  assert.ok(retained.buildings.includes(864));
  assert.ok(sectors.size > 1);
  let roofs = retained.indices.length,
    marks = 0;
  for (const {
    bounds: [x, y, X, Y],
    roof,
    mark,
  } of sectors.values()) {
    for (const group of [roof, mark]) {
      assert.equal(group.length % 21, 0);
      for (let i = 0; i < group.length; i += 7) {
        assert.ok(group[i] >= x && group[i] <= X && group[i + 1] >= y && group[i + 1] <= Y);
      }
    }
    roofs += roof.length / 7;
    marks += mark.length / 7;
  }
  assert.equal(roofs, arrays.roof_idx.length);
  assert.equal(marks, arrays.mark_pos.length / 3);
});

import { geometry, sectorCache } from '../../src/babylon/sectors.js';

test('a late sector reply cannot repopulate an abandoned view', async () => {
  const at = (x) => ({ x: x + 116, z: 188 });
  const index = [0, 700].map((x) => ({ file: String(x), bounds: [x, 0, x + 1, 1], roof: 3, mark: 0 }));
  const requests = new Map(),
    mounted = new Set();
  const view = sectorCache(
    index,
    (g) => {
      mounted.add(g);
      return g;
    },
    (g) => mounted.delete(g),
    (file) => new Promise((done) => requests.set(file, done))
  );
  view.select(at(0), 150);
  assert.equal(requests.size, 1);
  view.select(at(700), 150);
  for (const done of requests.values()) done(new ArrayBuffer(84));
  await view.ready();
  assert.equal(mounted.size, 1);
  assert.equal(view.stats().downloads, 1);
  view.select(at(0), 150);
  assert.equal(view.stats().released, 1);
  requests.get('0')(new ArrayBuffer(84));
  await view.ready();
  assert.equal(view.stats().downloads, 2);
  assert.equal(mounted.size, 1);
  assert.throws(() => geometry(index[0], new ArrayBuffer(4)), /incompleto/);
});

test('sector indices stay lossless on both sides of the WebGPU 16-bit boundary', async () => {
  const { geometry } = await import('../../src/babylon/sectors.js');
  for (const count of [6, 65535, 65538]) {
    const [mesh] = geometry({ roof: count, mark: 0 }, new Float32Array(7 * count).buffer);
    assert.equal(mesh.indices.at(-1), count - 1);
    assert.equal(mesh.indices.byteLength, count * (count > 65535 ? 4 : 2));
  }
});

import { sectorIndex } from '../../src/world/sector-window.mjs';
const focus = (x, y = 0) => ({ x: x + 116, z: 188 - y });
const cell = (x, y = 0) => ({ file: x + '_' + y, bounds: [x, y, x + 1, y + 1], roof: 3, mark: 0 });
const triangle = () => new ArrayBuffer(84);
const mounted = (g) => g;
const ignore = () => {};

test('large irregular catalogs visit local buckets and include crossing triangles exactly once', () => {
  const catalog = Array.from({ length: 10000 }, (_, i) =>
    cell(((i % 100) - 50) * 128, (Math.floor(i / 100) - 50) * 128)
  );
  const crossing = { ...cell(-999), bounds: [-900, -900, 20, 10] };
  const query = sectorIndex([...catalog, crossing]);
  Object.defineProperty(catalog[0], 'bounds', {
    get() {
      throw Error('scanned a remote cell');
    },
  });
  const hits = query(-1, -1, 2).map((h) => h.tile.file);
  assert.deepEqual(hits, ['-999_0', '0_0']);
  assert.deepEqual(
    query(-128, 0, 0)
      .map((h) => h.tile.file)
      .sort(),
    ['-128_0', '-999_0']
  );
});

test('nearest first with a hard concurrency limit, readiness covers queued tasks', async () => {
  const requests = [];
  const view = sectorCache(
    [125, 90, 20, 0].map((x) => cell(x)),
    mounted,
    ignore,
    (key) => new Promise((done) => requests.push({ key, done })),
    { maxConcurrent: 2 }
  );
  view.select(focus(0), 100);
  const settled = view.ready();
  assert.deepEqual(
    requests.map((r) => r.key),
    ['0_0', '20_0']
  );
  assert.equal(view.stats().queued, 2);
  for (let i = 0; i < 4; i++) {
    assert.ok(view.stats().pending <= 2);
    requests[i].done(triangle());
    await new Promise((resolve) => setImmediate(resolve));
  }
  await settled;
  assert.deepEqual(
    requests.map((r) => r.key),
    ['0_0', '20_0', '90_0', '125_0']
  );
  assert.equal(view.stats().loaded, 4);
  assert.equal(view.stats().decodedAndReservedBytes, 600);
});

test('a teleport cancels inflight, skips stale queued work and retargets ready before decode', async () => {
  const requests = [];
  const view = sectorCache(
    [0, 30, 1000].map((x) => cell(x)),
    mounted,
    ignore,
    (key, signal) => new Promise((done) => requests.push({ key, signal, done })),
    { maxConcurrent: 1 }
  );
  view.select(focus(0), 100);
  const settled = view.ready();
  view.select(focus(1000), 100);
  assert.ok(requests[0].signal.aborted);
  requests[0].done(new ArrayBuffer(1));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    requests.map((r) => r.key),
    ['0_0', '1000_0']
  );
  requests[1].done(triangle());
  await settled;
  assert.equal(view.stats().cancelled, 1);
  assert.equal(view.stats().errors, 0);
  assert.equal(view.stats().loaded, 1);
  view.close();
  assert.equal(view.stats().decodedAndReservedBytes, 0);
});

test('memory pressure evicts the retention margin before any visible geometry', async () => {
  const view = sectorCache([cell(0), cell(150)], mounted, ignore, async () => triangle(), { maxBytes: 150 });
  view.select(focus(0), 100);
  await view.ready();
  view.select(focus(150), 100);
  await view.ready();
  assert.equal(view.stats().released, 1);
  assert.equal(view.stats().decodedAndReservedBytes, 150);
  view.select(focus(75), 100);
  await view.ready();
  assert.equal(view.stats().overBudgetBytes, 150);
  assert.equal(view.stats().loaded, 2);
});

test('a missing visible cell fails the barrier, waits for cooldown, then retries', async (t) => {
  let now = 5000,
    attempts = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'warn', ignore);
  const view = sectorCache([cell(0)], mounted, ignore, async () =>
    ++attempts === 1 ? new ArrayBuffer(4) : triangle()
  );
  view.select(focus(0), 100);
  await assert.rejects(view.ready(), /Faltan sectores/);
  view.select(focus(0), 100);
  assert.equal(attempts, 1);
  now += 3001;
  view.select(focus(0), 100);
  await view.ready();
  assert.equal(view.stats().errors, 1);
  assert.equal(view.stats().loaded, 1);
});

test('a long traversal and return keep only the neighborhood resident', async () => {
  const catalog = Array.from({ length: 10000 }, (_, i) => cell(i * 128));
  const live = new Set();
  const view = sectorCache(
    catalog,
    (g) => {
      live.add(g);
      return g;
    },
    (g) => live.delete(g),
    async () => triangle()
  );
  for (let i = 0; i <= 200; i++) {
    view.select(focus((100 - Math.abs(i - 100)) * 128), 260);
    await view.ready();
    assert.ok(live.size <= 6);
    assert.equal(view.stats().decodedAndReservedBytes, 150 * live.size);
  }
  // Three cells at origin, 100 new on the way out, 98 reloaded on return.
  assert.equal(view.stats().downloads, 201);
  assert.equal(view.stats().released, 198);
  view.close();
  assert.equal(live.size, 0);
});

test('the published Buceo route covers every required file with bounded parallel reads', async () => {
  const base = new URL('../../public/babylon/sectors/', import.meta.url);
  const { tiles } = JSON.parse(await readFile(new URL('index.json', base), 'utf8'));
  const { gunzipSync } = await import('node:zlib');
  const seen = new Set(),
    resident = new Set();
  let peak = 0,
    active = 0;
  // Track identities through the geometry conversion, including concurrent
  // arrivals. Count a file only when its buffers have actually been attached.
  const view = sectorCache(
    tiles,
    (_groups, tile) => {
      const key = tile.file;
      resident.add(key);
      seen.add(key);
      return key;
    },
    (key) => resident.delete(key),
    async (key) => {
      peak = Math.max(peak, ++active);
      try {
        const bytes = gunzipSync(await readFile(new URL(key, base)));
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      } finally {
        active--;
      }
    }
  );
  for (const y of [-450, -285, -120, 0, 120, 285, 450]) {
    for (let x = -500; x <= 500; x += 40) {
      view.select(focus(x, y), 260);
      await view.ready();
      for (const {
        file,
        bounds: [w, s, e, n],
      } of tiles) {
        const d = Math.hypot(Math.max(0, w - x, x - e), Math.max(0, s - y, y - n));
        if (d <= 296) assert.ok(resident.has(file), file);
        if (d > 325) assert.ok(!resident.has(file), file);
      }
    }
  }
  assert.equal(view.stats().errors, 0);
  assert.equal(seen.size, tiles.length);
  assert.ok(peak <= 6);
  view.close();
  assert.equal(resident.size, 0);
  assert.equal(view.stats().decodedAndReservedBytes, 0);
});

test('preloading shares both decoded and outstanding sectors with Play without fetching twice', async () => {
  const requests = new Map();
  const cache = sectorCache(
    [cell(0), cell(10)],
    undefined,
    undefined,
    (key) =>
      new Promise((resolve) => {
        assert.ok(!requests.has(key));
        requests.set(key, resolve);
      })
  );
  cache.select(focus(0), 100);
  requests.get('0_0')(triangle());
  await new Promise((resolve) => setImmediate(resolve));
  const visible = new Set();
  cache.connect(
    (groups) => {
      visible.add(groups);
      return groups;
    },
    (groups) => visible.delete(groups)
  );
  assert.equal(visible.size, 1);
  assert.equal(cache.stats().readyBeforeConnect, 1);
  cache.select(focus(1), 100);
  requests.get('10_0')(triangle());
  await cache.ready();
  assert.equal(visible.size, 2);
  assert.equal(cache.stats().downloads, 2);
  assert.throws(() => cache.connect(mounted, ignore), /already connected/);
  cache.select(focus(900), 100);
  assert.equal(visible.size, 0);
  cache.close();
});

test('a drone can reuse decoded roofs on landing but never compete with current coverage', async () => {
  for (const maxBytes of [150, 300]) {
    const view = sectorCache([cell(0), cell(900), cell(1800)], mounted, ignore, async () => triangle(), {
      maxBytes,
    });
    for (const x of [0, 900, 1800, 0]) {
      view.select(focus(x), 100, x !== 0);
      await view.ready();
      assert.ok(view.stats().decodedAndReservedBytes <= maxBytes);
      assert.equal(view.stats().overBudgetBytes, 0);
    }
    assert.equal(view.stats().downloads, maxBytes === 150 ? 4 : 3);
    assert.equal(view.stats().loaded, 1);
    view.close();
  }
});
