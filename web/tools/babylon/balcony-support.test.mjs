import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balconySupport } from '../../src/balcony-support.js';
import { buildBalconies } from '../../src/balcony-instances.js';

function terraces() {
  const arrays = { wall_pos: [], wall_bld: [] };
  function wall(id, x1, x0, y, bottom, top) {
    arrays.wall_pos.push(x0, y, top, x1, y, top, x1, y, bottom, x0, y, top, x1, y, bottom, x0, y, bottom);
    arrays.wall_bld.push(...Array(6).fill(id));
  }
  wall(0, 0, 12, 0, 0, 16);
  wall(0, 0, 5, 0, 16, 19);
  wall(0, 7, 12, 0, 16, 19);
  wall(0, 0, 12, 2, 19, 24);
  wall(1, 0, 12, 0, 16, 24);
  return {
    arrays,
    buildings: [
      [0, 24, 0.2, 1, 2, 0, 1, 1, 1, 3, 3, 0],
      [0, 24, 0.2, 0],
    ],
  };
}

test('wall slices join both triangles and reject setbacks, gaps and adjacent owners', () => {
  const { arrays } = terraces();
  const edge = { id: 0, ax: 0, ay: 0, bx: 12, by: 0, nx: 0, ny: -1 };
  const runs = balconySupport(arrays, [edge]);
  assert.deepEqual(runs(edge, 12), [[0, 12]]);
  assert.deepEqual(runs(edge, 16), [
    [0, 5],
    [7, 12],
  ]);
  assert.deepEqual(runs(edge, 17.91), [
    [0, 5],
    [7, 12],
  ]);
  assert.deepEqual(runs(edge, 20.91), []);
});

test('split decks and rails share a transform at each supported elevation', () => {
  const [decks, rails] = buildBalconies(terraces()).children;
  assert.equal(decks.count, 6);
  assert.deepEqual(decks.instanceMatrix.array, rails.instanceMatrix.array);
  for (const [i, x] of [6, 6, 6, 6, 9.5, 2.5].entries()) {
    const m = decks.instanceMatrix.array;
    assert.equal(m[i * 16 + 12], x);
    assert.ok(Math.abs(Math.abs(m[i * 16]) - (i < 4 ? 11.7 : 4.7)) < 0.0001);
  }
});
