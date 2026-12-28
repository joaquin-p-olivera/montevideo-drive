import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freePlayWatch } from '../../src/babylon/solano-watch.js';
import { playBindings, prepareHidden, pipelineProbe } from '../../src/babylon/play-preparation.js';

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
  assert.equal(requests, 12);
  assert.equal(watch.report().gaps[1].recentPipeline, undefined);
});
