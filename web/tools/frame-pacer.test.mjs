import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer, frameLimit } from '../src/frame-pacer.mjs';

test('frame limits follow the display clock without discarding elapsed time', () => {
  for (const hz of [24, 60, 90, 120, 144, 165]) {
    for (const limit of [0, 30, 45, 60]) {
      const pacer = new FramePacer(limit);
      let frames = 0, elapsed = 0;
      assert.equal(pacer.sample(0), 0);
      for (let i = 1; i <= hz * 10; ++i) {
        const t = Math.round(i * 10000 / hz) / 10;
        const dt = pacer.sample(t);
        if (dt === null) continue;
        assert.ok(dt > 0);
        elapsed += dt;
        frames++;
      }
      assert.equal(frames, Math.min(hz, limit || hz) * 10, limit + ' FPS at ' + hz + ' Hz');
      assert.ok(Math.abs(elapsed - 10) < 1e-6);
    }
  }
});

test('a stall reaches diagnostics once, with no catch-up burst', () => {
  const pacer = new FramePacer(30);
  pacer.sample(0);
  assert.equal(pacer.sample(16.7), null);
  assert.equal(pacer.sample(847), .847);
  assert.equal(pacer.sample(863.7), null);
  assert.ok(pacer.sample(880.3) > .033);
});

test('pause and resume discard hidden time, mode changes immediately reset pacing', () => {
  const pacer = new FramePacer(30);
  pacer.sample(0);
  pacer.reset();
  assert.equal(pacer.sample(900000), 0);
  assert.equal(pacer.sample(900016), null);
  pacer.reset(0);
  assert.equal(pacer.sample(900017), 0);
  assert.equal(pacer.sample(900023), .006);
});

test('default uncapped, saved setting, explicit override and unavailable storage', () => {
  const read = (query, saved) => frameLimit(new URLSearchParams(query), { getItem: () => saved });
  assert.equal(read('', null), 0);
  assert.equal(read('', '30'), 30);
  assert.equal(read('fps=0', '30'), 0);
  assert.equal(read('fps=45', '60'), 45);
  assert.equal(read('fps=60', '30'), 60);
  assert.equal(read('fps=-1', '45'), 45);
  assert.equal(read('', '9999'), 0);
  assert.equal(frameLimit(new URLSearchParams(), { getItem() { throw Error(); } }), 0);
});
