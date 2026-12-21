import assert from 'node:assert/strict';
import test from 'node:test';
import { CorridorPrefetch } from '../src/corridor/prefetch.mjs';
import { StreamManager } from '../src/world/streaming.mjs';
import { fixture } from './viability-stream.mjs';

const x = 580000 + 5 * 256 + 128,
  y = 6140000 + 5 * 256 + 128;
function setup(t, options = {}, load = async (task) => task) {
  const manager = new StreamManager(
    fixture(),
    {
      load,
      attach() {},
      dispose() {},
    },
    { radius: 80, ...options }
  );
  t.after(() => manager.close());
  return { manager, policy: new CorridorPrefetch(manager) };
}

test('straight travel is throttled, but turns, braking and reverse replan immediately', (t) => {
  const { manager, policy } = setup(t);
  const update = (velocity, ms) => policy.update(x, y, velocity, ms);
  assert.ok(update([24, 0], 0));
  assert.deepEqual(manager.selection.predicted, ['x6_y5']);
  assert.equal(policy.update(x + 1, y, [24, 0], 33), false);
  assert.ok(policy.update(x + 4, y, [24, 0], 166));
  assert.ok(update([0, 24], 167));
  assert.deepEqual(manager.selection.predicted, ['x5_y6']);
  assert.ok(update([0, -24], 168));
  assert.deepEqual(manager.selection.predicted, ['x5_y4']);
  assert.ok(update([0, -8], 169));
  assert.equal(manager.selection.lookAheadMeters, 24);
  assert.deepEqual(manager.selection.predicted, []);
  assert.ok(update([0, 0], 170));
  assert.equal(manager.selection.lookAheadMeters, 0);
  assert.equal(update([0.02, -0.1], 2000), false);
});

test('exact 256 m boundaries, teleports and clock resets bypass throttling', (t) => {
  const { manager, policy } = setup(t);
  const step = (dx, ms) => policy.update(x + dx, y, [25, 0], ms);
  assert.ok(step(127.999, 500));
  assert.equal(manager.selection.owner, 'x5_y5');
  assert.ok(step(128, 501));
  assert.equal(manager.selection.owner, 'x6_y5');
  assert.ok(step(160, 502));
  assert.ok(step(160, 0));
  assert.ok(step(-50000, 1));
  assert.ok(manager.selection.missing);
  assert.deepEqual(manager.selection.active, []);
  assert.throws(() => policy.update(x, y, [NaN, 1]));
  manager.close();
  assert.equal(step(0, 1000), false);
});

test('slow transfers extend the path; a cache hit or invalid sample cannot erase the warning', (t) => {
  const { manager, policy } = setup(t, { radius: 96 });
  policy.update(x, y, [40, 0], 0);
  assert.equal(manager.selection.lookAheadMeters, 120);
  assert.deepEqual(manager.selection.predicted, ['x6_y5']);
  policy.observe(2000);
  policy.observe(10);
  for (const value of [0, -1, NaN, Infinity]) policy.observe(value);
  policy.update(x, y, [40, 0], 200);
  assert.equal(manager.selection.lookAheadMeters, 300);
  assert.deepEqual(manager.selection.predicted, ['x6_y5', 'x7_y5']);
  for (let i = 0; i < 50; i++) policy.observe(20);
  policy.update(x + 4, y, [40, 0], 400);
  assert.ok(manager.selection.lookAheadMeters < 130);
  assert.deepEqual(manager.selection.predicted, ['x6_y5']);
});

test('caller caps and resident priority hold even during slow inflight reversals', async (t) => {
  const requests = [];
  const { manager, policy } = setup(
    t,
    {
      maxTiles: 2,
      maxBytes: 10 * 1024 ** 2,
      maxConcurrent: 2,
      lookAheadSeconds: 4,
      maxLookAheadMeters: 110,
    },
    (task, signal) => new Promise((resolve) => requests.push({ task, signal, resolve }))
  );
  policy.observe(10000);
  policy.update(x, y, [20, 0], 0);
  assert.equal(manager.selection.lookAheadMeters, 80);
  policy.update(x, y, [50, 0], 10);
  assert.equal(manager.selection.lookAheadMeters, 110);
  for (let i = 0; i < 5; i++) {
    requests[i].resolve(requests[i].task);
    await Promise.resolve();
  }
  const speculative = requests.slice(5);
  assert.equal(speculative.length, 2);
  assert.ok(speculative.every((r) => r.task.tile.id === 'x6_y5'));
  policy.update(x, y, [-50, 0], 12);
  assert.deepEqual(manager.selection.active, ['x5_y5', 'x4_y5']);
  assert.ok(speculative.every((r) => r.signal.aborted));
  for (const r of speculative) r.resolve(r.task);
  await new Promise((resolve) => setImmediate(resolve));
  const s = manager.snapshot();
  assert.equal(s.disposed, 2);
  assert.equal(s.cancelled, 2);
  assert.ok(s.loaded.every((key) => !key.startsWith('x6_')));
  assert.equal(s.pending.length, 2);
  assert.ok(s.pending.every((key) => key.startsWith('x4_y5/')));
  assert.ok(s.residentAndReservedBytes <= manager.options.maxBytes);
});

test('zero lookahead, byte and tile limits cannot be bypassed by speed or latency', (t) => {
  for (const options of [
    { radius: 0 },
    { lookAheadSeconds: 0 },
    { maxLookAheadMeters: 0 },
    { maxBytes: 5 * 1024 ** 2 },
    { maxTiles: 1 },
  ]) {
    const { manager, policy } = setup(t, options);
    policy.observe(5000);
    policy.update(x, y, [60, 0], 0);
    assert.deepEqual(manager.selection.active, ['x5_y5']);
    assert.ok(manager.selection.bytes <= manager.options.maxBytes);
  }
});

test('an observed slow link can complete the next sector before a 32 m/s crossing', async (t) => {
  async function readyAtCrossing(limit) {
    const queue = new Set();
    let clock = 0;
    const { manager, policy } = setup(
      t,
      { radius: 32, lookAheadSeconds: limit },
      (task, signal) => new Promise((resolve) => queue.add({ task, signal, resolve, at: clock + 2100 }))
    );
    async function tick() {
      clock += 100;
      for (const entry of queue) {
        if (entry.at > clock && !entry.signal.aborted) continue;
        queue.delete(entry);
        if (!entry.signal.aborted) policy.observe(2100);
        entry.resolve(entry.task);
      }
      await Promise.resolve();
    }
    const start = x - 128;
    policy.update(start, y, [0, 0], clock);
    while (queue.size) await tick(); // measure load times at startup
    for (let i = 0; i <= 80; ++i) {
      if (i) await tick();
      policy.update(start + (32 * i) / 10, y, [32, 0], clock);
    }
    const s = manager.snapshot();
    assert.equal(s.owner, 'x6_y5');
    const ready = [
      'x6_y5/terrain',
      'x6_y5/streets',
      'x6_y5/buildings',
      'x6_y5/props',
      'x6_y6/buildings',
    ].every((key) => s.loaded.includes(key));
    manager.close();
    await tick();
    assert.equal(manager.snapshot().residentAndReservedBytes, 0);
    return ready;
  }
  assert.equal(await readyAtCrossing(3), false);
  assert.equal(await readyAtCrossing(), true);
});
