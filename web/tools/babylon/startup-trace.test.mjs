import assert from 'node:assert/strict';
import test from 'node:test';
import { recoveryURL } from '../../public/launch.mjs';
import { startupTrace } from '../../src/babylon/startup-trace.js';
import { installKits } from '../../src/babylon/kit-textures.js';
import { prepareHidden } from '../../src/babylon/play-preparation.js';

const flags = new URLSearchParams('diagnostico=1&startup=1');
const resource = (name, responseEnd, transferSize = 0) => ({
  name: 'https://private.invalid/babylon/solano-ktx2/' + name + '?token=hidden',
  duration: 2,
  responseEnd,
  transferSize,
});

test('startup requires both flags outside tests and is inert otherwise', () => {
  const env = {
    get PerformanceObserver() {
      return assert.fail();
    },
    get performance() {
      return assert.fail();
    },
  };
  for (const q of [
    '',
    'startup=1',
    'pacing=1&startup=1',
    'diagnostico=1',
    'diagnostico=1&startup=0',
    flags + '&test=1',
  ])
    assert.equal(startupTrace(new URLSearchParams(q), false, env), undefined);
});

test('batch import and application preserve six-wide order, first owner and failure cleanup', async () => {
  for (const enabled of [false, true]) {
    let tick = 0;
    const trace = enabled ? startupTrace(flags, false, { performance: { now: () => tick } }) : undefined;
    const files = Array.from({ length: 8 }, (_, i) => 'bins/private-' + i);
    const calls = [];
    await installKits(
      {},
      files,
      (_, i) => {
        calls.push('apply' + i);
        tick += 2;
      },
      (file) => {
        const i = files.indexOf(file);
        calls.push('load' + i);
        tick++;
        return { dispose: () => assert.fail() };
      },
      trace
    );
    const order = [0, 1, 2, 3, 4, 5];
    const sequence = (ids) => [...ids.map((i) => 'load' + i), ...ids.map((i) => 'apply' + i)];
    assert.deepEqual(calls, [...sequence(order), ...sequence([6, 7])]);
    if (enabled) {
      assert.deepEqual(
        trace.report().batches.map((b) => [b.size, b.startMs, b.importEndMs, b.applyEndMs, b.families]),
        [
          [6, 0, 6, 18, ['bins']],
          [2, 18, 20, 24, ['bins']],
        ]
      );
    }
    const released = [];
    await assert.rejects(
      installKits(
        {},
        files,
        () => assert.fail(),
        async (file) => {
          if (file === files[2]) throw Error('import failure');
          return { dispose: () => released.push(file) };
        },
        trace
      ),
      /import failure/
    );
    assert.deepEqual(
      released,
      files.slice(0, 6).filter((f) => f !== files[2])
    );
  }
});

test('ResourceTiming stays aggregate, bounded and private even for delayed delivery', () => {
  let notify,
    disconnect = 0,
    tick = 10;
  class PerformanceObserver {
    constructor(fn) {
      notify = fn;
    }
    observe(opts) {
      assert.deepEqual(opts, { type: 'resource' });
    }
    takeRecords() {
      return [resource('street.png', 15, 90)];
    }
    disconnect() {
      disconnect++;
    }
  }
  const trace = startupTrace(flags, false, { performance: { now: () => tick }, PerformanceObserver });
  trace.mark('blockStart');
  const span = trace.batch(['private/file.glb', 'trees/secret.glb'], 0, 6);
  tick = 20;
  span.imported();
  tick = 23;
  span.applied();
  notify({
    getEntries: () => [
      resource('private.glb', 7),
      resource('secret.ktx2', 11),
      resource('codec/decoder.js', 22),
      { name: 'https://other.invalid/x.png', duration: 9, responseEnd: 11 },
    ],
  });
  trace.closeResources();
  const r = trace.report();
  assert.equal(r.solanoResources.source, 'observer');
  assert.equal(r.batches[0].responses, 2);
  assert.equal(r.batches[0].maxResponseDurationMs, 2);
  assert.deepEqual(r.batches[0].families, ['trees']);
  assert.equal(r.solanoResources.groups.ktx2.unknownOrZero, 1);
  assert.equal(r.solanoResources.groups.png.transferBytes, 90);
  assert.equal(r.solanoResources.groups.codec.count, 1);
  assert.doesNotMatch(JSON.stringify(r), /private|secret|hidden|token|https|decoder/);
  trace.finish(30);
  const snapshot = JSON.stringify(trace.report());
  notify({ getEntries: () => [resource('late.glb', 29)] });
  trace.mark('blockEnd');
  trace.finish(100);
  assert.equal(disconnect, 1);
  assert.equal(JSON.stringify(trace.report()), snapshot);
});

test('fresh navigation after WebGPU recovery keeps opt-in but resets clock and observations', () => {
  const retry = new URL(recoveryURL('https://private.invalid/play.html?' + flags, false, true));
  assert.equal(retry.searchParams.get('renderer'), 'webgl');
  const first = startupTrace(flags, false, { performance: { now: () => 3 } });
  first.mark('sceneReady');
  first.pass()();
  first.finish(40);
  const second = startupTrace(retry.searchParams, true, { performance: { now: () => 1 } });
  second.mark('setupStart');
  second.finish(8);
  assert.equal(first.report().backend, 'WebGPU');
  const r = second.report();
  assert.equal(r.version, 1);
  assert.equal(r.backend, 'WebGL 2');
  assert.equal(r.scope, 'current-navigation-ms');
  assert.deepEqual(r.marks, { setupStart: 1, ready: 8 });
  assert.deepEqual(r.passes, []);
  assert.equal(r.solanoResources.source, 'unavailable');
});

test('bounded snapshot fallback, repeat calls and absent Resource Timing', () => {
  let tick = 0;
  const trace = startupTrace(flags, false, {
    performance: { now: () => ++tick, getEntriesByType: () => Array(500).fill(resource('apt.glb', 8)) },
  });
  for (let i = 0; i < 40; i++) {
    const b = trace.batch(['bins/private'], 0, 6);
    b?.imported();
    b?.applied();
    trace.pass()?.();
  }
  trace.finish(200);
  const r = trace.report();
  assert.equal(r.batches.length, 16);
  assert.equal(r.passes.length, 2);
  assert.equal(r.limited, true);
  assert.equal(r.solanoResources.groups.glb.count, 384);
  assert.equal(r.solanoResources.source, 'snapshot');
  assert.ok(JSON.stringify(r).length < 4096);
  const broken = startupTrace(flags, true, {
    performance: {
      getEntriesByType() {
        throw Error('private');
      },
    },
  });
  broken.finish(1);
  assert.equal(broken.report().limited, true);
  assert.doesNotMatch(JSON.stringify(broken.report()), /private/);
});

test('hidden passes keep their original readiness polls and draw order', async () => {
  let tick = 0,
    checks = 0;
  const trace = startupTrace(flags, false, { performance: { now: () => tick } });
  const engine = { asynchronousPipelineCreation: false, areAllEffectsReady: () => ++checks % 2 === 0 };
  const result = await prepareHidden(
    engine,
    () => {
      const end = trace.pass();
      tick += 3;
      end();
    },
    2,
    async () => {
      tick += 10;
    }
  );
  trace.mark('preparationEnd');
  assert.equal(result, true);
  assert.equal(engine.asynchronousPipelineCreation, false);
  assert.equal(checks, 4);
  assert.deepEqual(trace.report().passes, [
    { startMs: 0, drawEndMs: 3 },
    { startMs: 23, drawEndMs: 26 },
  ]);
  assert.equal(trace.report().marks.preparationEnd, 46);
});
