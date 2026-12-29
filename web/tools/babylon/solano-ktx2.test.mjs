import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { solanoLoader, kitReport, installKits } from '../../src/babylon/kit-textures.js';
import { withBasis } from './solano-ktx2.mjs';

const png = './models/buceo/solano/';
const mixed = './babylon/solano-ktx2/';

test('Solano uses Basis by default and initializes its decoder once', async () => {
  let count = 0;
  const load = solanoLoader(
    async (url) => url,
    () => count++
  );
  assert.equal(count, 0);
  for (const name of ['coffee-0.glb', 'bins/clean-1.glb']) assert.equal(await load(name), mixed + name);
  assert.equal(count, 1);
});

test('Setup, decode and timeout failures disable the alternative and release late arrivals', async () => {
  for (const mode of ['setup', 'decode', 'timeout']) {
    let attempts = 0,
      finish,
      disposed = false;
    const load = solanoLoader(
      async (url) => {
        if (url.startsWith(png)) return url;
        if (mode === 'decode') throw Error('decode');
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
      () => {
        attempts++;
        if (mode === 'setup') throw Error(mode);
      },
      10
    );
    const scene = {};
    assert.equal(await load('a', scene), png + 'a');
    assert.equal(await load('b', scene), png + 'b');
    assert.deepEqual(kitReport(scene), { basis: 0, png: 2, timeouts: mode === 'timeout' ? 1 : 0 });
    assert.equal(attempts, 1);
    if (mode === 'timeout') {
      finish({
        dispose() {
          disposed = true;
        },
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
      assert.ok(disposed);
    }
  }
});

test('All Showcase tiers preserve geometry and PNG fallback with optional Basis sources', async () => {
  const art = '../art/technical/rivera/';
  const models = JSON.parse(await readFile('../docs/art/technical/rivera/integration/showcase.json'));
  const manifest = JSON.parse(await readFile(art + 'ktx2/manifest.json'));
  const maps = new Set(),
    chosen = new Set();
  const end = (data) => 20 + data.readUInt32LE(12);
  const parse = (data) => JSON.parse(data.subarray(20, end(data)));
  for (const name of models) {
    const data = await readFile(art + name);
    const dir = name.slice(0, name.lastIndexOf('/') + 1);
    const original = parse(data);
    const selected = new Set(original.images.map((i) => i.uri).filter((uri) => manifest[dir + uri]));
    const out = withBasis(data, selected);
    assert.equal(out.length, out.readUInt32LE(8));
    assert.deepEqual(data.subarray(end(data)), out.subarray(end(out)));
    const doc = parse(out);
    assert.deepEqual(doc.materials, original.materials);
    assert.ok(!doc.extensionsRequired?.includes('KHR_texture_basisu'));
    for (const [i, t] of doc.textures.entries()) {
      assert.equal(t.source, original.textures[i].source);
      const uri = original.images[t.source].uri;
      assert.equal(doc.images[t.source].uri, uri);
      maps.add(dir + uri);
      const alt = t.extensions?.KHR_texture_basisu;
      assert.equal(!!alt, selected.has(uri));
      if (alt) {
        assert.ok(doc.extensionsUsed.includes('KHR_texture_basisu'));
        assert.equal(doc.images[alt.source].uri, uri.replace(/\.png$/, '.ktx2'));
        chosen.add(dir + uri);
      }
    }
  }
  assert.deepEqual([models.length, maps.size, chosen.size], [63, 23, 15]);
});

test('parallel GLBs preserve the first material owner and limit pending containers', async () => {
  const files = Array.from({ length: 14 }, (_, i) => i);
  const mounted = [];
  let pending = 0,
    peak = 0;
  const resolve = [];
  const done = installKits(
    {},
    files,
    (kit, i) => {
      assert.equal(kit.id, i);
      mounted.push(kit.id);
      pending--;
    },
    (id) =>
      new Promise((r) => {
        peak = Math.max(peak, ++pending);
        resolve.push(() => r({ id }));
        if (resolve.length === 6 || id === 13) while (resolve.length) resolve.pop()();
      })
  );
  await done;
  assert.equal(peak, 6);
  assert.deepEqual(mounted, files);
});
test('a failed kit releases unclaimed siblings and stops further batches', async () => {
  const disposed = [];
  await assert.rejects(
    installKits(
      {},
      [0, 1, 2, 3, 4, 5, 6],
      () => assert.fail(),
      async (id) => {
        if (id === 3) throw Error('failed GLB');
        return { dispose: () => disposed.push(id) };
      }
    ),
    /failed GLB/
  );
  assert.deepEqual(disposed, [0, 1, 2, 4, 5]);
});
