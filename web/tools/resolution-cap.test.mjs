import assert from 'node:assert/strict';
import test from 'node:test';
import { DynamicResolution } from '../src/frame-budget.js';
import { FramePacer, GAME_FPS } from '../src/frame-pacer.mjs';

function replay(limit, ultra = true, ratio = 1, max = 2) {
  const changes = [];
  const budget = new DynamicResolution(
    {
      getPixelRatio: () => ratio,
      setPixelRatio: (r) => {
        ratio = r;
      },
    },
    {
      setPixelRatio: (r) => {
        assert.equal(r, ratio);
        changes.push(r);
      },
    },
    max,
    ultra
  );
  return {
    changes,
    budget,
    feed(frames, dt) {
      for (let i = 0; i < frames; ++i) budget.update(dt, limit);
    },
    // A completed timer once per five frames, like F3.
    gpu(seconds, ms, dt = 1 / 30) {
      for (let i = 0; i < seconds * 30; ++i) budget.update(dt, limit, i % 5 === 0 ? ms : null);
    },
  };
}

test('half-refresh on 59.94 Hz and an isolated shop hitch preserve sharpness', () => {
  for (const limit of [0, 30, 45, 60]) {
    const r = replay(limit);
    r.feed(90, 2 / 59.94);
    r.feed(1, 0.847);
    r.feed(90, 2 / 59.94);
    assert.deepEqual(r.changes, []);
    assert.equal(r.budget.pressure, false);
  }
});

test('Eco tolerates scheduling jitter, cuts under load and releases pressure at the cap', () => {
  const r = replay(30);
  // Fifteen minutes of synthetic 29 FPS intervals.
  r.feed(15 * 60 * 29, 1 / 29);
  assert.deepEqual(r.changes, []);
  assert.equal(r.budget.pressure, false);
  r.feed(17, 1 / 17);
  assert.equal(r.budget.pressure, true);
  assert.equal(r.changes.length, 1);
  assert.ok(r.changes[0] < 1);
  r.feed(90, 2 / 59.94);
  assert.equal(r.budget.pressure, false);
  // Even if the clock reports spare headroom, don't supersample in Eco.
  r.feed(600, 1 / 60);
  assert.equal(r.changes.length, 1);
});

test('one near miss uses cheaper passes first, repeated misses reduce pixels gently', () => {
  const r = replay(0);
  r.feed(29, 1 / 29);
  assert.equal(r.budget.pressure, true);
  assert.deepEqual(r.changes, []);
  r.feed(40, 1 / 40);
  assert.equal(r.budget.pressure, false);
  r.feed(29, 1 / 29);
  assert.deepEqual(r.changes, []);
  r.budget.reset();
  r.feed(29, 1 / 29);
  assert.deepEqual(r.changes, []);
  r.feed(29, 1 / 29);
  assert.equal(r.changes.length, 1);
  assert.ok(r.changes[0] > 0.95 && r.changes[0] < 1);
});

test('15 minutes of simulated vsync never cause resolution cuts from pacing alone', () => {
  for (const hz of [59.94, 60, 75, 90, 120, 144, 165]) {
    const r = replay(GAME_FPS, true, 0.98);
    const pacer = new FramePacer();
    for (let i = 0; i < 15 * 60 * hz; ++i) {
      const dt = pacer.sample(Math.round((i * 10000) / hz) / 10);
      if (dt !== null) r.budget.update(dt, GAME_FPS);
    }
    assert.equal(r.budget.pressure, false);
    assert.deepEqual(r.changes, []);
  }
});

test('other capped tiers also ignore one hitch but react to sustained overload', () => {
  for (const limit of [30, 45, 60]) {
    const r = replay(limit, false);
    r.feed(29, 1 / 29);
    r.feed(1, 0.847);
    r.feed(29, 1 / 29);
    assert.deepEqual(r.changes, []);
    r.budget.reset();
    r.feed(42, 1 / 20);
    assert.deepEqual(r.changes, [0.9]);
  }
});

test('Ultra 30 recovers gradually after a cut with sustained GPU headroom', () => {
  const r = replay(30);
  r.feed(120, 1 / 20);
  assert.equal(r.changes.at(-1), 0.55);
  const cuts = r.changes.length;
  r.gpu(1, 17.6); // clears pressure
  r.gpu(5, 17.6);
  assert.equal(r.changes.at(-1), 0.55);
  r.gpu(1, 17.6);
  assert.ok(Math.abs(r.changes.at(-1) - 0.575) < 1e-6);
  r.gpu(120, 17.6, 2 / 59.94);
  assert.equal(r.changes.at(-1), 0.7);
  assert.equal(r.changes.length - cuts, 6);
  const capped = replay(30, true, 0.55, 0.56);
  capped.gpu(120, 10);
  assert.deepEqual(capped.changes, [0.56]);
  for (const r of [replay(30, false, 0.55), replay(30, true, 0.9)]) {
    r.gpu(120, 10);
    assert.deepEqual(r.changes, []);
  }
});

test('absent, invalid, stale or sparse GPU readings never authorize recovery', () => {
  const r = replay(30, true, 0.55);
  for (const cost of [null, 0, NaN, -1, Infinity]) r.gpu(10, cost);
  for (let sec = 0; sec < 12; sec++) {
    for (let i = 0; i < 30; i++) r.budget.update(1 / 30, 30, i < 3 ? 10 : null);
  }
  for (let sec = 0; sec < 12; sec++) {
    r.feed(28, 1 / 30);
    r.budget.update(1 / 30, 30, 8);
    r.budget.update(1 / 30, 30, 8);
  }
  r.gpu(5, 10);
  r.budget.reset();
  r.gpu(5, 10);
  r.feed(30, 1 / 30);
  r.gpu(5, 10);
  assert.deepEqual(r.changes, []);
});

test('Ultra 30 requires smooth delivery and reserves headroom for additional pixels', () => {
  const r = replay(30, true, 0.55);
  r.gpu(30, 19); // 19 * (.575/.55)^2 exceeds the 20 ms target.
  r.gpu(30, 10, 1 / 29);
  // A missed refresh followed by a catch-up frame still averages 30.
  for (let i = 0; i < 12 * 30; i++) r.budget.update(i % 2 ? 1 / 60 : 3 / 60, 30, 10);
  for (let sec = 0; sec < 12; sec++) {
    for (let i = 0; i < 30; i++) r.budget.update(1 / 30, 30, i === 0 ? 32 : 10);
  }
  r.gpu(5, 10);
  r.budget.update(0.8, 30, 10);
  r.gpu(5, 10);
  assert.deepEqual(r.changes, []);
});

test('Ultra 30 returns only recovered pixels on sustained GPU load, then waits', () => {
  const r = replay(30, true, 0.55);
  r.gpu(12, 12);
  r.gpu(1, 28);
  r.gpu(1, 13);
  assert.equal(r.changes.length, 2);
  r.gpu(2, 28);
  assert.ok(Math.abs(r.changes.at(-1) - 0.575) < 1e-6);
  r.gpu(10, 28);
  assert.equal(r.changes.at(-1), 0.55);
  r.gpu(4, 12);
  assert.equal(r.changes.length, 4);
  r.gpu(6, 12);
  assert.equal(r.changes.length, 5);
  r.feed(20, 1 / 20);
  assert.equal(r.changes.at(-1), 0.55);
  assert.equal(r.budget.pressure, true);
});

test('a pixel-bound scene reaches a steady scale within the 20 ms GPU budget', () => {
  for (const hz of [59.94, 60, 75, 90, 120, 144, 165]) {
    const r = replay(30, true, 0.55);
    const pacer = new FramePacer();
    let frame = 0;
    for (let i = 0; i < 120 * hz; i++) {
      const dt = pacer.sample(Math.round((i * 10000) / hz) / 10);
      if (dt === null) continue;
      const cost = 16 * ((r.changes.at(-1) ?? 0.55) / 0.55) ** 2;
      r.budget.update(dt, 30, ++frame % 5 === 0 ? cost : null);
    }
    assert.equal(r.changes.length, 2, 'refresh rate ' + hz);
    assert.ok(Math.abs(r.changes.at(-1) - 0.6) < 1e-6);
  }
});
