import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { emptyFrame, firstView, frameCheck, presentationFrame } from '../../src/babylon/frame-check.js';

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
