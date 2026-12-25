import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as Geo from '../src/geometry/index.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
import { streetIndex } from '../src/corridor/reviewed.mjs';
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

function fixture(t, streetFacades) {
  const scene = new Geo.Assembly();
  const ground = new CorridorGround();
  const stream = createStream({
    catalog,
    url,
    streetFacades,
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
