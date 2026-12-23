import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuTime } from '../src/viability/gpu-time.mjs';

function draw(timer, count = 1) {
  for (let i = 0; i < count; i++) {
    timer.begin();
    timer.end();
  }
}

test('missing or denied timers never substitute a CPU estimate or zero', async () => {
  for (const [renderer, backend] of [
    [{ getContext: () => ({ getExtension: () => null }) }, 'webgl'],
    [
      {
        getContext: () => {
          throw Error('denied');
        },
      },
      'webgl',
    ],
    [{ backend: { isWebGPUBackend: true, device: { features: new Set() } } }, 'webgpu'],
  ]) {
    const timer = gpuTime(renderer, backend);
    draw(timer);
    assert.deepEqual(await timer.result(), { method: null, samples: 0, meanMs: null, p95Ms: null });
    timer.dispose();
  }
});

function context() {
  return {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    available: false,
    disjoint: false,
    deleted: 0,
    reads: 0,
    count: 0,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
    createQuery() {
      return ++this.count;
    },
    beginQuery() {
      this.open = true;
    },
    endQuery() {
      this.open = false;
    },
    deleteQuery() {
      this.deleted++;
    },
    getParameter() {
      return this.disjoint;
    },
    getQueryParameter(id, key) {
      if (key === this.QUERY_RESULT_AVAILABLE) return this.available;
      assert.ok(this.available);
      this.reads++;
      return id * 1e6;
    },
  };
}

test('WebGL polls without waiting, drops disjoint values, converts ns and frees queries', async () => {
  const gl = context();
  const timer = gpuTime({ getContext: () => gl }, 'webgl');
  draw(timer, 11);
  assert.equal(gl.count, 1);
  assert.equal(gl.reads, 0);
  gl.available = gl.disjoint = true;
  draw(timer, 5);
  assert.equal(gl.reads, 0);
  gl.disjoint = false;
  draw(timer, 5);
  assert.deepEqual(await timer.result(), {
    method: 'webgl-time-elapsed',
    samples: 2,
    meanMs: 2.5,
    p95Ms: 3,
  });
  timer.dispose();
  assert.equal(gl.deleted, 3);
  assert.equal(gl.reads, 2);
});

test('a cancelled render closes even an active timer query', () => {
  const gl = context();
  const timer = gpuTime({ getContext: () => gl }, 'webgl');
  timer.begin();
  timer.dispose();
  draw(timer, 10);
  assert.equal(gl.open, false);
  assert.equal(gl.deleted, 1);
});

test('WebGPU reads hardware frame timestamps in nanoseconds and disables capture', async () => {
  const enabled = [];
  const gpu = gpuTime(
    {
      engine: {
        getCaps: () => ({ timerQuery: true }),
        captureGPUFrameTime: (v) => enabled.push(v),
        getGPUFrameTimeCounter: () => ({ current: 2500000 }),
      },
    },
    'webgpu'
  );
  gpu.begin();
  gpu.end();
  assert.equal((await gpu.result()).meanMs, 2.5);
  assert.equal(enabled.at(-1), false);
});
