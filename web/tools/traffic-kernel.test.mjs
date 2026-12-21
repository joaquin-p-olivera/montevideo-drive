import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { findLeaders } from '../src/following.mjs';
import { createLeaderFinder, wasmLeaders } from '../src/traffic-kernel.mjs';

const bytes = await readFile(new URL('../public/traffic.wasm', import.meta.url)).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
const needsWasm = { skip: bytes ? false : 'Run npm run build:traffic first' };
const page = () => ({
  URL: 'https://example.org/montevideo-drive/?trafficSim=wasm',
  baseURI: 'https://example.org/montevideo-drive/',
  documentElement: { dataset: {} },
});
async function ready(doc) {
  for (let i = 0; i < 1000 && doc.documentElement.dataset.trafficSim === 'loading'; i++) await delay(2);
  return doc.documentElement.dataset.trafficSim;
}

test('default is JS and failure to load keeps the JS backend', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const doc = page();
  assert.equal(createLeaderFinder(findLeaders, { URL: doc.baseURI }), findLeaders);
  assert.equal(createLeaderFinder(findLeaders, {}), findLeaders);
  const resolve = createLeaderFinder(findLeaders, doc, async () => ({ ok: false, status: 404 }));
  assert.equal(await ready(doc), 'fallback');
  assert.deepEqual(resolve([], new Int32Array()), new Int32Array());
});

test('WASM handles ties, direction, repeated snapshots and colliding lane hashes', needsWasm, async () => {
  const wasm = await wasmLeaders(bytes);
  const edge = {},
    other = {};
  const cars = [1, 3, 3, 1, 2, 2].map((s, i) => ({ edge: i === 4 ? other : edge, forward: i !== 5, s }));
  assert.deepEqual(wasm(cars, new Int32Array(6)), Int32Array.of(1, -1, -1, 1, -1, -1));
  const edges = Array.from({ length: 600 }, () => ({}));
  for (const n of [4096, 500, 200, 50, 1, 0]) {
    const batch = Array.from({ length: n }, (_, i) => ({
      edge: edges[i % edges.length],
      forward: i % 7 !== 0,
      s: (i * 13) % 137,
    }));
    assert.deepEqual(wasm(batch, new Int32Array(n)), findLeaders(batch, new Int32Array(n)));
  }
});

test('Pages subdirectory loads, JS serves pending frames and recovers on overflow', needsWasm, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const doc = page();
  let calls = 0;
  const js = (_, out) => {
    calls++;
    return out;
  };
  const resolve = createLeaderFinder(js, doc, async (url) => {
    assert.equal(url.pathname, '/montevideo-drive/traffic.wasm');
    return new Response(bytes);
  });
  resolve([], new Int32Array());
  assert.equal(calls, 1);
  assert.equal(await ready(doc), 'wasm');
  assert.deepEqual(resolve([{ edge: {}, forward: true, s: 0 }], new Int32Array(1)), Int32Array.of(-1));
  assert.equal(calls, 1);
  resolve(new Array(4097), new Int32Array(4097));
  assert.equal(calls, 2);
  assert.equal(doc.documentElement.dataset.trafficSim, 'fallback');
});
