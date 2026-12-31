import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { contactBatch, jsContacts } from './batch.mjs';
import { snapshots } from './fixtures.mjs';

const groups = await snapshots();
const bytes = readFileSync(process.argv[2]);
const single = process.argv.includes('--single');
const reversed = process.argv.includes('--reverse');
const start = performance.now();
const module = new WebAssembly.Module(bytes);
const compileUs = (performance.now() - start) * 1000;
let checksum = 0;
function measure(fn, args) {
  const t = performance.now();
  const hits = fn(args[0], args[1], args[2], args[3], args[4]);
  const elapsed = (performance.now() - t) * 1000;
  checksum += hits.length + (hits[0]?.nx ?? 0);
  return elapsed;
}
function stats(series) {
  const values = series.slice().sort((a, b) => a - b);
  return [0.5, 0.95, 0.99, 1].map((p) => Number(values[Math.ceil(values.length * p) - 1].toFixed(3)));
}
const runs = [];
for (const [size, frames] of groups) {
  const t = performance.now();
  const batch = contactBatch(module);
  const instanceUs = (performance.now() - t) * 1000;
  assert.notEqual(batch, jsContacts);
  // Negative control: same bridge, but once per body. Reuse the input list.
  const slot = [null];
  function oneAtATime(x, y, h, shape, bodies) {
    const hits = [];
    for (const other of bodies) {
      slot[0] = other;
      const hit = batch(x, y, h, shape, slot)[0];
      if (hit) hits.push(hit);
    }
    return hits;
  }
  const wasm = single ? oneAtATime : batch;
  function pair(i) {
    // Swap the order on alternate passes of the same pose.
    const args = frames[i % frames.length];
    const swap = Boolean((i + Math.floor(i / frames.length)) % 2) !== reversed;
    return swap
      ? [measure(wasm, args), measure(jsContacts, args)].reverse()
      : [measure(jsContacts, args), measure(wasm, args)];
  }
  const first = pair(0);
  for (let i = 0; i < 512; i++) pair(i);
  const pairs = Array.from({ length: 4096 }, (_, i) => pair(i));
  const summary = {
    size,
    instanceUs,
    first,
    js: stats(pairs.map((p) => p[0])),
    wasm: stats(pairs.map((p) => p[1])),
    delta: stats(pairs.map(([j, w]) => w - j)),
  };
  console.log(JSON.stringify(summary));
  runs.push({ summary, pairs });
}
console.log({ compileUs, checksum, reversed });
writeFileSync(
  process.argv[3],
  JSON.stringify({ node: process.version, compileUs, reversed, single, checksum, runs })
);
