import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { benchmark } from '../src/viability/benchmark.mjs';

function clock(t) {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Map();
  let next = 0;
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.requestAnimationFrame = (fn) => {
    pending.set(++next, fn);
    return next;
  };
  globalThis.cancelAnimationFrame = (id) => pending.delete(id);
  t.after(() => {
    const visibility = getEventListeners(document, 'visibilitychange');
    delete globalThis.document;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
    assert.equal(visibility.length, 0);
    assert.equal(getEventListeners(signal, 'abort').length, 0);
    assert.equal(pending.size, 0);
  });
  function tick(ms) {
    assert.equal(pending.size, 1);
    const [[id, fn]] = pending;
    pending.delete(id);
    fn(ms);
  }
  return { tick, controller, signal };
}

test('both refresh rates measure the same 30 s route after a separate accelerated pass', async (t) => {
  const { tick } = clock(t);
  for (const hz of [30, 60]) {
    const times = [],
      progress = [];
    const run = benchmark({ render: (s) => times.push(s), onProgress: (p) => progress.push(p) });
    tick(100);
    tick(1600);
    for (let i = 0; i <= hz * 30; i++) tick(3100 + (i * 1000) / hz);
    const result = await run;
    assert.deepEqual(times.slice(0, 3), [0, 15, 0]);
    assert.equal(times[2 + hz * 17], 17);
    assert.equal(times.length, 2 + 30 * hz);
    assert.equal(result.frames, hz * 30);
    assert.equal(result.seconds, 30);
    assert.equal(result.fps, hz);
    assert.ok(Math.abs(result.maxMs - 1000 / hz) < 1e-8);
    assert.equal(result.over35Pct, 0);
    assert.equal(result.stalls70, 0);
    assert.equal(progress[0], 0);
    assert.equal(progress.at(-1), 1);
    assert.ok(progress.every((p, i) => i === 0 || p > progress[i - 1]));
  }
});

test('nearest ranks and averages include the final overrun without clipping it', async (t) => {
  const { tick } = clock(t);
  const run = benchmark({ render() {} });
  tick(0);
  let now = 3020;
  tick(now);
  // 1000 intervals, total 30,100 ms. The last one crosses the deadline.
  for (const [n, ms] of [
    [900, 29],
    [50, 35],
    [40, 36],
    [9, 70],
    [1, 180],
  ]) {
    for (let i = 0; i < n; i++) tick((now += ms));
  }
  assert.deepEqual(await run, {
    frames: 1000,
    fps: 1000 / 30.1,
    seconds: 30.1,
    p95Ms: 35,
    p99Ms: 36,
    maxMs: 180,
    over35Pct: 5,
    stalls70: 10,
  });
});

test('abort even if hiding the page suspends the frame clock', async (t) => {
  const { tick, signal } = clock(t);
  const run = benchmark({ render() {}, signal });
  tick(0);
  tick(3000);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await assert.rejects(run, { name: 'AbortError' });
  await assert.rejects(benchmark({ render() {}, signal }), { name: 'AbortError' });
});

test('abort during progress, pre-aborted signals and render failures free all resources', async (t) => {
  const { tick, signal, controller } = clock(t);
  const run = benchmark({ render() {}, signal, onProgress: () => controller.abort() });
  tick(1);
  await assert.rejects(run, { name: 'AbortError' });
  await assert.rejects(benchmark({ render() {}, signal }), { name: 'AbortError' });
  const failed = benchmark({
    render() {
      throw Error('device lost');
    },
  });
  tick(4);
  await assert.rejects(failed, /device lost/);
});

import { plan } from '../src/viability/stages.mjs';

test('progressive pairs, single comparison and one continuous 15 min run', () => {
  const tasks = plan('all', 'webgpu');
  assert.equal(tasks.length, 12);
  assert.equal(tasks.map((x) => x.stage).join(''), 'AABBCCDDEEFF');
  assert.deepEqual(tasks.slice(8, 10), plan('E', 'webgpu'));
  assert.deepEqual(
    tasks.slice(0, 2).map((x) => x.backend),
    ['webgpu', 'webgl']
  );
  assert.deepEqual(plan('long', 'webgl'), [{ stage: 'F', backend: 'webgl', laps: 30 }]);
  assert.throws(() => plan('X', 'webgpu'));
});

test('repeat the same path, sampling GPU after warmup and recording each lap separately', async (t) => {
  const { tick } = clock(t);
  const times = [];
  let begin = 0,
    end = 0;
  const gpu = { begin: () => begin++, end: () => end++ };
  const run = benchmark({ render: (s) => times.push(s), laps: 2, gpu, onLap: () => ({ sample: end }) });
  tick(0);
  tick(1500);
  for (let i = 0; i <= 1800; i++) tick(3000 + (i * 1000) / 30);
  const result = await run;
  assert.equal(result.fps, 30);
  assert.equal(begin, 1800);
  assert.equal(end, 1800);
  assert.equal(times[2], 0);
  assert.equal(times[902], 0);
  assert.deepEqual(
    result.laps.map((x) => [x.frames, x.sample]),
    [
      [900, 900],
      [900, 1800],
    ]
  );
});
