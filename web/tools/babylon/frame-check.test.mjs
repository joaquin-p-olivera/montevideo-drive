import { getEventListeners } from 'node:events';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import {
  emptyFrame,
  firstView,
  frameCheck,
  presentationFrame,
  presentationReady,
  verifiedFrame,
} from '../../src/babylon/frame-check.js';

test('a stuck first view rejects, preserving real errors and successful starts', async () => {
  await assert.rejects(firstView(new Promise(() => {}), 5), /primera vista/);
  await assert.rejects(firstView(Promise.reject(Error('shader')), 100), /shader/);
  await firstView(Promise.resolve(), 100);
});

test('a retry cancels only the pending presentation frame, even if its callback arrives late', async (t) => {
  const frames = [];
  const cancelled = [];
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.cancelAnimationFrame = (id) => cancelled.push(id);
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const startup = new AbortController();
  const next = () => presentationFrame(startup.signal);
  const first = next();
  frames[0]();
  await first;
  let reads = 0;
  const pending = next().then(() => reads++);
  await assert.rejects(firstView(pending, 5), (error) => {
    startup.abort(error);
    return /primera vista/.test(error.message);
  });
  frames[1]();
  await assert.rejects(pending, (error) => error === startup.signal.reason);
  await assert.rejects(next(), (error) => error === startup.signal.reason);
  assert.deepEqual(cancelled, [2]);
  assert.equal(frames.length, 2);
  assert.equal(reads, 0);
});

test('only black RGB counts as missing, regardless of alpha', () => {
  assert.equal(emptyFrame([]), false);
  assert.equal(emptyFrame([0, 0, 0, 0, 0, 0, 0, 255]), true);
  assert.equal(emptyFrame([0, 0, 0, 255, 0, 0, 1, 255]), false);
  assert.equal(frameCheck({ getContext: () => null }), undefined);
});

function setup(t) {
  const globals = {
    document: { hidden: false },
    GPUTextureUsage: { COPY_SRC: 1 },
    GPUBufferUsage: { COPY_DST: 2, MAP_READ: 4 },
    GPUMapMode: { READ: 1 },
  };
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const key of Object.keys(globals)) delete globalThis[key];
  });
  const state = { reads: 0, destroyed: 0, resets: [], black: true };
  const device = new EventTarget();
  device.lost = new Promise((resolve) => {
    state.lose = (reason) => resolve({ reason });
  });
  device.createBuffer = ({ size }) => ({
    async mapAsync() {
      state.reads++;
      if (state.wait) await state.wait;
      if (state.fail) throw Error('Readback unavailable');
    },
    getMappedRange: () => new Uint8Array(size).fill(state.black ? 0 : 1).buffer,
    destroy: () => state.destroyed++,
  });
  device.createCommandEncoder = () => ({ copyTextureToBuffer() {}, finish() {} });
  device.queue = { submit() {} };
  const canvas = {
    getContext: () => ({
      getConfiguration: () => ({ device, usage: 1 }),
      getCurrentTexture: () => ({ width: 800, height: 600, format: 'bgra8unorm' }),
    }),
  };
  state.monitor = frameCheck(canvas, (reason, lost) => state.resets.push({ reason, lost }));
  state.fault = () => device.dispatchEvent(new Event('uncapturederror'));
  return state;
}

test('transient empty images clear on success and do not poll while driving', async (t) => {
  const s = setup(t);
  assert.equal(await s.monitor.check(), false);
  assert.equal(await s.monitor.check(), false);
  s.black = false;
  assert.equal(await s.monitor.check(), true);
  for (let i = 0; i < 100; i++) s.monitor.afterDraw();
  assert.equal(s.reads, 3);
  s.fail = true;
  s.fault();
  s.monitor.afterDraw();
  await settle();
  assert.equal(s.destroyed, 4);
  assert.equal(s.resets.length, 0);
});

test('three empty images after Continue trigger one recovery without concurrent reads', async (t) => {
  const s = setup(t);
  s.monitor.request();
  for (let i = 0; i < 6; i++) {
    s.monitor.afterDraw();
    s.monitor.afterDraw();
    await settle();
    assert.equal(s.resets.length, i >= 2 ? 1 : 0);
  }
  s.lose('unknown');
  await settle();
  assert.equal(s.resets.length, 1);
  assert.equal(s.reads, 3);
  assert.equal(s.destroyed, 3);
});

test('device loss skips the second WebGPU attempt', async (t) => {
  const s = setup(t);
  s.lose('unknown');
  await settle();
  assert.equal(s.resets[0].lost, true);
});

test('readiness releases only presentation observers on abort, error, timeout and success', async () => {
  for (const mode of ['before', 'abort', 'shader', 'timeout', 'ready']) {
    const startup = new AbortController();
    const ready = new Observable();
    const timeout = new Observable();
    const shader = new Observable();
    const scene = {
      onReadyObservable: ready,
      onReadyTimeoutObservable: timeout,
      executeWhenReady: (callback) => ready.addOnce(callback),
    };
    const unrelated = ready.add(() => {});
    const counts = () => [
      ready.observers.some((observer) => observer !== unrelated),
      timeout.hasObservers(),
      shader.hasObservers(),
    ];
    if (mode === 'before') startup.abort();
    const pending = presentationReady(scene, { onEffectErrorObservable: shader }, startup.signal);
    assert.deepEqual(counts(), Array(3).fill(mode !== 'before'));
    if (mode === 'ready') {
      ready.notifyObservers(scene);
      await pending;
    } else {
      if (mode === 'abort') startup.abort();
      if (mode === 'timeout') timeout.notifyObservers();
      if (mode === 'shader')
        shader.notifyObservers({
          effect: { isReady: () => false, allFallbacksProcessed: () => true },
          errors: 'shader',
        });
      await assert.rejects(
        pending,
        mode === 'timeout' ? /escena/ : mode === 'shader' ? /shader/ : /AbortError/
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(ready.observers, [unrelated]);
    assert.deepEqual(counts(), [false, false, false]);
    assert.equal(getEventListeners(startup.signal, 'abort').length, 0);
  }
});

test('late readback and unsupported reads release the buffer without accepting an aborted frame', async (t) => {
  const s = setup(t);
  s.black = false;
  for (const fail of [false, true]) {
    const startup = new AbortController();
    let finish;
    s.wait = new Promise((resolve) => {
      finish = resolve;
    });
    s.fail = fail;
    const pending = verifiedFrame(s.monitor.check(), null, startup.signal);
    startup.abort();
    finish();
    await assert.rejects(pending, /AbortError/);
    assert.equal(s.destroyed, s.reads);
  }
  const completed = new AbortController();
  s.fail = false;
  assert.equal(await verifiedFrame(s.monitor.check(), null, completed.signal), true);
  completed.abort();
  assert.equal(s.reads, 3);
  assert.equal(s.destroyed, 3);
  assert.deepEqual(s.resets, []);
});

test('queue completion cannot publish an aborted frame or invalidate an earlier success', async () => {
  for (const mode of ['before', 'during', 'after']) {
    const startup = new AbortController();
    let finish,
      waits = 0;
    const queue = {
      onSubmittedWorkDone() {
        waits++;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    };
    if (mode === 'before') startup.abort();
    const pending = verifiedFrame(true, queue, startup.signal);
    await Promise.resolve();
    if (mode === 'during') startup.abort();
    finish?.();
    if (mode === 'after') {
      assert.equal(await pending, true);
      startup.abort();
    } else await assert.rejects(pending, /AbortError/);
    assert.equal(waits, mode === 'before' ? 0 : 1);
  }
});
