import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { solanoLoader } from '../../src/babylon/kit-textures.js';
import { withBasis } from './solano-ktx2.mjs';

const flag = 'rivera=showcase&ktx2=1';
const png = './models/buceo/solano/';
const mixed = './babylon/solano-ktx2/';
const params = (query) => new globalThis.URLSearchParams(query);

test('Only explicit Showcase requests configure the worker', async () => {
  for (const query of [
    '',
    'ktx2=1',
    'rivera=showcase',
    'rivera=showcase&ktx2=0',
    'rivera=980&ktx2=1',
    flag,
  ]) {
    let count = 0;
    const load = solanoLoader(
      params(query),
      async (url) => url,
      () => count++
    );
    for (const name of ['coffee-0.glb', 'bins/clean-1.glb'])
      assert.equal(await load(name), (query === flag ? mixed : png) + name);
    assert.equal(count, Number(query === flag));
  }
});

test('Setup, decode and timeout failures disable the alternative and release late arrivals', async () => {
  for (const mode of ['setup', 'decode', 'timeout']) {
    let attempts = 0,
      finish,
      disposed = false;
    const load = solanoLoader(
      params(flag),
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
    assert.equal(await load('a'), png + 'a');
    assert.equal(await load('b'), png + 'b');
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
  assert.deepEqual([models.length, maps.size, chosen.size], [54, 20, 12]);
});
