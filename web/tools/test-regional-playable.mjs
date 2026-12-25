import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import * as Geo from '../src/geometry/index.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
import { decodeReviewed, loadReviewed } from '../src/corridor/reviewed.mjs';
import { createStream } from '../src/corridor/stream.mjs';

const url = new URL('../public/corredor/world.json', import.meta.url);
const catalog = JSON.parse(await readFile(url));
const pin = JSON.parse(await readFile(new URL('../src/corridor/reviewed-pin.json', import.meta.url)));
const bytes = gunzipSync(await readFile(new URL('reviewed.json.gz', url)));
const reviewed = await decodeReviewed(bytes, pin, catalog);

test('the optional corridor layer rejects corrupt data, mixed catalogs and different owners', async (t) => {
  await assert.rejects(decodeReviewed(bytes, { ...pin, sha256: '0'.repeat(64) }, catalog));
  await assert.rejects(decodeReviewed(bytes, pin, { ...catalog, revision: 'old' }));
  const other = structuredClone(catalog);
  other.tiles.find((tile) => reviewed.tiles.has(tile.id)).buildingIds = [];
  await assert.rejects(decodeReviewed(bytes, pin, other));
  t.mock.method(console, 'warn', () => {});
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(bytes, { headers: { 'Content-Encoding': 'gzip' } })
  );
  assert.equal((await loadReviewed(url, pin, catalog)).count, reviewed.count);
  assert.equal(await loadReviewed(url, { ...pin, bytes: bytes.length - 1 }, catalog), null);
});

async function visit(t, detail) {
  const scene = new Geo.Assembly();
  const ground = new CorridorGround();
  const stream = createStream({
    scene,
    ground,
    catalog,
    url,
    reviewed: detail,
    ultra: true,
    origin: catalog.tiles[0].origin,
    options: { radius: 0 },
    onAttach(group, task) {
      if (task.layer === 'buildings')
        for (const node of group.children) {
          const count = node.geometry.attributes.position.count;
          node.geometry.setAttribute('aInfo', new Geo.Attribute(new Uint16Array(count * 4), 4));
        }
    },
  });
  t.after(() => stream.close());
  const roofs = [];
  for (const [sector, owners] of reviewed.tiles) {
    const tile = catalog.tiles.find((row) => row.id === sector);
    const [x, y] = tile.origin;
    stream.update(x + 128, y + 128);
    for (let i = 0; i < 500 && stream.snapshot().pending.length; i++) await delay(10);
    const state = stream.snapshot();
    assert.deepEqual(state.errors, {});
    assert.ok(state.ready);
    assert.ok(state.residentAndReservedBytes + (state.reviewedBytes ?? 0) <= 32 * 1024 ** 2);
    const root = scene.children.find((n) => n.name === sector + '/buildings');
    const [source, batch] = root.children;
    assert.equal(source.visible, false);
    let count = 0;
    for (const node of source.children) {
      if (!detail || !owners.has(node.name)) count += node.geometry.index.count;
      else {
        const replacement = root.children.find((n) => n.name === 'reviewed-' + node.name);
        assert.ok(state.reviewedBuildings.includes(node.name) && replacement.visible);
        assert.equal(replacement.children.length, owners.get(node.name).parts.length + 1);
        assert.deepEqual(replacement.position, source.position);
        for (const mesh of replacement.children)
          assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
      }
    }
    assert.equal(batch.geometry.drawRange.count, count);
    for (let i = 1; i < 256; i += 4) for (let j = 1; j < 256; j += 4) roofs.push(ground.roofAt(x + i, y + j));
    stream.update(0, 0);
    assert.equal(scene.children.length, 0);
    assert.equal(stream.snapshot().memory.layers, 0);
  }
  return roofs;
}

test('reviewed shells replace only draw indices, preserve collision heights and unload with the sector', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path, { signal }) => new Response(await readFile(path, { signal }))
  );
  const original = await visit(t, null);
  assert.ok(original.some((h) => Number.isFinite(h) && h > 0));
  assert.deepEqual(await visit(t, reviewed), original);
});
