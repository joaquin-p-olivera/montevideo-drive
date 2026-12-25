import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as Geo from '../src/geometry/index.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
import { decodeArchitecture, decodeEstimates } from '../src/corridor/street-architecture.mjs';
import { streetBatch, streetIndex, streetTile } from '../src/corridor/reviewed.mjs';
import { createStream } from '../src/corridor/stream.mjs';
import { planSelection, validateCatalog } from '../src/world/streaming.mjs';

const root = process.env.STREET_WORLD;
const url = root
  ? pathToFileURL(resolve(root, 'world.json'))
  : new URL('../public/corredor/world.json', import.meta.url);
const catalog = JSON.parse(await readFile(url));
const tiles = validateCatalog(catalog);
const pin = JSON.parse(await readFile(new URL('../src/corridor/street-pin.json', import.meta.url)));
const center = (tile) => tile.origin.slice(0, 2).map((v) => v + 128);
const serve = async (path, { signal }) => new Response(await readFile(path, { signal }));

function fixture(t, streetFacades, reviewed) {
  const scene = new Geo.Assembly();
  const ground = new CorridorGround();
  const stream = createStream({
    catalog,
    url,
    streetFacades,
    reviewed,
    scene,
    ground,
    origin: catalog.tiles[0].origin,
    ultra: true,
    options: { radius: 0, maxConcurrent: 4 },
    onAttach(group, task) {
      if (task.layer !== 'buildings') return;
      const finish = new Geo.Finish();
      for (const node of group.children) {
        node.material = finish;
        node.geometry.setAttribute(
          'aInfo',
          new Geo.Attribute(new Uint16Array(node.geometry.attributes.position.count * 4), 4)
        );
      }
    },
  });
  t.after(() => stream.close());
  return { scene, stream };
}

async function visit(stream, tile) {
  stream.update(...center(tile));
  for (let i = 0; i < 500 && stream.snapshot().pending.length; i++) await delay(10);
  const state = stream.snapshot();
  assert.deepEqual(state.errors, {}, tile.id);
  assert.ok(state.ready && state.owner === tile.id && !state.pending.length, tile.id);
  assert.ok(state.residentAndReservedBytes <= 32 * 1024 ** 2);
  assert.equal(state.desiredBytes, state.residentAndReservedBytes);
  return state;
}

test('each sector loads its measured and estimated owners after the base and evicts all layers', async (t) => {
  t.mock.method(globalThis, 'fetch', serve);
  const facades = await streetIndex(url, pin, catalog);
  const { stream, scene } = fixture(t, facades);
  const observed = new Set();
  let planned = 0,
    openings = 0,
    candidates = 0;
  const inferred = new Set();
  let estimateOpenings = 0,
    shared = 0;
  let peak = 0;
  for (const tile of tiles.values()) {
    const state = await visit(stream, tile);
    peak = Math.max(peak, state.residentAndReservedBytes);
    assert.equal(state.streetFallbacks, 0);
    assert.equal(state.estimateFallbacks, 0);
    const estimate = facades.get(tile.id)?.estimate;
    assert.equal(state.estimatedBuildings.length, estimate?.buildings ?? 0);
    assert.deepEqual(
      new Set([...state.measuredBuildings, ...state.estimatedBuildings]),
      new Set(state.streetBuildings)
    );
    const count = facades.get(tile.id)?.buildings ?? 0;
    assert.equal(state.streetBuildings.length, count, tile.id);
    if (count) {
      const detail = scene.children.find((group) =>
        group.children.some((n) => n.name.startsWith('streets/'))
      );
      assert.ok(detail && detail.children.length <= 7, 'One backing and at most six finishes');
      assert.equal(new Set(detail.children.map((n) => n.name)).size, detail.children.length);
      const [source, batch] = scene.children.find((n) => n.name === tile.id + '/buildings').children;
      const entries = await streetTile(
        url,
        { tile, asset: facades.get(tile.id) },
        new AbortController().signal
      );
      for (const entry of entries.values()) {
        if (entry.parts.length && entry.estimates) shared++;
        for (const [wall, plan] of entry.estimates ?? []) {
          assert(!inferred.has(wall));
          inferred.add(wall);
          estimateOpenings += plan.openings.length;
        }
        for (const plan of entry.architecture.values()) {
          planned++;
          openings += plan.openings.length;
          candidates += plan.openings.filter((o) => o.candidate).length;
        }
      }
      let offset = 0;
      let cursor = 0;
      for (const node of source.children) {
        const entry = entries.get(node.userData.name || node.name);
        const removed = new Set(entry?.removed);
        const indices = node.geometry.index.array;
        if (!entry || entry.removed) {
          for (let i = 0; i < indices.length; i++) {
            if (!removed.has(Math.floor(i / 3))) {
              assert.equal(batch.geometry.index.array[cursor++], indices[i] + offset);
            }
          }
        }
        offset += node.geometry.attributes.position.count;
      }
      assert.equal(batch.geometry.drawRange.count, cursor);
    }
    for (const id of state.streetBuildings) {
      assert.ok(tile.buildingIds.includes(id) && !observed.has(id));
      observed.add(id);
    }
    stream.update(0, 0);
    assert.equal(scene.children.length, 0);
    assert.equal(stream.snapshot().memory.bytes, 0);
  }
  if (process.env.STREET_REPORT) {
    const { architecture, estimates } = JSON.parse(await readFile(process.env.STREET_REPORT));
    assert.ok(architecture);
    assert.equal(inferred.size, estimates.walls ?? 0);
    assert.equal(
      inferred.size,
      Object.values(estimates.typologies).reduce((a, b) => a + b, 0)
    );
    assert.equal(estimateOpenings, (estimates.candidate ?? 0) + (estimates.procedural ?? 0));
    assert.equal(shared, estimates.sharedBuildings ?? 0);
    assert.equal(planned, architecture.walls ?? 0);
    assert.equal(openings, (architecture.procedural ?? 0) + (architecture.candidate ?? 0));
    assert.equal(candidates, architecture.candidate ?? 0);
  }
  console.log({
    sectors: tiles.size,
    packages: facades.size,
    buildings: observed.size,
    peak,
    inferred: inferred.size,
    estimateOpenings,
    shared,
    planned,
    openings,
    candidates,
  });
});

test('corrupt street layers leave buildings intact and do not delay the base reservation', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', serve);
  const facades = await streetIndex(url, pin, catalog);
  await assert.rejects(streetIndex(url, pin, { ...catalog, revision: 'mixed' }));
  if (!facades.size) return t.skip('No measured owners in this catalog');
  const tile = tiles.get(facades.keys().next().value);
  const pos = center(tile);
  const core = planSelection(tiles, ...pos, { radius: 0 });
  assert.deepEqual(planSelection(tiles, ...pos, { radius: 0, maxBytes: core.bytes, facades }), core);
  mock.mock.mockImplementation((path, opts) =>
    path.pathname.endsWith('.json.gz') ? new Response('broken') : serve(path, opts)
  );
  t.mock.method(console, 'warn', () => {});
  const { stream, scene } = fixture(t, facades);
  const state = await visit(stream, tile);
  assert.equal(state.streetFallbacks, 1);
  assert.deepEqual(state.streetBuildings, []);
  const [source, batch] = scene.children.find((n) => n.name === tile.id + '/buildings').children;
  assert.equal(
    batch.geometry.drawRange.count,
    source.children.reduce((n, m) => n + m.geometry.index.count, 0)
  );
});

test('bad dictionary offsets, mixed levels and mismatched tier counts fail closed', async (t) => {
  const tile = catalog.tiles.find((row) => row.buildingIds.length);
  const quad = {
    wall: 'one',
    material: 'glass',
    roughness: 0.14,
    position: [btoa('1234'), btoa('\0'.repeat(12))],
    color: [btoa('abcd'), btoa('\0'.repeat(4))],
  };
  const packet = {
    id: tile.id,
    origin: tile.origin,
    buildingsSha256: tile.assets.buildings.sha256,
    buildings: [{ id: tile.buildingIds[0], shell: btoa('\0'.repeat(36)), parts: [quad] }],
  };
  let bytes;
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(bytes, { headers: { 'Content-Encoding': 'gzip' } })
  );
  const decode = (near = 1) => {
    bytes = Buffer.from(JSON.stringify(packet));
    const asset = {
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      walls: 1,
      buildings: 1,
      near,
    };
    return streetTile(url, { tile, asset }, new AbortController().signal);
  };
  const entry = (await decode()).get(tile.buildingIds[0]);
  assert.equal(Buffer.from(entry.parts[0].position.buffer).toString(), '1234'.repeat(12));
  assert.equal(Buffer.from(entry.parts[0].color).toString(), 'abcd'.repeat(4));
  await assert.rejects(decode(0));
  packet.buildings[0].parts.push({ ...quad, lod: 'far' });
  await assert.rejects(decode());
  packet.buildings[0].parts.pop();
  const building = packet.buildings[0];
  building.sourceTriangles = 3;
  building.shell = '';
  for (const removed of [[1, 1], [2, 1], [0, 1, 2], [-1], [3], [0.5], []]) {
    building.removed = removed;
    await assert.rejects(decode());
  }
  building.removed = [1];
  assert.deepEqual((await decode()).get(building.id).removed, [1]);
  quad.position[1] = btoa('\x01'.repeat(12));
  await assert.rejects(decode());
});

test('a reviewed owner keeps its complete shell when a street packet includes it', async (t) => {
  t.mock.method(globalThis, 'fetch', serve);
  const facades = await streetIndex(url, pin, catalog);
  if (!facades.size) return t.skip('No measured owners in this catalog');
  const asset = facades.values().next().value;
  const tile = tiles.get(asset.id);
  const entries = await streetTile(url, { tile, asset }, new AbortController().signal);
  const [id, detail] = entries.entries().next().value;
  const first = [id, { parts: detail.parts, shell: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]) }];
  const reviewed = { tiles: new Map([[tile.id, new Map([first])]]), bytes: asset.bytes };
  const { stream } = fixture(t, facades, reviewed);
  const state = await visit(stream, tile);
  assert.deepEqual(state.reviewedBuildings, [first[0]]);
  assert.equal(state.streetBuildings.length, entries.size - 1);
  assert(!state.streetBuildings.includes(first[0]));
  stream.update(0, 0);
  assert.equal(stream.snapshot().memory.bytes, 0);
});

test('near trim follows the observer across sector coordinates without replacing existing detail', () => {
  const pane = {
    wall: 'front',
    lod: 'far',
    material: 'glass',
    roughness: 0.14,
    position: new Float32Array([4, 1, -6, 6, 1, -6, 6, 3, -6, 4, 3, -6]),
    color: new Uint8Array(16),
  };
  const original = { ...pane, wall: 'near', material: 'metal', roughness: 0.38, lod: 'near' };
  const entries = new Map([[{}, { shell: new Float32Array(), parts: [original, pane] }]]);
  const group = streetBatch(entries, new Geo.Point());
  const metal = group.children.find((n) => n.name.startsWith('streets/metal')).geometry;
  const prefix = Array.from(metal.index.array.slice(0, 6));
  assert.equal(group.updateTrim(5, -39), 0);
  assert.equal(metal.drawRange.count, 6);
  assert.equal(group.updateTrim(5, -36), 1);
  assert.equal(metal.drawRange.count, 6 + 13 * 6);
  const version = metal.index.version;
  assert.equal(group.updateTrim(5, -43), 1);
  assert.equal(metal.index.version, version);
  assert.equal(group.updateTrim(5, -45), 0);
  assert.equal(metal.drawRange.count, 6);
  assert.deepEqual(Array.from(metal.index.array.slice(0, 6)), prefix);
  assert.equal(group.updateTrim(5, -6), 1);
  assert(metal.attributes.position.array.every(Number.isFinite));
});

function example(kind = 0) {
  const pane = {
    wall: 'bay',
    lod: 'far',
    material: 'glass',
    roughness: 0.14,
    position: new Float32Array([1, 1, 0, 3, 1, 0, 3, 3, 0, 1, 3, 0]),
    color: new Uint8Array(16),
  };
  const facade = {
    ...pane,
    material: 'brick',
    roughness: 0.82,
    color: new Uint8Array(16).fill(87),
    position: new Float32Array([0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0]),
  };
  const parts = [pane, facade];
  const record = Buffer.alloc(14);
  record.writeUInt16LE(1000, 0);
  if (kind === 5) pane.position[1] = pane.position[4] = 1.88;
  const bottom = kind === 7 ? 220 : 1000;
  record.writeUInt32LE(bottom, 2);
  record.writeUInt16LE(2000, 6);
  record.writeUInt16LE(3000 - bottom, 8);
  record[10] = kind;
  record[13] = 48;
  const plan = {
    slot: 0,
    plane: [0, 0, 0, 1, 0, 4, 4],
    courses: 2,
    accent: [60, 65, 70],
    bays: record.toString('base64'),
  };
  const decode = (plans) => decodeArchitecture(plans, parts, (value) => Buffer.from(value, 'base64'));
  return { parts, plan, decode, record };
}

test('rejects malformed plans and substitutions for existing windows', () => {
  const { plan, decode, record } = example();
  assert.throws(() => decode([plan, plan]));
  for (const invalid of [
    { slot: 5 },
    { plane: [1, 0, 0, 1, 0, 4, 4] },
    { accent: [0, -1, 3] },
    { courses: 4 },
    { bays: '' },
  ]) {
    assert.throws(() => decode([{ ...plan, ...invalid }]));
  }
  for (const code of [1, 8, 135]) {
    record[10] = code;
    assert.throws(() => decode([{ ...plan, bays: record.toString('base64') }]));
  }
});

test('switches both masonry and glazing together while keeping legacy and full-detail walls', () => {
  const { parts, plan, decode } = example();
  const architecture = decode([plan]);
  const legacy = {
    ...parts[0],
    wall: 'legacy',
    position: parts[0].position.map((v, i) => (i % 3 === 0 ? v + 80 : v)),
  };
  const fixed = { ...parts[0], wall: 'fixed', lod: 'near' };
  const entry = { parts: [...parts, legacy, fixed], shell: new Float32Array(), architecture };
  const group = streetBatch(new Map([[{}, entry]]), new Geo.Point());
  const geometry = (material) =>
    group.children.find((n) => n.name.startsWith('streets/' + material)).geometry;
  const glass = geometry('glass'),
    brick = geometry('brick');
  const drawn = (g) => Array.from(g.index.array.slice(0, g.drawRange.count));
  const far = drawn(glass);
  assert.equal(far.length, 18);
  assert.equal(group.updateTrim(2, 30), 1);
  assert.deepEqual(drawn(glass).slice(0, 12), far.slice(0, 12));
  assert.equal(glass.drawRange.count, 18);
  for (const i of drawn(glass).slice(12))
    assert.ok(Math.abs(glass.attributes.position.getZ(i) + 0.13) < 0.00001);
  // 16 square metres minus a 2 x 2 opening. Recess walls project to zero.
  let area = 0;
  const indices = drawn(brick),
    p = brick.attributes.position;
  for (let i = 0; i < indices.length; i += 6) {
    const a = indices[i],
      b = indices[i + 2];
    area += Math.abs((p.getX(b) - p.getX(a)) * (p.getY(b) - p.getY(a)));
  }
  assert.equal(area, 12);
  const version = glass.index.version;
  assert.equal(group.updateTrim(2, 38), 1);
  assert.equal(glass.index.version, version);
  assert.equal(group.updateTrim(2, 39), 0);
  assert.deepEqual(drawn(glass), far);
  assert.equal(brick.drawRange.count, 6);
  assert.equal(group.updateTrim(82, 0), 1);
  assert.equal(geometry('metal').drawRange.count, 13 * 6);
});

test('balconies and displays lower only the sill and project beyond the reveal', () => {
  for (const [code, depth, bottom] of [
    [5, 0.82, 1],
    [7, 0.67, 0.22],
  ]) {
    const { parts, plan, decode } = example(code);
    const architecture = decode([plan]);
    const entry = { parts, shell: new Float32Array(), architecture };
    const group = streetBatch(new Map([[{}, entry]]), new Geo.Point());
    group.updateTrim(2, 1);
    let maxDepth = 0;
    for (const { geometry: g, name } of group.children) {
      const p = g.attributes.position;
      for (const i of g.index.array.slice(0, g.drawRange.count)) {
        maxDepth = Math.max(maxDepth, p.getZ(i));
        if (name.startsWith('streets/glass'))
          assert.ok(Math.abs(p.getY(i) - bottom) < 0.00001 || p.getY(i) === 3);
      }
    }
    assert.ok(Math.abs(maxDepth - depth) < 0.00001);
  }
});

test('damaged estimate leaves the measured shell and its plans intact', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', serve);
  const mixed = await streetIndex(url, pin, catalog);
  const asset = [...mixed.values()].find((row) => row.measured);
  if (!asset) return t.skip('No mixed sector');
  const tile = tiles.get(asset.id);
  const signal = new AbortController().signal;
  const original = await streetTile(url, { tile, asset: asset.measured }, signal);
  const extended = await streetTile(url, { tile, asset }, signal);
  for (const [id, entry] of original) {
    assert.deepEqual(extended.get(id).parts, entry.parts);
    assert.deepEqual(extended.get(id).architecture, entry.architecture);
  }
  assert.equal(asset.bytes, asset.measured.bytes + asset.estimate.bytes);
  mock.mock.mockImplementation((path, opts) =>
    path.pathname.endsWith(asset.estimate.sha256 + '.json.gz') ? new Response('invalid') : serve(path, opts)
  );
  let errors = 0;
  const fallback = await streetTile(url, { tile, asset }, signal, () => errors++);
  assert.equal(errors, 1);
  assert.deepEqual(fallback, original);
  await assert.rejects(streetTile(url, { tile, asset }, signal));
});

test('estimated openings keep a single masonry surface at either distance', () => {
  const { parts, plan, decode } = example();
  const entry = { parts: [], shell: new Float32Array(), estimates: decode([plan]) };
  const group = streetBatch(new Map([[{}, entry]]), new Geo.Point());
  const find = (material) => group.children.find((n) => n.name.startsWith('streets/' + material)).geometry;
  const brick = find('brick'),
    glass = find('glass');
  const left = () => glass.attributes.position.getZ(glass.index.array[0]);
  assert.equal(left(), 0);
  assert.equal(glass.drawRange.count, 6);
  const flat = brick.drawRange.count;
  assert.equal(flat, 24);
  assert.equal(group.updateTrim(2, 2), 1);
  assert.ok(Math.abs(left() + 0.13) < 0.00001);
  assert.equal(glass.drawRange.count, 6);
  assert.equal(brick.drawRange.count, flat + 24);
  assert.equal(group.updateTrim(2, 39), 0);
  assert.equal(left(), 0);
  assert.equal(brick.drawRange.count, flat);
  assert.equal(parts[0].position[2], 0);
});

test('both generated levels follow a shared crease and reject invalid offsets', () => {
  const { plan } = example();
  const estimate = {
    ...plan,
    wall: 'b'.repeat(24),
    material: 'brick',
    tint: [78, 83, 92],
    fold: [2, -0.024, -0.005, 0.002],
  };
  const decode = (rows) => decodeEstimates(rows, (x) => Buffer.from(x, 'base64'), new Set());
  assert.throws(() => decode([estimate, estimate]));
  assert.throws(() => decode([{ ...estimate, fold: [2, -0.024, -0.005, 0.03] }]));
  const entry = { shell: [], parts: [], estimates: decode([estimate]) };
  const group = streetBatch(new Map([[{}, entry]]), new Geo.Point());
  const glass = group.children.find((n) => n.name.startsWith('streets/glass')).geometry;
  for (const [distance, offset] of [
    [41, 0],
    [3, -0.13],
    [40, 0],
  ]) {
    group.updateTrim(2, distance);
    assert.equal(glass.drawRange.count, 12);
    const p = glass.attributes.position;
    const edges = new Set();
    for (const i of glass.index.array.slice(0, 12)) {
      const x = p.getX(i);
      edges.add(x);
      const z = -0.024 + (x - 2) * (x < 2 ? -0.005 : 0.002);
      assert.ok(Math.abs(p.getZ(i) - z - offset) < 1e-6);
    }
    assert.deepEqual([...edges], [1, 2, 3]);
  }
});

test('the corridor budget retains every previously selectable measured packet', async (t) => {
  t.mock.method(globalThis, 'fetch', serve);
  const measured = await streetIndex(url, pin, catalog, false);
  const combined = await streetIndex(url, pin, catalog);
  const velocities = [
    [0, 0],
    [15, 0],
    [-15, 0],
    [0, 15],
    [0, -15],
  ];
  let scenarios = 0,
    reservations = 0,
    upgrades = 0,
    peakBytes = 0;
  for (const tile of tiles.values()) {
    const [east, north] = tile.origin;
    for (const dx of [5, 128, 251])
      for (const dy of [5, 128, 251])
        for (const velocity of velocities) {
          const select = (facades) =>
            planSelection(tiles, east + dx, north + dy, { radius: 145, velocity, facades });
          const base = select(measured),
            next = select(combined);
          assert.deepEqual(next.active, base.active);
          assert(next.bytes <= 32 * 1024 ** 2);
          peakBytes = Math.max(peakBytes, next.bytes);
          scenarios++;
          for (const [key, task] of base.tasks) {
            if (task.layer !== 'facades') continue;
            const asset = next.tasks.get(key)?.asset;
            assert.equal((asset?.measured ?? asset)?.sha256, task.asset.sha256, key);
            reservations++;
          }
          for (const task of next.tasks.values())
            if (task.layer === 'facades' && task.asset.estimate) upgrades++;
        }
  }
  console.log({ scenarios, reservations, upgrades, peakBytes });
});
