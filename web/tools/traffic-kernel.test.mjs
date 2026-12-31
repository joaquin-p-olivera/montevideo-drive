import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { findLeaders } from '../src/following.mjs';
import { loadTraffic, trafficKernel, wasmLeaders } from '../src/traffic-kernel.mjs';
import { boot } from '../public/launch.mjs';

const bytes = await readFile(new URL('../public/traffic.wasm', import.meta.url));
const page = (suffix = '') => ({
  URL: 'https://example.org/montevideo-drive/play.html' + suffix,
  baseURI: 'https://example.org/montevideo-drive/play.html' + suffix,
  documentElement: { dataset: {} },
});

test('Play waits for Rust even with stale trafficSim parameters', async () => {
  for (const query of ['', '?trafficSim=js', '?trafficSim=wasm']) {
    const doc = page(query);
    const pending = loadTraffic(doc, async (url) => {
      assert.equal(url.pathname, '/montevideo-drive/traffic.wasm');
      return new Response(bytes);
    });
    assert.equal(doc.documentElement.dataset.trafficSim, 'loading');
    assert.ok((await pending) instanceof WebAssembly.Module);
    assert.equal(doc.documentElement.dataset.trafficSim, 'wasm');
  }
});

test('missing, corrupt or stale binary fails visibly without switching renderer or backend', async () => {
  for (const response of [
    new Response(null, { status: 404 }),
    new Response('invalid'),
    new Response(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)),
  ]) {
    const doc = page();
    let failure;
    await boot(
      doc.URL,
      true,
      async () => ({ startGame: () => loadTraffic(doc, async () => response) }),
      assert.fail,
      (error) => {
        failure = error;
      }
    );
    assert.equal(failure.name, 'TrafficLoadError');
    assert.equal(doc.documentElement.dataset.trafficSim, 'error');
  }
});

test('fleet rejects overflow and invalid timesteps, and advances only accepted frames', () => {
  const kernel = trafficKernel({ nodes: [] });
  const car = { edge: { speed: 8 }, s: 1, v: 0, forward: true };
  const tick = (cars, dt) => kernel.advance(cars, new Map(), null, 0, dt, null, null, [], null);
  assert.throws(() => tick(new Array(4097), 1 / 30), RangeError);
  assert.throws(() => tick([car], -1), /rejected frame/);
  assert.equal(kernel.steps, 0);
  tick([car], 1 / 30);
  kernel.apply(car, 0);
  assert.ok(car.v > 0 && car.s > 1);
  assert.equal(kernel.steps, 1);
});

test('WASM handles ties, direction, repeated snapshots and colliding lane hashes', async () => {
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

test('maximum fleet accepts two distinct junctions per driver without losing the next frame', () => {
  const kernel = trafficKernel({ nodes: [] });
  const cars = Array.from({ length: 4096 }, () => ({
    edge: { speed: 8, length: 100 },
    s: 1,
    v: 0,
    forward: true,
  }));
  const gates = new Map(cars.map(({ edge }) => [edge, [null, { start: {}, finish: {}, line: 7 }]]));
  for (let step = 1; step <= 2; step++) {
    kernel.advance(cars, gates, null, step / 30, 1 / 30, null, null, [], null);
    cars.forEach((car, i) => kernel.apply(car, i));
    assert.ok(cars.every((car) => car.v > 0 && car.s > 1));
    assert.ok(kernel.leaders.every((index) => index === -1));
  }
  assert.equal(kernel.steps, 2);
});
