import { bladeHeight } from '../../src/babylon/grass.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motionSample } from '../../src/babylon/rivera-motion.js';
import { canopyAccess } from '../../src/babylon/street-surface.js';

const sample = (prev, x, speed = 30, mode = 'drive', z = 1) =>
  motionSample(prev, [x, 1, 3], [x, 1, 3 + z], mode, speed);

test('camera cuts and mode transitions discard history and shutter', () => {
  const first = sample(null, 0);
  const next = sample(first, 0.8);
  for (const shot of [
    first,
    sample(next, 5),
    sample(next, 0.81, 12, 'drive', -1),
    sample(next, 0.9, 22, 'drone'),
  ]) {
    assert.equal(shot.factor, 1);
    assert.equal(shot.pixels, 0);
  }
  assert.equal(next.pixels, 2.25);
  assert.ok(next.factor < 1 && next.factor > 0.28);
});

test('a fixed observer stays sharp, peripheral blur ramps only for driving', () => {
  for (const mode of ['drive', 'walk', 'drone']) {
    const start = sample(null, 0, 20, mode);
    const still = sample(start, 0, 20, mode);
    assert.equal(still.pixels, 0);
    assert.equal(still.factor, 0.28);
    assert.equal(sample(start, 0.1, 10, mode).pixels, 0);
    assert.equal(sample(start, 0.2, -19, mode).pixels, mode === 'drive' ? 1.125 : 0);
  }
});

test('irregular canopy preserves road wear, existing contacts, extent and order', () => {
  const trees = [
    [1, 2, 0, 7, 3],
    [-2, 1, 0, 5, 2],
  ];
  function bake(enabled, stands = trees) {
    const bytes = new Uint8Array(60 * 60 * 2).fill(13);
    canopyAccess({ width: 60, height: 60, bytes }, [20, 20], stands, enabled);
    return bytes;
  }
  const base = bake(false),
    changed = bake(true);
  assert.deepEqual(base, bake(undefined));
  assert.notDeepEqual(base, changed);
  assert.deepEqual(changed, bake(true, trees.slice().reverse()));
  assert.ok(changed.every((v, i) => (i % 2 || i < 60 ? v === 13 : v >= 13)));
});

test('each grass subset tapers at its own boundary without a singular matrix', () => {
  for (const limit of [13, 20, 30]) {
    assert.equal(bladeHeight(limit - 6, limit), 1);
    assert.ok(bladeHeight(limit - 3, limit) < 1);
    assert.ok(bladeHeight(limit - 3, limit) > bladeHeight(limit, limit));
    assert.ok(bladeHeight(limit, limit) > 0);
  }
});

test('a turn trusts new pixels more than a straight at equal speed', () => {
  const first = sample(null, 0);
  const straight = sample(first, 0.6);
  const turning = motionSample(first, [0.6, 1, 3], [0.63, 1, 4], 'drive', 30);
  assert.ok(turning.factor > straight.factor && turning.factor < 1);
});
