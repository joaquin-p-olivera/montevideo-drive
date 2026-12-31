import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuTimer, gpuTimingStatus } from '../../src/babylon/gpu-timing-status.js';
import { recording } from '../../src/babylon/diagnostics.js';
import { freePlayWatch } from '../../src/babylon/solano-watch.js';

function fixture(options = {}) {
  const calls = [];
  const counter = { count: 3, current: 1e6 };
  const features = ['timestamp-query', 'private-feature'];
  const engine = {
    supportedExtensions: features,
    enabledExtensions: features,
    getCaps: () => ({ timerQuery: true }),
    captureGPUFrameTime: (value) => calls.push(value),
    getGPUFrameTimeCounter: () => counter,
    ...options,
  };
  return { gpu: gpuTimer(engine), calls: () => 12, counter, events: calls };
}

test('inactive and unavailable are distinct from an absent counter', () => {
  const status = gpuTimingStatus();
  assert.deepEqual(status.report(), {
    adapterSupported: null,
    deviceEnabled: null,
    timerQuery: null,
    startRequested: false,
    counterAvailable: null,
    stopCount: 0,
    counterAdvances: 0,
    positive: 0,
    zero: 0,
    invalid: 0,
    errorCode: null,
    status: 'not-requested',
  });
  const missing = fixture({
    supportedExtensions: [],
    enabledExtensions: [],
    getCaps: () => ({ timerQuery: undefined }),
  });
  status.started(missing.gpu(true, status));
  missing.gpu(false);
  assert.deepEqual(missing.events, []);
  assert.deepEqual(status.report(), {
    adapterSupported: false,
    deviceEnabled: false,
    timerQuery: false,
    startRequested: true,
    counterAvailable: false,
    stopCount: 0,
    counterAdvances: 0,
    positive: 0,
    zero: 0,
    invalid: 0,
    errorCode: null,
    status: 'timer-unavailable',
  });
  const unavailable = gpuTimingStatus();
  const f = fixture({ getGPUFrameTimeCounter: () => null });
  unavailable.started(f.gpu(true, unavailable));
  assert.equal(unavailable.report().status, 'no-counter');
  assert.deepEqual(f.events, [true]);
});

test('observe only public feature flags and never expose device strings or probe exceptions', () => {
  const status = gpuTimingStatus();
  const f = fixture({ enabledExtensions: [], getCaps: () => ({ timerQuery: false }) });
  status.started(f.gpu(true, status));
  const r = status.report();
  assert.equal(r.adapterSupported, true);
  assert.equal(r.deviceEnabled, false);
  assert.ok(!JSON.stringify(r).includes('private-feature'));
  let reads = 0;
  const engine = {
    get supportedExtensions() {
      reads++;
      throw Error('private device');
    },
    getCaps: () => ({ timerQuery: false }),
  };
  const gpu = gpuTimer(engine);
  gpu(true);
  gpu(false);
  assert.equal(reads, 0);
  const probe = gpuTimingStatus();
  probe.started(gpu(true, probe));
  assert.equal(reads, 1);
  assert.equal(probe.report().errorCode, 'feature-read');
  assert.equal(probe.report().adapterSupported, null);
  assert.equal(probe.report().deviceEnabled, null);
  assert.ok(!JSON.stringify(probe.report()).includes('private'));
});

test('session counts observations once, including late results after manual stop, preserving gpuScene', () => {
  const f = fixture(),
    s = gpuTimingStatus(),
    watch = freePlayWatch();
  const counter = f.gpu(true, s);
  s.started(counter);
  let previous = counter.count,
    now = 0;
  function sample() {
    const gpuMs = counter.count !== previous ? counter.current / 1e6 : undefined;
    previous = counter.count;
    watch.sample(now, 1, 2, { gpuMs }, { mode: 'drive', x: 0, y: 0 });
    now += 33;
    s.sample(gpuMs);
  }
  sample();
  assert.equal(s.report().status, 'waiting');
  counter.count++;
  counter.current = 0;
  sample();
  sample();
  assert.equal(s.report().status, 'zero-only');
  for (const v of [NaN, Infinity, -1]) {
    counter.current = v;
    counter.count++;
    sample();
  }
  assert.equal(s.report().status, 'invalid');
  assert.equal(watch.report().gpuScene, null);
  const manual = recording(f, 30);
  manual.sample(0, 3);
  counter.count += 3;
  counter.current = 4e6;
  sample();
  assert.equal(s.report().status, 'positive');
  const short = manual.sample(10000, 4);
  assert.equal(short.gpuMs.count, 1);
  assert.equal(short.gpuMs.p50, 4);
  assert.ok(!('gpuTiming' in short));
  manual.stop();
  sample();
  assert.equal(s.report().status, 'stop-observed');
  counter.count++;
  counter.current = 6e6;
  sample();
  sample();
  assert.deepEqual(f.events, [true, true, false]);
  assert.deepEqual(s.report(), {
    adapterSupported: true,
    deviceEnabled: true,
    timerQuery: true,
    startRequested: true,
    counterAvailable: true,
    stopCount: 1,
    counterAdvances: 6,
    positive: 2,
    zero: 1,
    invalid: 3,
    errorCode: null,
    status: 'stop-observed',
  });
  assert.equal(watch.report().gpuScene.samples, 2);
  assert.equal(watch.report().gpuScene.meanMs, 5);
  const cancelled = recording(f, 30);
  cancelled.stop();
  assert.equal(s.report().stopCount, 2);
  assert.deepEqual(f.events, [true, true, false, true, false]);
});
