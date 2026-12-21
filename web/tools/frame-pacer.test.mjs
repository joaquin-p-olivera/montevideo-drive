import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer, GAME_FPS, gameQuality } from '../src/frame-pacer.mjs';

test('frame limits follow the display clock without discarding elapsed time', () => {
  for (const hz of [24, 60, 90, 120, 144, 165]) {
    const limit = GAME_FPS;
    const pacer = new FramePacer();
    let frames = 0,
      elapsed = 0;
    assert.equal(pacer.sample(0), 0);
    for (let i = 1; i <= hz * 10; ++i) {
      const t = Math.round((i * 10000) / hz) / 10;
      const dt = pacer.sample(t);
      if (dt === null) continue;
      assert.ok(dt > 0);
      elapsed += dt;
      frames++;
    }
    assert.equal(frames, Math.min(hz, limit) * 10, limit + ' FPS at ' + hz + ' Hz');
    assert.ok(Math.abs(elapsed - 10) < 1e-6);
  }
});

test('a stall reaches diagnostics once, with no catch-up burst', () => {
  const pacer = new FramePacer();
  pacer.sample(0);
  assert.equal(pacer.sample(16.7), null);
  assert.equal(pacer.sample(847), 0.847);
  assert.equal(pacer.sample(863.7), null);
  assert.ok(pacer.sample(880.3) > 0.033);
});

test('pause and resume discard hidden time, legacy settings cannot uncap the loop', () => {
  const pacer = new FramePacer();
  pacer.sample(0);
  pacer.reset();
  assert.equal(pacer.sample(900000), 0);
  assert.equal(pacer.sample(900016), null);
  pacer.reset(0);
  assert.equal(pacer.sample(900017), 0);
  assert.equal(pacer.sample(900023), null);
});

test('desktop stays Ultra at 30 FPS regardless of URL or a restored quality', () => {
  assert.equal(GAME_FPS, 30);
  for (const query of [
    '',
    'quality=low&fps=60',
    'quality=medium&fps=45',
    'quality=high&fps=0',
    'quality=bogus',
    'test=0&quality=low',
    'test=1&quality=unknown',
  ]) {
    assert.equal(gameQuality(new URLSearchParams(query), false), 'ultra');
  }
  for (const quality of ['low', 'medium', 'high', 'ultra']) {
    assert.equal(gameQuality(new URLSearchParams({ test: 1, quality }), false), quality);
  }
  assert.equal(gameQuality(new URLSearchParams(), true), 'medium');
});

test('continuing an older game keeps the saved vehicle and weather while upgrading to Ultra', async () => {
  const { createGameSave, applyPreferences } = await import('../src/game-save.mjs');
  const params = new URLSearchParams();
  const data = {
    version: 1,
    mode: 'car',
    car: { x: 0, y: 0, heading: 0 },
    quality: 'low',
    vehicle: 'suv',
    weather: 'wet',
    hour: 18,
  };
  const storage = { getItem: () => JSON.stringify(data) };
  const game = createGameSave(params, storage);
  assert.ok(game.saved);
  applyPreferences(params, game.saved);
  assert.equal(gameQuality(params, false), 'ultra');
  assert.equal(params.get('vehicle'), 'suv');
  assert.equal(params.get('weather'), 'wet');
  assert.equal(params.get('hour'), '18');
});
