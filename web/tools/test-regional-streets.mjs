import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as Geo from '../src/geometry/index.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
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

test('every owner loads its measured wall package after the base, then evicts both', async (t) => {
  t.mock.method(globalThis, 'fetch', serve);
  const facades = await streetIndex(url, pin, catalog);
  const { stream, scene } = fixture(t, facades);
  const observed = new Set();
  let peak = 0;
  for (const tile of tiles.values()) {
    const state = await visit(stream, tile);
    peak = Math.max(peak, state.residentAndReservedBytes);
    assert.equal(state.streetFallbacks, 0);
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
  console.log({ sectors: tiles.size, packages: facades.size, buildings: observed.size, peak });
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
