import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { fitSpace } from '../../src/babylon/parking.js';
import { distantCity } from '../../src/babylon/horizon.js';
import { ageSidewalk, dampPaving } from '../../src/babylon/ground.js';
import { solar } from '../../src/babylon/solar.js';

test('distant geometry follows the wall survey and leaves the collision raster intact', () => {
  const read = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const ground = new Ground(city);
  const heights = ground.height.slice();
  const walls = city.arrays.wall_pos.slice();
  const layers = new Map();
  let sheet;
  distantCity(city, ground, (key, mesh, matrix, tint, map) => {
    layers.set(key, mesh);
    if (key === 'distant-city') sheet = map;
  });
  assert.equal(sheet.data.length, 128 * 128 * 4);
  assert.ok(sheet.data.some((v) => v < 100));
  const uv = layers.get('distant-city').attributes.uv;
  assert.ok(uv.array.every(Number.isFinite));
  assert.ok(uv.array.some((v) => v > 1));
  assert.ok(
    uv.array.some((v, i) => i % 6 === 0 && v === 0 && uv.array.subarray(i, i + 6).every((n) => n === 0))
  );
  const shell = layers.get('distant-city').attributes.position;
  assert.ok(shell.count > 0 && shell.count < walls.length / 9);
  const xy = new Set();
  for (let i = 0; i < walls.length; i += 3) xy.add(walls[i] + ',' + walls[i + 1]);
  let east = 0;
  for (let i = 0; i < shell.count; i++) {
    assert.ok(xy.has(shell.getX(i) + ',' + -shell.getZ(i)));
    if (shell.getX(i) > 400 && shell.getY(i) > 30) east++;
  }
  assert.ok(east > 0);
  assert.ok(layers.get('distant-land').attributes.position.count < heights.length / 10);
  assert.equal(layers.get('open-water').index.count, 6);
  assert.deepEqual(heights, ground.height);
  assert.deepEqual(walls, city.arrays.wall_pos);
  const transmission = (d) => Math.exp(-((solar(12).density * d) ** 2));
  assert.ok(transmission(400) > 0.3 && transmission(685) < 0.09);
});

test('parking adjustments keep the whole body on asphalt and out of active lanes', () => {
  const lanes = [{ x: 0, y: 0, dx: 1, dy: 0, length: 40 }];
  const body = vehicleBody(6, -1.6, 0, 'sedan');
  const fitted = fitSpace(body, lanes, () => 0);
  assert.ok(fitted && fitted.y < body.y && Math.abs(fitted.y - body.y) <= 0.72);
  assert.equal(fitted.x, body.x);
  assert.equal(fitted.heading, body.heading);
  assert.equal(
    fitSpace(body, lanes, (x, y) => (y < -2.5 ? undefined : 0)),
    null
  );
  assert.equal(
    fitSpace(body, lanes, (x) => (x < 5 ? undefined : 0)),
    null
  );
  assert.equal(
    fitSpace({ ...body, y: 0 }, lanes, () => 0),
    null
  );
  assert.equal(fitSpace(body, lanes, undefined), null);
  assert.equal(fitSpace(fitted, lanes, undefined), fitted);
  assert.equal(body.y, -1.6);
});

test('street joints collect sediment and wet surfaces recover their dry response', () => {
  const n = 288;
  const p = new Uint8ClampedArray(n * n * 4).fill(155);
  const orm = new Uint8ClampedArray(p.length).fill(196);
  const field = new Uint8ClampedArray(p.length).fill(3);
  const dark = p.slice(),
    rough = orm.slice();
  ageSidewalk(p, orm, field, n);
  ageSidewalk(dark, rough, field.fill(116), n);
  const center = 4 * (n * 8 + 8),
    rim = center - 28;
  assert.ok(dark[rim] / p[rim] < dark[center] / p[center]);
  assert.ok(orm[rim - 4] < orm[center]);
  assert.ok(rough[center + 1] < orm[center + 1]);
  const tile = {
    albedoColor: {
      set(...rgb) {
        this.rgb = rgb;
      },
    },
  };
  const materials = new Map([['sidewalk', tile]]);
  dampPaving(materials, false);
  const dry = tile.roughness;
  dampPaving(materials, true);
  assert.ok(tile.roughness < dry);
  dampPaving(materials, false);
  assert.equal(tile.roughness, dry);
});
