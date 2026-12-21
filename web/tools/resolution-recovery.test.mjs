import assert from 'node:assert/strict';
import test from 'node:test';
import { DynamicResolution, FrameMeter } from '../src/frame-budget.js';

function replay(initial = 0.55, ultra = true, max = 2) {
  let ratio = initial;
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
    budget,
    changes,
    scale: () => ratio,
    // Use the actual animation intervals, including slow frames above 50 ms.
    run(seconds, fps) {
      for (let i = 0; i < seconds * fps; i++) budget.update(1 / fps);
    },
  };
}

test('Ultra recovers below CSS resolution at 40 FPS and cuts promptly at 17 FPS', () => {
  const r = replay();
  r.run(8, 17);
  r.run(2, 40);
  assert.equal(r.changes.length, 0);
  r.run(1, 40);
  assert.ok(Math.abs(r.scale() - 0.58) < 1e-6);
  r.run(5, 40);
  assert.equal(r.changes.length, 1);
  r.run(1, 40);
  assert.ok(Math.abs(r.scale() - 0.61) < 1e-6);
  r.run(1, 17);
  assert.equal(r.scale(), 0.55);
  r.run(12, 40);
  assert.equal(r.changes.length, 3);
  r.run(3, 40);
  assert.equal(r.changes.length, 4);
});

test('oscillating cost or a recurrent long frame prevents upward probes', () => {
  const r = replay();
  for (let i = 0; i < 12; i++) {
    r.run(2, 40);
    // A one-second window still averaging 40 FPS with one 64 ms stall.
    for (let n = 0; n < 39; n++) r.budget.update(0.024);
    r.budget.update(0.0641);
  }
  r.run(10, 32);
  assert.equal(r.changes.length, 0);
  r.run(2, 40);
  r.budget.reset();
  r.run(1, 40);
  assert.equal(r.changes.length, 0);
});

test('a pixel-bound 40 FPS scene settles above the floor without oscillation', () => {
  const r = replay();
  for (let n = 0; n < 3000; n++) r.budget.update((r.scale() / 0.55) ** 2 / 40);
  assert.equal(r.changes.length, 1);
  assert.ok(40 * (0.55 / r.scale()) ** 2 > 35);
});

test('only the fast path supersamples and non-Ultra retains its old policy', () => {
  const r = replay();
  r.run(100, 40);
  assert.equal(r.scale(), 1);
  r.run(3, 60);
  assert.equal(r.scale(), 1.05);
  const capped = replay(0.55, true, 0.56);
  capped.run(30, 40);
  assert.deepEqual(capped.changes, [0.56]);
  const high = replay(0.6, false);
  high.run(20, 40);
  assert.equal(high.changes.length, 0);
  high.run(3, 60);
  assert.equal(high.scale(), 0.65);
});

test('one stall does not reallocate Ultra targets or disappear from F3', () => {
  for (const before of [0, 15, 29]) {
    for (const stall of [0.15, 2.5]) {
      const r = replay(0.6);
      r.run(before / 30, 30);
      r.budget.update(stall);
      r.run(2, 30);
      assert.deepEqual(r.changes, []);
      assert.equal(r.budget.pressure, false);
    }
  }
  const meter = new FrameMeter();
  meter.sample(0.025);
  assert.equal(meter.sample(2.5).p95Ms, 2500);
});

test('a stall just after recovery holds the new scale and interrupts further probes', () => {
  const r = replay();
  r.run(3, 40);
  const recovered = r.scale();
  r.run(2, 60);
  r.budget.update(2.5);
  r.run(3, 60);
  assert.equal(r.scale(), recovered);
  assert.equal(r.changes.length, 1);
  r.run(1, 60);
  assert.ok(r.scale() > recovered);
});

test('pressure survives the floor and clears only on smooth recovery or reset', () => {
  const r = replay(0.6);
  r.run(1, 17);
  assert.equal(r.scale(), 0.55);
  assert.equal(r.budget.pressure, true);
  r.run(3, 32);
  assert.equal(r.budget.pressure, true);
  r.budget.update(2.5);
  r.run(1, 40);
  assert.equal(r.budget.pressure, true);
  r.run(2, 36);
  assert.equal(r.budget.pressure, false);
  r.run(2, 17);
  assert.equal(r.budget.pressure, true);
  assert.equal(r.changes.length, 1);
  r.budget.reset();
  assert.equal(r.budget.pressure, false);
});

test('repeated stalls still reduce quality and non-Ultra keeps its old policy', () => {
  const r = replay(1);
  // Two slow frames amidst otherwise steady 40 FPS.
  r.run(0.25, 40);
  r.budget.update(0.25);
  r.run(0.25, 40);
  r.budget.update(0.25);
  assert.ok(r.scale() < 1);
  assert.equal(r.budget.pressure, true);
  const high = replay(1, false);
  high.budget.update(2.5);
  assert.equal(high.scale(), 0.9);
  assert.equal(high.budget.pressure, false);
});
