import test from 'node:test';
import assert from 'node:assert/strict';
import { recording, snapshot } from '../../src/babylon/diagnostics.js';

test('diagnostics use actual frame intervals and count each asynchronous GPU read once', () => {
  const gpu = { count: 3, current: 2e6 };
  const events = [];
  const run = recording(
    {
      gpu: (on) => {
        events.push(on);
        return gpu;
      },
      calls: () => 19,
    },
    30,
    100
  );
  assert.equal(run.sample(200, 3), null);
  gpu.count++;
  assert.equal(run.sample(233, 4), null);
  const result = run.sample(300, 2);
  run.stop();
  assert.deepEqual(events, [true, false]);
  assert.equal(result.gpuMs.count, 1);
  assert.equal(result.gpuMs.p50, 2);
  assert.equal(result.frameMs.p95, 67);
  assert.equal(result.fps, 20);
  assert.equal(result.overBudget, 1);
  assert.equal(result.simulationAndSubmitMs.p50, 3);
  assert.equal(result.drawCalls.max, 19);
});
test('unsupported GPU counters are unavailable and reports exclude save data', () => {
  const run = recording({ gpu: () => null, calls: () => 1 }, 0, 10);
  run.sample(1, 1);
  const result = run.sample(11, 1);
  assert.equal(result.gpuMs, null);
  assert.equal(result.overBudget, null);
  const data = snapshot(
    {
      stats: () => ({ residentBytes: 100, player: { x: 8 } }),
      explore: { state: () => ({ mode: 'drive' }) },
    },
    { session: { save: { x: 1 }, cap: 30 }, ao: true }
  );
  assert.deepEqual(data.graphics, { ao: true });
  assert.equal(data.residentSectorBytes, 100);
  assert.equal(data.player, undefined);
});

test('the Play frontage reports its own counters without claiming a full Showcase block', () => {
  const front980 = { sites: 1, materials: 1, tiers: [1, 0, 0], triangles: 1584, batches: 1 };
  const sim = { stats: () => ({ front980 }), explore: { state: () => ({ mode: 'walk' }) } };
  const settings = { session: { cap: 30 } };
  assert.equal('front980' in snapshot(sim, settings), false);
  settings.singleFront = true;
  const report = snapshot(sim, settings);
  assert.deepEqual(report.front980, front980);
  assert.equal('fitted' in report, false);
  assert.equal('modelsLoaded' in report, false);
  sim.stats = () => ({});
  assert.equal(snapshot(sim, settings).front980, null);
});

test('Showcase measurements identify the fitted block and flag missing interiors', () => {
  const fitted = { sites: 19, materials: 9, tiers: [1, 6, 12], triangles: 13000, batches: 19 };
  const stats = { fitted, storefront: { room: 'cafe' } };
  const sim = { stats: () => stats, explore: { state: () => ({ mode: 'drive' }) } };
  const settings = { volume: true, showcase: true, session: { cap: 30, level: 2 } };
  assert.equal('fitted' in snapshot(sim, settings), false);
  settings.integratedBlock = true;
  assert.deepEqual(snapshot(sim, settings).fitted, fitted);
  assert.equal(snapshot(sim, settings).room, 'cafe');
  delete stats.storefront;
  delete stats.fitted;
  assert.equal(snapshot(sim, settings).room, null);
  assert.equal(snapshot(sim, settings).fitted, null);
});

test('worst RAF gaps identify the preceding simulation, uploads and mirror pass', () => {
  let step = 0;
  const run = recording(
    {
      gpu: () => null,
      calls: () => 100 + step,
      frameWork: () => ({
        uploadedTiles: step * 3,
        evictedTiles: step,
        queuedUploads: 20 - step,
        reflectedMeshes: step * 4,
      }),
    },
    30
  );
  run.sample(0, 10, false, 2);
  step++;
  run.sample(33, 28, false, 8);
  step++;
  const result = run.sample(151, 7, true, 1);
  assert.deepEqual(result.slowFrames, [
    {
      offsetMs: 33,
      simulationMs: 8,
      submitMs: 20,
      calls: 101,
      reflectedMeshes: 4,
      queuedUploads: 19,
      uploads: 3,
      evictions: 1,
      intervalMs: 118,
    },
  ]);
});
