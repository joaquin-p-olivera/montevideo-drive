import assert from 'node:assert/strict';
import test from 'node:test';
import { irradianceField } from '../../src/irradiance-field.mjs';

test('Diagonal receivers see reflected light, with no row wrap or residual night shade', () => {
  const roofTop = new Uint8Array(169);
  roofTop[6 * 13 + 6] = 10;
  const g = { nx: 13, ny: 13, cell: 2, roofTop, height: new Float32Array(169) };
  const base = irradianceField(g, []);
  const field = irradianceField(g, [], null, true);
  const sun = { x: 0.8, y: 0.6, z: 0 };
  field.update(sun);
  base.update(sun);
  const corner = 4 * (9 * 13 + 9);
  assert.ok(field.data[corner] > base.data[corner]);
  assert.ok(field.data[4 * (6 * 13 + 4) + 3] > 120);
  assert.equal(field.data[corner + 3], 0);
  field.update({ ...sun, y: -1 });
  assert.ok(field.data.every((v) => v === 0));
  roofTop.fill(0);
  roofTop[6 * 13] = 10;
  const edge = irradianceField(g, [], null, true);
  edge.update({ ...sun, x: -0.8 });
  assert.equal(edge.data[4 * (6 * 13 - 1)], Math.round(255 * 0.6 * 0.51));
});
