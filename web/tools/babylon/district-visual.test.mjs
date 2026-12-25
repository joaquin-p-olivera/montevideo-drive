import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { aggregate } from '../../src/babylon/ground.js';
import { Fleet } from '../../src/babylon/fleet.js';
import { stoneField, verdiBand, verdiReturns } from '../../src/babylon/verdi-material.js';

test('district sedan LOD caps dense groups and keeps the distance hysteresis', () => {
  const cars = new Fleet({ detail: {}, far: {}, districtLod: true }, Array(6).fill(0xffccaa));
  function show(locations) {
    locations.forEach((x, i) => cars.setPose(i, x, 0, 0, 0, { x: 0, y: 0, z: 0 }));
    cars.commit();
    return cars.batches.map((b) => b.body.count);
  }
  assert.deepEqual(show([5, 7, 8, 9, 26, 80]), [2, 1, 3]);
  assert.deepEqual(show([28, 31, 65, 12, 24, 52]), [2, 2, 2]);
  assert.deepEqual(show([29, 29, 29, 29, 29, 29]), [6, 0, 0]);
});

test('photographic inserts require their measured chords and leave surveyed doorways clear', () => {
  const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
  const ground = new Ground(city);
  const kinds = [];
  function add(kind, g) {
    kinds.push(kind);
    const { position, normal } = g.attributes;
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0)) > 0.99);
  }
  assert.equal(verdiBand(city, add), 1);
  assert.equal(verdiReturns(city, ground, add), 3);
  assert.equal(kinds.filter((k) => k === 'verdi-glass').length, 2);
  let blades = 0;
  function checkClearance(kind, g) {
    if (kind !== 'verdi-blade') return;
    blades++;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const normal = -0.536 * (p.getX(i) + 70.85) + 0.845 * (-p.getZ(i) - 82.95);
      assert.ok(normal > 0.49 && normal < 1.6);
    }
  }
  verdiReturns(city, ground, checkClearance, true);
  assert.equal(blades, 2);
  city.accessMask = () => true;
  assert.equal(verdiReturns(city, ground, add), 1);
  city.arrays.wall_bld.fill(0);
  assert.equal(verdiBand(city, add), 0);
  assert.equal(verdiReturns(city, ground, add), 0);
});

test('stone shares the runoff field without altering either weather channel', () => {
  const wash = Uint8Array.from({ length: 256 * 256 * 2 }, (_, i) => i % 251);
  const pixels = Uint8Array.from({ length: 256 * 48 * 4 }, (_, i) => i % 193);
  const map = stoneField(wash, pixels);
  assert.deepEqual(
    map.filter((_, i) => i % 4 < 2),
    wash
  );
  assert.equal(map[2], map.at(-2));
  assert.equal(map[6], map.at(-6));
});

test('matching asphalt normals remain normalized and retain the alpha mask', () => {
  const data = new Uint8ClampedArray([135, 147, 238, 64, 30, 197, 138, 255]);
  aggregate(data, new Uint8ClampedArray([139, 129, 254, 255, 240, 130, 164, 255]), true);
  for (const start of [0, 4]) {
    const vector = Array.from(data.slice(start, start + 3), (x) => (x - 128) / 127);
    assert.ok(Math.abs(1 - Math.hypot(...vector)) < 0.01);
  }
  assert.equal(data[3], 64);
});
