import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freePlayWatch, observedView } from '../../src/babylon/solano-watch.js';
import { presentationFrame } from '../../src/babylon/frame-check.js';
import {
  playBindings,
  prepareHidden,
  presentationPrime,
  pipelineProbe,
} from '../../src/babylon/play-preparation.js';

for (const route of ['direct', 'prepareHidden']) {
  test(`${route} checks for recovery after the first frame resolves and before the second prime`, async (t) => {
    const frames = [];
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    t.after(() => delete globalThis.requestAnimationFrame);
    for (const abort of [false, true]) {
      const startup = new AbortController();
      const engine = { asynchronousPipelineCreation: false, areAllEffectsReady: () => true };
      let submits = 0;
      const prime = presentationPrime(startup.signal, () => submits++);
      const next = () => presentationFrame(startup.signal);
      async function direct() {
        prime();
        await next();
        prime();
        await next();
      }
      const pending = route === 'direct' ? direct() : prepareHidden(engine, prime, 2, next);
      assert.equal(submits, 1);
      frames.shift()();
      // Resolve the callback, then abort in the same turn before the await resumes.
      if (abort) {
        startup.abort();
        await assert.rejects(pending, (error) => error === startup.signal.reason);
      } else {
        await Promise.resolve();
        frames.shift()();
        await pending;
      }
      assert.equal(submits, abort ? 1 : 2);
      assert.equal(frames.length, 0);
      assert.equal(engine.asynchronousPipelineCreation, false);
    }
  });
}

test('preparation waits for both hidden motion passes and restores normal draws', async () => {
  let waiting = 0,
    frames = 0;
  const engine = { asynchronousPipelineCreation: false, areAllEffectsReady: () => !waiting };
  const prime = () => {
    assert.equal(engine.asynchronousPipelineCreation, true);
    assert.equal(waiting, 0);
    waiting = 2;
  };
  assert.equal(
    await prepareHidden(engine, prime, 2, async () => {
      waiting--;
      frames++;
    }),
    true
  );
  assert.equal(engine.asynchronousPipelineCreation, false);
  assert.equal(frames, 4);
  assert.equal(waiting, 0);
  await assert.rejects(
    prepareHidden(
      engine,
      () => {
        throw Error('draw failure');
      },
      1
    ),
    /draw failure/
  );
  assert.equal(engine.asynchronousPipelineCreation, false);
});

test('a cancelled frame restores pipeline creation before another hidden pass can draw', async () => {
  const engine = { asynchronousPipelineCreation: false, areAllEffectsReady: () => true };
  let draws = 0;
  const lost = Error('device lost');
  await assert.rejects(
    prepareHidden(
      engine,
      () => draws++,
      2,
      () => Promise.reject(lost)
    ),
    (error) => error === lost
  );
  assert.equal(draws, 1);
  assert.equal(engine.asynchronousPipelineCreation, false);
});

test('a synchronous adapter draws every hidden pass and keeps its settings', async () => {
  const engine = {};
  let draws = 0;
  assert.equal(
    await prepareHidden(
      engine,
      () => draws++,
      2,
      async () => {}
    ),
    false
  );
  assert.equal(draws, 2);
  assert.deepEqual(engine, {});
});

test('binding turnover is local to each live mesh, preserving the native lookup even on failure', () => {
  const root = { values: {} };
  const cache = { _Cache: root, NumBindGroupsCreatedTotal: 0 };
  const original = (key) => {
    if (key === 'fail') throw Error('interrupted');
    return (cache._Cache.values[key] ??= { id: ++cache.NumBindGroupsCreatedTotal });
  };
  let cleanup;
  const engine = {
    _cacheBindGroups: { getBindGroups: original },
    onDisposeObservable: { addOnce: (fn) => (cleanup = fn) },
  };
  const state = playBindings(engine, cache);
  const mesh = {},
    other = {};
  const lookup = (buffer, key) =>
    engine._cacheBindGroups.getBindGroups(key, { buffers: { Mesh: buffer } }, { isDirty: true });
  const hot = lookup(mesh, 'surface');
  for (let i = 0; i < 8500; i++) lookup(other, i);
  assert.equal(lookup(mesh, 'surface'), hot);
  assert.notEqual(lookup(other, 'surface'), hot);
  assert.equal(cache._Cache, root);
  assert.throws(() => lookup(other, 'fail'), /interrupted/);
  assert.equal(cache._Cache, root);
  assert.deepEqual(root.values, {});
  state.afterFrame();
  assert.equal(state.stats().bindGroupResets, 0);
  assert.ok(state.stats().bindGroupRotations > 0);
  cache.NumBindGroupsCreatedTotal = 0;
  state.afterFrame();
  assert.equal(state.stats().bindGroupResets, 1);
  cleanup();
  assert.equal(engine._cacheBindGroups.getBindGroups, original);
});

test('an unknown Babylon layout keeps the previous binding budget', () => {
  let resets = 0;
  const binding = playBindings({}, { NumBindGroupsCreatedTotal: 8193, ResetCache: () => resets++ });
  binding.afterFrame();
  assert.equal(resets, 1);
});

test('diagnostic tags late draws, bounds completion probes and relates a delayed stall', async () => {
  const counters = { NumCacheMiss: 0, NumPipelineCreationLastFrame: 0 };
  let begin,
    end,
    requests = 0;
  const scene = {
    _beforeRenderingMeshStage: { registerStep: (_, __, cb) => (begin = cb) },
    _afterRenderingMeshStage: { registerStep: (_, __, cb) => (end = cb) },
  };
  const probe = pipelineProbe(scene, counters, {
    async onSubmittedWorkDone() {
      requests++;
    },
  });
  probe.begin();
  assert.equal(probe.read(), undefined);
  begin();
  counters.NumCacheMiss += 2;
  counters.NumPipelineCreationLastFrame = 2;
  end({ name: 'balcony-rail' });
  const detail = probe.read();
  assert.deepEqual(detail.draws, [{ mesh: 'balcony-rail', misses: 2 }]);
  assert.equal(detail.queueCallbackMs, undefined);
  await Promise.resolve();
  assert.ok(detail.queueCallbackMs >= 0);
  const watch = freePlayWatch();
  for (const now of [0, 33, 66, 800]) {
    watch.sample(now, 1, 3, now ? { pipelines: 0 } : { pipelines: 2, pipelineDetail: detail }, {
      x: 0,
      y: 0,
    });
    probe.begin();
    probe.read();
  }
  assert.equal(watch.report().gaps[0].recentPipeline.pipelineDetail, detail);
  watch.reset();
  for (let i = 0; i < 20; i++) {
    probe.begin();
    probe.read();
    watch.sample(900 + i * 200, 1, 3, { pipelines: 0 }, { x: 0, y: 0 });
  }
  probe.begin();
  begin();
  counters.NumCacheMiss++;
  end({ name: 'Luminaires' });
  assert.deepEqual(probe.read(), { draws: [{ mesh: 'Luminaires', misses: 1 }] });
  assert.equal(requests, 12);
  assert.equal(watch.report().gaps[1].recentPipeline, undefined);
});

test('a late night toggle includes delayed frame stalls and excludes pauses without modifying totals', () => {
  const watch = freePlayWatch();
  const sample = (t, h, p = 0) =>
    watch.sample(
      t,
      1,
      2,
      { hour: h, pipelines: p, pipelineDetail: p ? { draws: [{ mesh: 'light', misses: p }] } : undefined },
      { x: 0, y: 0, mode: 'drive' }
    );
  for (let i = 0; i < 14; i++) sample(i * 33, 12, 1);
  sample(462, 22, 4);
  sample(579, 22);
  sample(629, 22);
  sample(1229, 22);
  watch.reset();
  sample(8000, 12);
  const r = watch.report();
  assert.equal(r.over100, 2);
  assert.equal(r.elapsedMs, 1229);
  assert.equal(r.lightChanges.length, 1);
  assert.deepEqual(r.lightChanges[0].intervalsMs, [33, 117, 50, 600]);
  assert.equal(r.lightChanges[0].pipelines, 4);
  assert.equal(r.lightChanges[0].draws[0].mesh, 'light');
  for (let i = 0; i < 120; i++) sample(8033 + i * 33, Math.floor(i / 12) % 2 ? 12 : 22);
  assert.equal(watch.report().lightChanges.length, 8);
  assert.ok(watch.report().lightChanges.every((change) => change.intervalsMs.length === 9));
});

test('cadence counts preceding uploads separately from light transitions, pauses and walking', () => {
  const watch = freePlayWatch();
  const frame = (t, uploadedTiles, hour = 12, mode = 'drive') =>
    watch.sample(t, 1, 5, { hour, uploadedTiles, uploadMs: uploadedTiles * 0.25 }, { mode, x: 1, y: 2 });
  frame(0, 2);
  frame(33, 6);
  frame(116, 6);
  frame(166, 7);
  frame(199, 7, 22);
  for (let i = 1; i <= 8; i++) frame(199 + i * 33, 7, 22);
  frame(497, 7, 22, 'walk');
  frame(530, 7, 22, 'walk');
  watch.reset();
  frame(5000, 8);
  const r = watch.report();
  const c = r.cadence;
  assert.equal(c.driveUnknown.intervals, 1);
  assert.equal(c.driveUploading.maxMs, 83);
  assert.equal(c.driveUploading.uploadMsTotal, 1);
  assert.equal(c.driveUploading.over60, 1);
  assert.equal(c.driveResident.intervals, 2);
  assert.equal(c.driveResident.over40, 1);
  assert.equal(c.driveResident.over60, 0);
  assert.equal(c.lightingChange.intervals, 9);
  assert.equal(c.other.intervals, 1);
  assert.equal(
    Object.values(c).reduce((n, g) => n + g.elapsedMs, 0),
    r.elapsedMs
  );
  assert.equal(r.elapsedMs, 530);
});

test('free drive counts only new valid GPU timestamps and reports instance savings separately', () => {
  const watch = freePlayWatch();
  assert.equal(watch.report().gpuScene, null);
  for (const [i, gpuMs] of [20, undefined, NaN, 0, 40].entries()) {
    watch.sample(
      i * 33,
      1,
      4,
      { gpuMs, calls: 10 + i, activeIndices: 300, instances: { candidates: 10, rejected: 4 } },
      { mode: 'drive', x: 0, y: 0 }
    );
  }
  const { gpuScene, render } = watch.report();
  assert.deepEqual(gpuScene, { samples: 2, totalMs: 60, meanMs: 30, maxMs: 40, overBudget: 1 });
  assert.equal(render.meanCalls, 12);
  assert.equal(render.meanIndices, 300);
  assert.equal(render.rejected, 20);
});

test('diagnostic follows the active bus, camera and actual lighting without losing switch intervals', () => {
  const watch = freePlayWatch();
  const parked = { mode: 'drive', x: 0, y: 0 };
  const bus = { model: 'diesel', body: { x: 320, y: 0 } };
  const taxi = observedView(parked, 'taxi', null, [116, 0, 188], 0);
  const chase = observedView(parked, 'taxi', bus, [416, 0, 188], 0, 0);
  const cabin = observedView(parked, 'taxi', bus, [436, 0, 188], 0, 1);
  const add = (now, state, count) =>
    watch.sample(
      now,
      1,
      4,
      {
        hour: 22,
        night: true,
        uploadedTiles: count,
        evictedTiles: 0,
        streamMs: count,
        uploadMs: count,
        calls: 12,
      },
      state
    );
  add(0, taxi, 0);
  add(33, taxi, 0);
  add(66, chase, 40);
  add(280, chase, 40);
  add(313, chase, 40);
  add(346, chase, 40);
  add(379, cabin, 40);
  const r = watch.report();
  assert.equal(r.bursts[0].distance, 320);
  assert.equal(r.bursts[0].viewDistance, 300);
  assert.equal(r.worst.x, 320);
  assert.equal(r.worst.vehicle, 'bus-diesel');
  assert.equal(r.lastFrame.eyeX, 320);
  assert.equal(r.viewChanges[1].toCamera, 'bus-1');
  assert.deepEqual(r.viewChanges[0].intervalsMs, [33, 214, 33]);
  assert.equal(r.byView['bus-diesel/bus-0/night'].intervals, 1);
  assert.equal(r.byView.viewChange.over100, 1);
  assert.equal(
    Object.values(r.byView).reduce((s, b) => s + b.elapsedMs, 0),
    379
  );
  watch.reset();
  add(5000, taxi, 40);
  assert.equal(watch.report().viewChanges.length, 2);
  for (let i = 1; i < 30; i++) add(5000 + 33 * i, i % 2 ? chase : taxi, 40);
  assert.equal(watch.report().viewChanges.length, 16);
});

test('dry and wet intervals follow the previous submission without splitting byView', () => {
  const watch = freePlayWatch();
  const add = (now, weather, reflectedMeshes) =>
    watch.sample(
      now,
      1,
      4,
      { weather, night: true, reflectedMeshes },
      { mode: 'drive', camera: 'drive', vehicle: 'taxi', x: 0, y: 0 }
    );
  add(0, 'clear', 0);
  add(33, 'wet', 42);
  add(146, 'clear', 0);
  const { byWeather, byView } = watch.report();
  assert.equal(byWeather['night/clear'].elapsedMs, 33);
  assert.equal(byWeather['night/wet'].reflectedFrames, 1);
  assert.equal(byWeather['night/wet'].over100, 1);
  assert.equal(byView['taxi/drive/night'].elapsedMs, 146);
});
