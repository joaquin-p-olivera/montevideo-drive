import test from 'node:test';
import assert from 'node:assert/strict';
import { useRapier, loadPhysicsModule } from '../src/physics-mode.mjs';

test('PC defaults to Rapier while explicit choices work across devices', () => {
  assert.equal(useRapier(new URLSearchParams('quality=high'), false), true);
  assert.equal(useRapier(new URLSearchParams(), true), false);
  for (const mobile of [true, false]) {
    assert.equal(useRapier(new URLSearchParams('physics=js'), mobile), false);
    assert.equal(useRapier(new URLSearchParams('physics=rapier'), mobile), true);
  }
});

test('the selected controller cannot switch when a download finishes too late', async () => {
  let resolve,
    started = false;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const load = loadPhysicsModule(() => pending, 5).then((module) => module.start());
  await assert.rejects(load, /timed out/);
  resolve({
    start: () => {
      started = true;
    },
  });
  await pending;
  assert.equal(started, false);
  await assert.rejects(
    loadPhysicsModule(() => Promise.reject(new Error('offline'))),
    /offline/
  );
  assert.equal(await loadPhysicsModule(async () => 'ready'), 'ready');
});
