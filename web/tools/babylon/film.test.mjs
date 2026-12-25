import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmProfile, filmStrip, groups } from '../../src/babylon/film.js';
const parse = (query) => filmProfile(new URLSearchParams(query));
test('Film can isolate and disable individual groups without changing Street', () => {
  assert.equal(parse('rivera=street&filmOnly=sky'), null);
  assert.equal(parse(''), null);
  assert.equal(groups.length, 8);
  assert.ok(Object.values(parse('rivera=film')).every(Boolean));
  const selected = parse('rivera=film&filmOnly=glass,trees&filmOff=trees');
  assert.deepEqual(
    groups.filter((k) => selected[k]),
    ['glass']
  );
});
test('The grading strip has a monotone neutral axis and correct RGB slice order', () => {
  const lut = filmStrip();
  assert.equal(lut.length, 32 ** 3 * 4);
  const rgb = (x, y, z) => lut.slice(4 * (x + 32 * z + 1024 * y), 4 * (x + 32 * z + 1024 * y) + 3);
  for (let i = 1; i < 32; i++) assert.ok(rgb(i, i, i).every((c, k) => c > rgb(i - 1, i - 1, i - 1)[k]));
  for (const [i, primary] of [
    [31, 0, 0],
    [0, 31, 0],
    [0, 0, 31],
  ].entries())
    assert.ok(rgb(...primary)[i] > 210);
  assert.ok(rgb(0, 0, 0)[2] > rgb(0, 0, 0)[0]);
  assert.ok(rgb(31, 31, 31)[0] > rgb(31, 31, 31)[2]);
});
