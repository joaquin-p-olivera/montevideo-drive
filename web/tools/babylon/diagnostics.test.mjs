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

test('Play exports the rendered effect groups without advertising the Showcase wardrobe', () => {
  const film = { sky: true, trees: true };
  const state = { film, riveraQuality: { probes: true }, sunMaps: 2, districtReady: true };
  const sim = { stats: () => state, explore: { state: () => ({ mode: 'walk' }) } };
  const settings = { detailedPlay: true, film: null, session: { cap: 30, level: 2 } };
  const report = snapshot(sim, settings);
  assert.deepEqual(report.graphics.film, film);
  assert.equal(settings.film, null);
  assert.equal(report.riveraQuality.probes, true);
  assert.equal(report.sunMaps, 2);
  assert.equal(report.districtReady, true);
  assert.equal('rigsLoaded' in report, false);
});
