import assert from 'node:assert/strict';
import test from 'node:test';
import { Mission } from '../src/mission.mjs';

const job = Object.freeze({ id: 'rivera' });
const waiting = { near: true, stopped: true };
const moving = { near: true, stopped: false };
const away = { near: false, stopped: true };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' vs ' + expected);

test('pickup and drop-off each require a half-second hold and 2.5 seconds of transfer', () => {
  const m = new Mission();
  assert.equal(m.phase, 'idle');
  assert.equal(m.job, null);
  assert.equal(m.start(job), true);
  assert.equal(m.update(8, moving), 'pickup');
  assert.equal(m.update(0.49, waiting), 'pickup');
  assert.equal(m.update(0.01, waiting), 'boarding');
  assert.equal(m.progress, 0);
  assert.equal(m.update(1.25, waiting), 'boarding');
  close(m.progress, 0.5);
  assert.equal(m.update(1.25, waiting), 'ride');
  assert.equal(m.progress, 0);
  assert.equal(m.elapsed, 0);
  assert.equal(m.update(16, away), 'ride');
  assert.equal(m.update(0.5, waiting), 'exiting');
  assert.equal(m.update(1.25, waiting), 'exiting');
  close(m.progress, 0.5);
  assert.equal(m.update(1.25, waiting), 'complete');
  assert.equal(m.progress, 1);
  assert.equal(m.elapsed, 16.5);
  assert.equal(m.job, job);
});

for (const [reason, input] of [
  ['leaving the stop', away],
  ['moving', moving],
]) {
  test(reason + ' breaks the hold and rewinds an unfinished transfer at either stop', () => {
    const m = new Mission();
    m.start(job);
    for (const [before, during, after] of [
      ['pickup', 'boarding', 'ride'],
      ['ride', 'exiting', 'complete'],
    ]) {
      m.update(0.4, waiting);
      m.update(0.1, input);
      assert.equal(m.update(0.4, waiting), before);
      assert.equal(m.update(2.5, waiting), during);
      close(m.progress, 0.96);
      assert.equal(m.update(0.1, input), before);
      assert.equal(m.progress, 0);
      assert.equal(m.update(0.49, waiting), before);
      assert.equal(m.update(2.51, waiting), after);
    }
  });
}

test('only cancelled jobs retry, with a clean clock and the same job', () => {
  for (const seconds of [0, 1, 3, 4]) {
    const m = new Mission();
    assert.equal(m.cancel(), false);
    assert.equal(m.retry(), false);
    assert.equal(m.start(null), false);
    m.start(job);
    m.update(Math.min(3, seconds), waiting);
    if (seconds >= 3) m.update(5, moving);
    if (seconds > 3) m.update(1, waiting);
    assert.equal(m.start({}), false);
    assert.equal(m.retry(), false);
    assert.equal(m.cancel(), true);
    assert.equal(m.cancel(), false);
    const elapsed = m.elapsed;
    assert.equal(m.update(20, waiting), 'cancelled');
    assert.equal(m.elapsed, elapsed);
    assert.equal(m.progress, 0);
    assert.equal(m.retry(), true);
    assert.equal(m.phase, 'pickup');
    assert.equal(m.job, job);
    assert.equal(m.elapsed, 0);
    m.cancel();
    const replacement = { id: 'solano' };
    assert.equal(m.start(replacement), true);
    assert.equal(m.job, replacement);
  }
});

test('completion is observed once, remains terminal and permits a fresh job', () => {
  for (const fps of [30, 60, 120, 144]) {
    const m = new Mission();
    m.start(job);
    let completions = 0;
    for (let i = 0; i < 20 * fps; i++) {
      const before = m.phase;
      m.update(1 / fps, i >= 3 * fps && i < 10 * fps ? moving : waiting);
      if (before !== m.phase && m.phase === 'complete') completions++;
      assert.ok(m.progress >= 0 && m.progress <= 1);
    }
    assert.equal(completions, 1);
    close(m.elapsed, 7.5);
    assert.equal(m.cancel(), false);
    assert.equal(m.retry(), false);
    assert.equal(m.start({ id: 'new' }), true);
    assert.equal(m.progress, 0);
    assert.equal(m.elapsed, 0);
    m.reset();
    assert.equal(m.job, null);
    assert.equal(m.phase, 'idle');
  }
});

test('a long frame cannot confirm two different stops and invalid deltas are ignored', () => {
  const m = new Mission();
  m.start(job);
  assert.equal(m.update(8, waiting), 'ride');
  assert.equal(m.elapsed, 5);
  for (const dt of [0, -1, NaN, Infinity]) assert.equal(m.update(dt, waiting), 'ride');
  assert.equal(m.update(0.75, waiting), 'exiting');
  close(m.progress, 0.1);
  assert.equal(m.elapsed, 5.5);
  assert.equal(m.update(9, waiting), 'complete');
  assert.equal(m.elapsed, 5.5);
});
