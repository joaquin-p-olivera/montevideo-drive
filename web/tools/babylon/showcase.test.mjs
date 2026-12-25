import test from 'node:test';
import assert from 'node:assert/strict';
import { shopFittings } from '../../src/babylon/corner-shop.js';
import { canopyProfile } from '../../src/babylon/grove.js';
import { filmProfile } from '../../src/babylon/film.js';
import { wearLayer } from '../../src/babylon/corner-finish.js';
import { glslChunk } from '../../src/babylon/city-material.js';

test('showcase retains Volume effect controls without changing a normal launch', () => {
  assert.equal(filmProfile(new URLSearchParams()), null);
  assert.deepEqual(
    filmProfile(new URLSearchParams('rivera=showcase&filmOff=sky')),
    filmProfile(new URLSearchParams('rivera=volume&filmOff=sky'))
  );
});

test('fittings stay beneath the existing returns and avoid the measured centre display', () => {
  const printed = [];
  const sides = new Set();
  shopFittings(
    (side, kind, color, x, y, z, w, h, d) => {
      assert.ok([color, x, y, z, w, h, d].every(Number.isFinite));
      assert.ok(w > 0 && h > 0 && d > 0);
      assert.ok(z + d / 2 <= 0.81);
      sides.add(side);
    },
    (cell, x, y, z, w, h) => {
      assert.ok(x + w / 2 < 11.85 || x - w / 2 > 14.6);
      assert.ok(y - h / 2 > 0.4 && y + h / 2 < 2.8 && z < 0.25);
      printed.push(cell);
    }
  );
  assert.deepEqual(printed, [0, 1, 2, 3]);
  assert.equal(sides.size, 2);
});

test('weathering remains local and translates into both shader dialects', () => {
  assert.equal(wearLayer('sky'), null);
  for (const kind of ['sidewalk', 'road', 'curb', 'trim', 'lime']) {
    const source = wearLayer(kind);
    assert.match(source, /vicinity/);
    assert.doesNotMatch(glslChunk(source), /vec[234]f|fragmentInputs\.|let |var |\bselect\(/);
  }
});

test('sprays share a stable envelope and keep the trunk anchor', () => {
  const p = [0, 0, 0, 0.55, 0.35, -0.32, 0.55, 0.35, -0.32];
  canopyProfile({ positions: p });
  assert.deepEqual(p.slice(0, 3), [0, 0, 0]);
  assert.deepEqual(p.slice(3, 6), p.slice(6));
  assert.ok(p[3] > 0.55 && p[3] <= 0.55 * 1.26);
});
