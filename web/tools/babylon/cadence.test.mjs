import test from 'node:test';
import assert from 'node:assert/strict';
import { cadence } from '../../src/babylon/cadence.js';
for (const hz of [60, 75, 90, 120, 144, 165]) {
  test('30 FPS on ' + hz + ' Hz without accumulated drift', () => {
    const clock = cadence();
    let frames = 0;
    for (let i = 0; i < hz * 10; i++) if (clock.ready((i * 1000) / hz, 30)) frames++;
    assert.equal(frames, 300);
  });
}
test('no burst after stalls, resume presents immediately and free mode passes through', () => {
  const clock = cadence();
  assert.ok(clock.ready(0, 30));
  assert.ok(clock.ready(700, 30));
  assert.ok(!clock.ready(717, 30));
  clock.reset();
  assert.ok(clock.ready(718, 30));
  assert.ok(clock.ready(719, 0));
});
