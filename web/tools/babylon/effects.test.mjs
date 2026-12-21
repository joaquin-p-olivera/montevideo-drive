import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisons } from '../../src/babylon/effects.js';
test('effect comparison has matching controls and isolates one change per run', () => {
  const s = Object.freeze({
    ssr: false,
    wet: true,
    planar: true,
    aa: true,
    bloom: true,
    shadows: true,
    bounce: true,
    ao: true,
  });
  const rows = comparisons(s);
  assert.equal(rows.length, 9);
  assert.deepEqual(rows[0].style, s);
  assert.deepEqual(rows.at(-1).style, s);
  for (const { style } of rows.slice(1, -1))
    assert.equal(Object.keys(s).filter((k) => style[k] !== s[k]).length, 1);
  const dry = comparisons({ ...s, wet: false, night: true });
  assert.equal(dry.length, 7);
  assert.ok(dry.every((r) => r.style.bounce && r.style.planar));
});
