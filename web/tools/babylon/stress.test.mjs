import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, benchmark, timing } from '../../src/babylon/stress.js';

test('same steering, throttle and pose across display refresh rates', () => {
  function run(hz) {
    const keys = [];
    const sample = route({
      step: (dt, k) => keys.push([...k]),
      drive: { pose: () => 0 },
      engine: { setPose() {} },
    });
    for (let i = 0; i < 9 * hz; i++) sample(i / hz);
    assert.throws(() => sample(0.1));
    return keys;
  }
  const all = run(30);
  assert.equal(all.length, 520);
  assert.deepEqual(all, run(144));
  assert.equal(all.filter((k) => k.includes('KeyD')).length, 112);
  assert.equal(all.filter((k) => k.includes('KeyW')).length, 428);
  assert.equal(timing([]), null);
});

test('timestamp counts are sampled only once and unavailable GPU times remain null', async (t) => {
  const prior = Object.getOwnPropertyDescriptors(globalThis);
  const counter = { count: 0, current: 0 };
  let now = 0,
    frames = 0,
    enabled = false,
    available = true;
  globalThis.document = { hidden: false };
  globalThis.requestAnimationFrame = (callback) => callback((now += 50));
  t.after(() => {
    for (const key of ['document', 'requestAnimationFrame']) {
      if (prior[key]) Object.defineProperty(globalThis, key, prior[key]);
      else delete globalThis[key];
    }
  });
  const engine = {
    name: 'Test',
    calls: () => 54,
    async present() {},
    setPose() {},
    gpu(value) {
      enabled = value;
      return available ? counter : null;
    },
    draw() {
      if (++frames % 4 === 0) {
        counter.count++;
        counter.current = 2500000;
      }
    },
  };
  const sim = {
    engine,
    reset() {},
    drive: { pose() {} },
    step() {},
    stats: () => ({ width: 1920, height: 1080, webgpu: true, player: { distance: 106 } }),
  };
  const run = (signal) => benchmark(sim, 1, {}, () => {}, signal);
  const signal = { aborted: false };
  const row = await run(signal);
  assert.equal(enabled, false);
  assert.equal(row.frames, 160);
  assert.deepEqual(row.gpu, { samples: 40, p50Ms: 2.5, p95Ms: 2.5 });
  assert.equal(row.cpu.samples, 160);
  available = false;
  assert.equal((await run(signal)).gpu, null);
  await assert.rejects(run({ aborted: true }), /cancelada/);
});
