import assert from 'node:assert/strict';
import { GpuTimers } from '../src/diagnostics.js';

let ready = false,
  disjoint = false,
  created = 0,
  deleted = 0;
const gl = {
  QUERY_RESULT_AVAILABLE: 1,
  QUERY_RESULT: 2,
  getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
  getParameter: (k) => {
    assert.equal(k, 4);
    return disjoint;
  },
  createQuery: () => ({ id: ++created }),
  deleteQuery: () => deleted++,
  beginQuery: (k) => assert.equal(k, 3),
  endQuery: (k) => assert.equal(k, 3),
  getQueryParameter: (q, k) => {
    if (k === 1) return ready;
    assert.ok(ready);
    return q.id * 1500000;
  },
};
const timer = new GpuTimers(gl);
for (let i = 0; i < 20; i++) {
  timer.begin('scene');
  timer.end();
  timer.poll();
}
assert.equal(created, 8);
assert.deepEqual(timer.last, {});
ready = true;
timer.poll();
assert.equal(timer.last.scene, 12);
assert.equal(created, deleted);
timer.begin('mirror');
timer.end();
disjoint = true;
timer.poll();
assert.deepEqual(timer.last, {});
timer.begin('scene');
timer.clear();
assert.equal(created, deleted);
const fallback = new GpuTimers({ getExtension: () => null });
fallback.begin('scene');
fallback.end();
fallback.poll();
fallback.clear();
assert.deepEqual(fallback.last, {});
console.log('GPU timer queue, deferred results, disjoint and unsupported devices OK');
