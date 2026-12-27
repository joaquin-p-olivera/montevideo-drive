import test from 'node:test';
import assert from 'node:assert/strict';
import { cadence, trafficSteps } from '../../src/babylon/cadence.js';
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

test('traffic does not double its work on the rounded 30 Hz frame', () => {
  for (const ms of [0, 16.67, 33.3, 33.4, 34]) assert.equal(trafficSteps(ms / 1000), 1);
  assert.equal(trafficSteps(0.05), 2);
  assert.equal(trafficSteps(0.0667), 2);
  assert.equal(trafficSteps(0.1), 3);
});
