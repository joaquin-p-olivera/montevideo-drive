import test from 'node:test';
import assert from 'node:assert/strict';
import { ledge } from '../../src/babylon/edge-volume.js';

test('bay ledges close both ends and slope away from the wall', () => {
  const faces = [];
  ledge(
    (kind, color, ...points) => faces.push(points),
    (x, z, d) => [x, d, z],
    0,
    2,
    3,
    0.62
  );
  assert.equal(faces.length, 5);
  const normal = ([a, b, c]) =>
    a.map((_, i) => {
      const u = (i + 1) % 3,
        v = (i + 2) % 3;
      return (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]);
    });
  const [top, front, base, left, right] = faces.map(normal);
  assert.ok(top[2] > 0 && top[1] > 0 && front[1] > 0 && base[2] < 0 && left[0] < 0 && right[0] > 0);
});

import { interreflection } from '../../src/babylon/interreflection.js';
test('diffuse transfer reaches two cells, preserves cover and stops at walls and row ends', () => {
  const field = new Uint8Array(32);
  field.set([250, 200, 105, 0]);
  for (let i = 7; i < 32; i += 4) field[i] = 255;
  const height = new Float32Array(8);
  const roofTop = height.slice();
  roofTop[4] = 10;
  const update = interreflection({ nx: 4, ny: 2, cell: 2, height, roofTop });
  update(field);
  assert.deepEqual([...field.slice(0, 4)], [250, 200, 105, 0]);
  assert.ok(field[4] > field[8] && field[8] > 0 && field[4] > field[6]);
  assert.equal(field[12] + field[16] + field[28], 0);
  assert.equal(field[11], 255);
  field.fill(0);
  update(field);
  assert.ok(field.every((x) => x === 0));
});

import { visibleTile } from '../../src/babylon/streaming.js';
test('a reversal near the detail limit keeps the current tier without a visibility gap', () => {
  assert.equal(visibleTile('brick', 207 ** 2, 200, 200, true, true), true);
  assert.equal(visibleTile('brick', 207 ** 2, 200, 200, false, true), false);
  assert.equal(visibleTile('brick', 207 ** 2, 200, 200, true, false), false);
  let wall = false,
    shell = true;
  for (let i = 0; i <= 100; i++) {
    const d2 = (170 + Math.abs(50 - i)) ** 2;
    wall = visibleTile('brick', d2, 200, 200, wall, true);
    shell = visibleTile('distant-city', d2, 685, 200, shell, true);
    assert.ok(wall || shell);
  }
});

import { Fleet } from '../../src/babylon/fleet.js';
import { cabin } from '../../src/babylon/street-fleet.js';
test('the nearest late submission displaces one body without losing its paint or plate', () => {
  const fleet = new Fleet(
    { detail: {}, far: {}, extendedLod: true, districtLod: true },
    [0xff0000, 0x00ff00, 0x0000ff, 0xeeeeee]
  );
  const show = (xs) => {
    xs.forEach((x, i) => fleet.setPose(i, x, 0, 0, 0, { x: 0, y: 0, z: 0 }));
    fleet.commit();
  };
  show([18, 28, 20, 5]);
  const [mid, , near] = fleet.batches;
  assert.equal(mid.body.count, 1);
  assert.equal(near.body.count, 3);
  assert.equal(mid.body.instanceMatrix.array[12], 28);
  assert.equal(mid.body.instanceColor.array[1], 1);
  assert.equal(mid.plate.array[0], 28);
  assert.deepEqual([...fleet.distant], [2, 0, 2, 2]);
  show([18, 19, 20, 5]);
  assert.deepEqual([...fleet.distant], [2, 0, 2, 2]);
});
test('cabin shells clear the lowest roof and stay between the door panels', () => {
  for (const type of ['suv', 'hatch', 'sedan']) {
    const {
      attributes: { position: p, normal: n },
    } = cabin(type);
    assert.ok(n.array.every(Number.isFinite));
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.abs(p.getZ(i)) <= 0.68 && p.getY(i) < 1.4);
    }
  }
});
