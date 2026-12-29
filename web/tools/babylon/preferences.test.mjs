import test from 'node:test';
import assert from 'node:assert/strict';
import { driveSize, persist, preferences } from '../../src/babylon/preferences.js';

test('quality fits inside the selected box without stretching or upscaling', () => {
  assert.deepEqual(driveSize(2560, 1440, 1080), [1920, 1080]);
  assert.deepEqual(driveSize(3440, 1440, 1080), [1920, 804]);
  assert.deepEqual(driveSize(1600, 783, 1080), [1600, 783]);
  assert.deepEqual(driveSize(2560, 1440, 0), [2560, 1440]);
});
test('remember graphics only, validate settings, tolerate blocked storage', () => {
  let data = 'broken';
  const storage = () => ({ setItem: (_, v) => (data = v), getItem: () => data });
  const defaults = { cap: 30, height: 1080, level: 1 };
  assert.deepEqual(preferences(storage), defaults);
  persist(storage, { height: 720, level: 3, cap: 0, ssr: false, night: true, storm: true });
  assert.deepEqual(preferences(storage), { height: 720, level: 3, cap: 0, ssr: false });
  persist(storage, { height: 2, level: 98, cap: '60', ao: 0 });
  assert.deepEqual(preferences(storage), defaults);
  const blocked = () => {
    throw Error('blocked');
  };
  persist(blocked, defaults);
  assert.deepEqual(preferences(blocked), defaults);
});

test('adaptive resolution respects sustained load, pauses and the configured ceiling', async () => {
  const { adaptiveScale } = await import('../../src/babylon/cadence.js');
  const s = adaptiveScale();
  function run(seconds, fps) {
    for (let i = 0; i < seconds * fps; i++) s.update(1 / fps, 30);
  }
  run(5, 30);
  assert.equal(s.ratio, 1);
  s.update(2, 30);
  run(1, 20);
  assert.equal(s.ratio, 1);
  run(2, 20);
  assert.equal(s.ratio, 0.9);
  run(12, 15);
  assert.equal(s.ratio, 0.7);
  run(5, 30);
  assert.equal(s.ratio, 0.7);
  run(6, 30);
  assert.equal(s.ratio, 0.8);
  s.reset();
  assert.equal(s.ratio, 1);
});

test('spatial AA is opt-in and can run independently of FXAA', () => {
  let data;
  const storage = () => ({ setItem: (_, v) => (data = v), getItem: () => data });
  assert.equal(preferences(storage).msaa, undefined);
  persist(storage, { aa: false, msaa: true });
  assert.equal(preferences(storage).aa, false);
  assert.equal(preferences(storage).msaa, true);
});

test('HiDPI experiment is opt-in, bounded and respects the quality box', () => {
  assert.deepEqual(driveSize(1470, 758, 1080), [1470, 758]);
  assert.deepEqual(driveSize(1470, 758, 1080, 2), [1838, 948]);
  assert.deepEqual(driveSize(1920, 1080, 1080, 2), [1920, 1080]);
  assert.deepEqual(driveSize(1200, 800, 1080, 0.9), [1200, 800]);
});

test('car detail persists independently of overall quality and falls back to medium', async () => {
  const { gameSession } = await import('../../src/babylon/session.js');
  const store = new Map();
  const storage = () => ({
    getItem: (key) => store.get(key),
    setItem: (key, value) => store.set(key, value),
  });
  const load = () => gameSession(new URLSearchParams(), storage);
  const { session, settings } = load();
  assert.equal(settings.carDetail, 1);
  for (const value of [2, 0, 3]) {
    settings.carDetail = value;
    session.remember();
    const next = load();
    assert.equal(next.settings.carDetail, value === 3 ? 1 : value);
    assert.equal(next.session.level, session.level);
  }
  assert.equal(gameSession(new URLSearchParams('test'), storage).settings.carDetail, 1);
});
