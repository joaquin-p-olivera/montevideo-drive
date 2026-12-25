import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { matchedElevations } from '../../src/solano.js';
import { streetElevations } from '../../src/babylon/street-elevations.js';

const read = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
const ground = new Ground(city);
const covered = new Set(matchedElevations(city).rows.map((row) => row[0]));

test('Stepped wings remain anchored, have finite UVs and shade all reveals', () => {
  const surfaces = new Set();
  function face(kind, shade, ...points) {
    surfaces.add(kind);
    assert.ok([shade.r, shade.g, shade.b].every(Number.isFinite));
    for (const p of points) assert.ok(p.length === 5 && p.every(Number.isFinite));
    const [a, b, c] = points;
    const [x, y, z] = b.map((v, i) => v - a[i]);
    const [u, v, w] = c.map((n, i) => n - a[i]);
    assert.ok(Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) > 1e-6);
  }
  const normal = streetElevations(city, ground, face, covered);
  assert.equal(normal.streetBalconies, 8);
  const volume = streetElevations(city, ground, face, covered, true);
  assert.equal(volume.setbackPanels, 8);
  assert.equal(volume.fittedWindows, normal.streetWindows);
  assert.equal(volume.galleryReturns, normal.streetBalconies * 2);
  assert.ok(normal.streetWindows >= 60);
  assert.deepEqual([...surfaces].sort(), ['brick', 'plaster', 'residential-pane', 'trim']);
  const masked = streetElevations({ ...city, accessMask: () => true }, ground, face, covered);
  assert.ok(masked.streetWindows < normal.streetWindows);
  const missing = streetElevations(
    { ...city, arrays: { wall_bld: [] } },
    ground,
    () => assert.fail(),
    covered
  );
  assert.equal(missing.streetWindows, 0);
});

import { pavementGrain } from '../../src/babylon/street-surface.js';
test('survey grain flips north, rejects chroma and preserves the tyre field', () => {
  const rgba = new Uint8Array(4 * 9 * 9).fill(115);
  const data = new Uint8Array(2 * 9 * 9).fill(16);
  const primary = 9 * 2 + 4;
  rgba.fill(147, 4 * primary, 4 * primary + 3);
  rgba[(9 * 4 + 3) * 4 + 1] = 176;
  pavementGrain(rgba, 9, 9, data);
  assert.ok(data[(6 * 9 + 4) * 2] > 16);
  assert.equal(data[(2 * 9 + 4) * 2], 16);
  assert.equal(data[(4 * 9 + 3) * 2], 16);
  assert.ok(data.every((v, i) => i % 2 === 0 || v === 16));
});

import { masonryField } from '../../src/babylon/street-masonry.js';
test('Mineral upsampling wraps at the seam and keeps stone and scan independent', () => {
  const base = new Uint8Array(256 * 256 * 4).fill(90);
  for (let i = 0; i < 256; i++) base[4 * (i * 256 + 255)] = 170;
  const photo = new Uint8Array(512 * 512 * 4).fill(160);
  photo[4] = 10;
  const result = masonryField(base, photo, 512);
  assert.deepEqual([...result.slice(0, 8)], [110, 90, 90, 128, 90, 90, 90, 0]);
});

import { canopyAccess } from '../../src/babylon/street-surface.js';
test('Canopy occlusion respects north, grade contacts and tyre tracks', () => {
  const mask = { width: 9, height: 9, bytes: new Uint8Array(162).fill(4) };
  mask.bytes[2 * (6 * 9 + 3)] = 240;
  canopyAccess(
    mask,
    [9, 9],
    [
      [0, 2, 0, 8, 2],
      [30, 0, 0, 9, 3],
    ]
  );
  assert.equal(mask.bytes[2 * (6 * 9 + 3)], 240);
  assert.equal(mask.bytes[2 * (2 * 9 + 4)], 4);
  assert.equal(mask.bytes[2 * (6 * 9 + 4)], 58);
  assert.ok(mask.bytes.every((v, i) => i % 2 === 0 || v === 4));
});
