import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { decodeCity } from '../../src/data.js';
import { solanoStation } from '../../src/solano.js';
import { Fleet } from '../../src/babylon/fleet.js';
import { fitRiveraWalk } from '../../src/babylon/fronts.js';
import { streetContact } from '../../src/babylon/street-fleet.js';
import { channel } from '../../src/babylon/surface-data.js';

test('Rivera outer courses meet the IM return without dragging the shop threshold', () => {
  const read = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const pos = Array.from(city.arrays.sidewalk_pos);
  // Use a known sloped grade in place of the shop correction normally
  // applied by solanoDetails before the Babylon render copy is made.
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < -130 || pos[i] > -100 || pos[i + 1] < 160 || pos[i + 1] > 190) continue;
    const [, v] = solanoStation(pos[i], pos[i + 1]);
    pos[i + 2] = 14.25 - 0.04 * v;
  }
  const start = pos.length / 3;
  const t = -70 + (59.4 * 85) / 119;
  for (let i = 0; i <= 13; i++) {
    const s = 93.9 + (6.3 * i) / 13;
    pos.push(-33.72234 - 0.59271852 * s + 0.80540968 * t, 116.12997 + 0.80540968 * s + 0.59271852 * t, 15.15);
  }
  const copy = channel(Float32Array.from(pos), 3);
  assert.equal(fitRiveraWalk(copy), 10);
  assert.deepEqual(copy.array.slice(0, 3 * (start + 4)), Float32Array.from(pos.slice(0, 3 * (start + 4))));
  let last = 93;
  for (let i = start; i <= start + 13; i++) {
    const [s, u] = solanoStation(copy.getX(i), copy.getY(i));
    assert.ok(s > last);
    assert.ok(Math.abs(u - t) < 0.001);
    last = s;
  }
  assert.ok(last > 100.5 && last < 100.7);
  assert.ok(Math.abs(copy.getZ(start + 13) - (14.256 - 0.04 * t)) < 0.001);
});

test('Volume extends the near band without exceeding three bodies or thrashing at the boundary', () => {
  const fleet = new Fleet(
    { detail: {}, far: {}, districtLod: true, extendedLod: true },
    Array(5).fill(0xffccaa)
  );
  function show(xs) {
    xs.forEach((x, i) => fleet.setPose(i, x, 0, 0, 0, { x: 0, y: 0, z: 0 }));
    fleet.commit();
    return fleet.batches.map((batch) => batch.body.count);
  }
  assert.deepEqual(show([27, 28, 30, 29, 78]), [1, 1, 3]);
  // The fourth car at 29 m now wins the last slot over the third at 30 m.
  // It must retain the slot while backing out through the 31–36 m band.
  assert.deepEqual([...fleet.distant], [2, 2, 0, 2, 1]);
  assert.deepEqual(show([35, 35, 36, 32, 78]), [1, 1, 3]);
  assert.deepEqual(show([37, 37, 36, 32, 78]), [3, 1, 1]);
  assert.deepEqual(show([37, 37, 36, 36, 78]), [4, 1, 0]);
  const extent = (axles) => Math.max(...streetContact(axles, true).positions.filter((_, i) => i % 3 === 0));
  assert.ok(extent([1, 0.74]) < extent([1.35, 0.87]));
});
