import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { findLeaders } from '../src/following.mjs';
import { wasmLeaders } from '../src/traffic-kernel.mjs';

const wasm = await wasmLeaders(await readFile(new URL('../public/traffic.wasm', import.meta.url)));

// Same bucketing, input packing and output copy as the Rust pilot.
// Keep the exhaustive implementation as the correctness oracle.
function groupedJS() {
  const ids = new WeakMap();
  let nextId = 0;
  const lane = new Uint32Array(4096),
    s = new Float64Array(4096);
  const head = new Int32Array(1024),
    next = new Int32Array(4096),
    result = new Int32Array(4096);
  return (cars, out) => {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      let id = ids.get(car.edge);
      if (id === undefined) {
        id = nextId++;
        ids.set(car.edge, id);
      }
      lane[i] = id * 2 + Number(car.forward);
      s[i] = car.s;
    }
    head.fill(-1);
    for (let i = cars.length - 1; i >= 0; i--) {
      const bucket = lane[i] % head.length;
      next[i] = head[bucket];
      head[bucket] = i;
    }
    for (let i = 0; i < cars.length; i++) {
      let best = Infinity;
      result[i] = -1;
      for (let j = head[lane[i] % head.length]; j >= 0; j = next[j]) {
        if (lane[j] === lane[i] && s[j] > s[i] && s[j] < best) {
          result[i] = j;
          best = s[j];
        }
      }
    }
    out.set(result.subarray(0, cars.length));
    return out;
  };
}
const grouped = groupedJS();

function snapshot(count) {
  let seed = 99;
  const rnd = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  const edges = Array.from({ length: 32 }, () => ({}));
  return Array.from({ length: count }, () => ({
    edge: edges[Math.floor(rnd() * edges.length)],
    forward: rnd() < 0.5,
    s: rnd() * 100,
  }));
}

function measure(fn, cars) {
  const out = new Int32Array(cars.length);
  for (let i = 0; i < 200; i++) fn(cars, out);
  const samples = [];
  for (let i = 0; i < 1000; i++) {
    const t = performance.now();
    fn(cars, out);
    samples.push((performance.now() - t) * 1000);
  }
  samples.sort((a, b) => a - b);
  return { p50_us: samples[499].toFixed(2), p95_us: samples[949].toFixed(2) };
}

for (const count of [50, 200, 500]) {
  const cars = snapshot(count);
  const expected = findLeaders(cars, new Int32Array(count));
  assert.deepEqual(wasm(cars, new Int32Array(count)), expected);
  assert.deepEqual(grouped(cars, new Int32Array(count)), expected);
  console.log({
    count,
    seed: 99,
    js: measure(findLeaders, cars),
    groupedJS: measure(grouped, cars),
    wasm: measure(wasm, cars),
  });
}
