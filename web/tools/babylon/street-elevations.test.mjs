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
  assert.ok(normal.streetWindows > 40);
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
