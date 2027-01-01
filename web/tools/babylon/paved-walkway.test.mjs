import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pavedWalkway } from '../../src/babylon/actors.js';
import { decodeCity } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';

test('the final turn uses the same pavement and roof rejection as the rest of the walk', () => {
  const pts = [
    [0, 0, 3],
    [3, 0, 3],
    [4, 0, 3],
  ];
  for (const [surface, expected] of [
    [3.24, 3.24],
    [undefined, 3],
    [5, 3],
    [1, 3],
  ]) {
    const path = pavedWalkway(pts, () => surface);
    assert.deepEqual(
      path,
      [0, 1.5, 3, 4].map((x) => [x, 0, expected])
    );
  }
  assert.equal(pts.at(-1)[2], 3);
});

test('Buceo walkway 121 ends on the surveyed sidewalk without changing the route', async () => {
  const asset = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const { arrays } = decodeCity(JSON.parse(await asset('city.json')), await asset('city.b64.txt'));
  const { walkways } = JSON.parse(await asset('props.json'));
  const sample = roadSampler({ road_pos: arrays.sidewalk_pos, road_idx: arrays.sidewalk_idx });
  const path = walkways[121];
  const [x, y, z] = path.at(-1);
  const result = pavedWalkway(path, sample);
  assert.equal(result.length, 74);
  assert.ok(sample(x, y) - z > 0.225);
  assert.deepEqual(result.at(-1), [x, y, sample(x, y)]);
  assert.ok(Math.abs(result.at(-1)[2] - result.at(-2)[2]) < 0.04);
});
