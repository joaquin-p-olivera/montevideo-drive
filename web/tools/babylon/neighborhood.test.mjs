import { upperPanes } from '../../src/babylon/upper-panes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../../src/data.js';
import { cornerBalconies } from '../../src/more-buceo.js';
import { neighborhood } from '../../src/babylon/neighborhood.js';

function strip(front) {
  return {
    buildings: [[15, 6, 0.187, 0, 0, 1, 0.52, 0.31, 0.25, 3, 3, 0]],
    arrays: {
      wall_bld: [0, 0, 0, 0, 0, 0],
      wall_front: Array(6).fill(front),
      wall_u: [0, 4, 4, 0, 4, 0],
      wall_pos: [-108, 191, 21, -104, 191, 21, -104, 191, 15, -108, 191, 21, -104, 191, 15, -108, 191, 15],
    },
  };
}

test('Recesses keep the wall footprint and triangulation guards protect party walls', () => {
  const result = new Map();
  const add = (kind, geometry) => result.set(kind, geometry);
  const city = strip(1);
  assert.equal(neighborhood(city, null, [], add).openings, 2);
  for (const [kind, g] of result) {
    const points = g.attributes.position.array;
    const x = points.filter((_, i) => i % 3 === 0);
    const z = points.filter((_, i) => i % 3 === 2);
    assert.equal(Math.min(...x) >= -108 && Math.max(...x) <= -104, true);
    if (kind === 'brick') assert.equal(Math.min(...z), Math.max(...z));
    if (kind === 'window') assert.ok(Math.abs(Math.min(...z) + 190.865) < 1e-4);
  }
  for (const altered of [strip(0), strip(1), strip(2)]) {
    if (altered.arrays.wall_front[0] === 1) altered.arrays.wall_pos[9] -= 0.15;
    if (altered.arrays.wall_front[0] === 2) altered.moreAccess = { walls: new Set([3]) };
    result.clear();
    assert.equal(neighborhood(altered, null, [], add).openings, 0);
    assert.deepEqual([...result.keys()], ['brick']);
    assert.equal(result.get('brick').index.count, altered.moreAccess ? 3 : 6);
  }
});

test('Buceo keeps its source walls and aligns More glazing with surveyed balcony levels', () => {
  const read = (file) => readFileSync(new URL('../../public/assets/' + file, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const original = city.arrays.wall_pos.slice();
  const point = (s, t) => [
    -33.72234 - s * 0.59271852 + t * 0.80540968,
    116.12997 + s * 0.80540968 + t * 0.59271852,
  ];
  const parts = cornerBalconies(city.buildings[864], point, true);
  const ground = new Ground(city);
  // Canvas is only used for the existing tower atlas, rendered in review.py.
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }) }),
    }),
  };
  let triangles = 0;
  try {
    const result = neighborhood(city, ground, parts, (_, g) => {
      triangles += g.index.count / 3;
      for (const attribute of Object.values(g.attributes)) assert.ok(attribute.array.every(Number.isFinite));
      const n = g.attributes.normal.array;
      for (let i = 0; i < n.length; i += 3) assert.ok(Math.hypot(n[i], n[i + 1], n[i + 2]) > 0.999);
    });
    assert.ok(result.recessedFronts > 100 && result.openings > 300);
    assert.ok(result.terraceTriangles > 0);
    assert.ok(result.slidingDoors > 0 && result.slidingDoors % parts[0].count === 0);
    assert.ok(triangles < 90000);
    assert.deepEqual(city.arrays.wall_pos, original);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('fragmented upper bays use a continuous grid, preserve the parapet and stay off the ground floor', () => {
  const b = [4, 10, 0, 1, 2, 0, 0.8, 0.7, 0.6, 3, 3, 0];
  const a = [0, 0, 14, 0],
    b1 = [3.3, 0, 14, 3.3],
    c = [3.3, 0, 4, 3.3],
    d = [0, 0, 4, 0];
  const area = (triangles) => {
    let total = 0;
    const pane = (cell, p, q, r) => {
      assert.ok(cell >= 0 && cell < 8);
      for (const [x, y, z, u, v] of [p, q, r]) {
        assert.ok(x >= 0.29 && x <= 3.01 && Math.abs(y - 0.025) < 1e-6);
        assert.ok(z >= 7.3 - 1e-6 && z <= 13.1);
        assert.ok(u >= -1e-6 && u <= 1.000001 && v >= -1e-6 && v <= 1.000001);
      }
      total += Math.abs((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) / 2;
    };
    for (const t of triangles) upperPanes(t, b, 2, pane);
    return total;
  };
  const expected = 2 * 3.3 * 0.82 * 3 * 0.83;
  for (const split of [
    [
      [a, b1, c],
      [a, c, d],
    ],
    [
      [a, b1, d],
      [b1, c, d],
    ],
  ])
    assert.ok(Math.abs(area(split) - expected) < 1e-6);
  assert.equal(area([[a, a, b1]]), 0);
  assert.equal(area([[a, [1, 0, 14, 1], d]]), 0);
  assert.equal(
    area([
      [
        [0, 0, 10, 0],
        [3.3, 0, 10, 3.3],
        [0, 0, 9.3, 0],
      ],
    ]),
    0
  );
});
