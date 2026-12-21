import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profiles, checkProfile, diagnostics } from '../../src/babylon/profiles.js';
import { benchmark } from '../../src/babylon/stress.js';

test('all five GPU loads verify actual extent, traffic and three independent laps', async (t) => {
  const old = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    for (const key of ['document', 'requestAnimationFrame']) {
      if (old[key]) Object.defineProperty(globalThis, key, old[key]);
      else delete globalThis[key];
    }
  });
  let now = 0;
  globalThis.document = { hidden: false };
  globalThis.requestAnimationFrame = (callback) => callback((now += 20));
  const engine = {
    name: 'fake',
    present: async () => {},
    calls: () => 100,
    setPose() {},
    draw() {},
    gpu: () => null,
  };
  let distance,
    resets = 0;
  const drive = { pose() {}, state: () => ({ distance }) };
  for (const [i, p] of profiles.entries()) {
    const sim = {
      drive,
      engine,
      step: () => (distance += 0.22),
      reset: () => {
        distance = 0;
        resets++;
      },
      stats: () => ({ ...p, player: drive.state() }),
    };
    const r = await benchmark(sim, i, { integral: true, fixed: true }, () => {}, {});
    assert.equal(r.durationMs, 24000);
    assert.equal(r.completed, true);
    assert.equal(r.lapsM.length, 3);
    assert.equal(r.p99Ms, 20);
    assert.equal(r.gpu, null);
    assert.throws(() => checkProfile(i, { ...p, cars: p.cars - 1 }));
    assert.throws(() => checkProfile(i, { ...p, width: 1280 }));
  }
  assert.equal(resets, 15);
  assert.equal(diagnostics([10000], [0]).completed, false);
});

test('quality measures a paced 1080p run even with the Extrema population', async (t) => {
  const old = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    for (const key of ['document', 'requestAnimationFrame']) {
      if (old[key]) Object.defineProperty(globalThis, key, old[key]);
      else delete globalThis[key];
    }
  });
  let clock = 0,
    distance = 0;
  globalThis.document = { hidden: false };
  globalThis.requestAnimationFrame = (callback) => callback((++clock * 1000) / 60 + (clock > 300 ? 150 : 0));
  const engine = { present: async () => {}, calls: () => 100, setPose() {}, draw() {}, gpu: () => null };
  const drive = { pose() {}, state: () => ({ distance }) };
  const sim = {
    drive,
    engine,
    step: () => (distance += 0.22),
    reset: () => {
      distance = 0;
    },
    stats: () => ({ ...profiles[3], width: 1920, height: 1080, player: drive.state() }),
  };
  const r = await benchmark(sim, 3, { integral: true, fixed: true, targetFps: 30 }, () => {}, {});
  assert.ok(r.fps > 29 && r.fps < 30);
  assert.equal(r.completed, true);
  assert.equal(r.stalls.length, 1);
  assert.equal(r.stalls[0].restarting, false);
  assert.ok(r.stalls[0].gapMs >= 150);
  sim.stats = () => profiles[3];
  await assert.rejects(
    benchmark(sim, 3, { integral: true, fixed: true, targetFps: 30 }, () => {}, {}),
    /width/
  );
});
