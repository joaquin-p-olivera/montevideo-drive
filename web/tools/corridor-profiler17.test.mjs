import test from 'node:test';
import assert from 'node:assert/strict';
import { profiler17 } from '../src/corridor/profiler17.js';

function fixture(t) {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const gl = {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    created: 0,
    deleted: 0,
    ready: 0,
    active: null,
    disjoint: false,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
    createQuery() {
      return this.fail === this.created + 1 ? null : ++this.created;
    },
    beginQuery(target, key) {
      assert.equal(this.active, null);
      this.active = key;
    },
    endQuery() {
      assert.ok(this.active);
      this.active = null;
    },
    deleteQuery() {
      this.deleted++;
    },
    getParameter() {
      return this.disjoint;
    },
    getQueryParameter(q, p) {
      if (p === this.QUERY_RESULT_AVAILABLE) return q <= this.ready;
      assert.ok(q <= this.ready, 'GPU query would have blocked');
      return q * 1e6;
    },
  };
  const render = { calls: 0, triangles: 0 };
  const renderer = {
    domElement: { width: 880, height: 428 },
    getContext: () => gl,
    info: {
      autoReset: true,
      render,
      reset() {
        render.calls = render.triangles = 0;
      },
    },
  };
  function draw(p) {
    p.begin();
    clock += 3;
    for (const name of ['color', 'ao', 'aa', 'aa', 'reflections']) {
      assert.equal(
        p.measure(name, () => {
          clock += 2;
          render.calls++;
          render.triangles += 6;
          return name;
        }),
        name
      );
    }
    return p.end();
  }
  return { gl, renderer, draw };
}

test('aggregate consecutive AA passes and publish exactly one fresh GPU sample after all queries resolve', (t) => {
  const { gl, renderer, draw } = fixture(t);
  const p = profiler17(renderer);
  assert.equal(renderer.info.autoReset, false);
  const f = draw(p);
  assert.equal(f.cpuMs, 13);
  assert.deepEqual(f.cpu, { color: 2, ao: 2, aa: 4, reflections: 2 });
  assert.equal(f.gpuMs, null);
  assert.equal(f.width, 880);
  assert.equal(f.height, 428);
  assert.equal(f.draws, 5);
  assert.equal(f.triangles, 30);
  assert.equal(gl.active, null);
  assert.equal(gl.created, 4);
  gl.ready = 3;
  for (let i = 0; i < 7; i++) assert.equal(draw(p).gpuMs, null);
  assert.equal(gl.created, 4);
  gl.ready = 4;
  const result = draw(p);
  assert.deepEqual(result.gpu, { color: 1, ao: 2, aa: 3, reflections: 4 });
  assert.equal(result.gpuMs, 10);
  assert.equal(result.draws, 5);
  assert.equal(draw(p).gpuMs, null);
  p.dispose();
  assert.equal(gl.deleted, gl.created);
  assert.equal(renderer.info.autoReset, true);
});

test('disjoint, reset, failure and missing GPU timers do not pollute new frames', (t) => {
  const { gl, renderer, draw } = fixture(t);
  const p = profiler17(renderer);
  draw(p);
  gl.ready = 2;
  draw(p);
  gl.disjoint = true;
  assert.equal(draw(p).gpuMs, null);
  assert.equal(gl.deleted, gl.created);
  gl.disjoint = false;
  p.reset();
  gl.fail = gl.created + 2;
  assert.equal(draw(p).gpuMs, null);
  assert.equal(gl.deleted, gl.created);
  gl.fail = 0;
  p.reset();
  draw(p);
  p.reset();
  gl.ready = gl.created;
  assert.equal(draw(p).gpuMs, null);
  p.dispose();
  assert.equal(gl.deleted, gl.created);
  renderer.getContext = () => {
    throw Error('extension denied');
  };
  const cpu = profiler17(renderer);
  assert.equal(draw(cpu).gpuMs, null);
  assert.equal(draw(cpu).cpu.aa, 4);
  cpu.dispose();
});

test('phase callbacks between frames are consumed once and reset does not keep pending timings', (t) => {
  const { renderer, draw } = fixture(t);
  const p = profiler17(renderer);
  p.onTiming('decode', 12, { key: 'a' });
  p.onTiming('decode', 18, { key: 'b' });
  p.onTiming('decode', 10, { key: 'c' });
  p.onTiming('style', NaN, { key: 'c' });
  assert.deepEqual(draw(p).timings, { decode: { max: 18, count: 3, total: 40, key: 'b' } });
  assert.deepEqual(draw(p).timings, {});
  p.onTiming('decode', 180, { key: 'd' });
  p.reset();
  assert.deepEqual(draw(p).timings, {});
  p.dispose();
});
