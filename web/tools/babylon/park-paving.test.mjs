import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Ground, decodeCity } from '../../src/data.js';
import survey from '../../src/babylon/park-walks.json' with { type: 'json' };
import { roadSampler } from '../../src/wheel-contact.js';
import { parkPaving } from '../../src/babylon/park-paving.js';

test('Park paths and curbs follow the Buceo DTM without modifying navigation or the street meshes', () => {
  const read = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const ground = new Ground(city);
  const flags = ground.flags.slice(),
    height = ground.height.slice();
  const layers = new Map();
  parkPaving(ground, (name, g) => layers.set(name, g));
  assert.deepEqual([...layers.keys()], ['sidewalk', 'ground', 'curb']);
  assert.deepEqual(ground.height, height);
  assert.deepEqual(ground.flags, flags);
  const top = layers.get('sidewalk');
  const p = top.attributes.position.array;
  const lookup = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const [x, z, y] = p.subarray(i, i + 3);
    assert.ok(Math.abs(z - ground.heightAt(x, -y) - 0.125) < 0.001);
    lookup.set(x + ',' + y, z);
  }
  const checks = [
    [-266, -95],
    [-65, -62],
    [-311, -303],
    [-410, 15],
    [-109, 187],
  ];
  const totals = checks.map(() => 0);
  let total = 0;
  const order = top.index.array;
  for (let i = 0; i < order.length; i += 3) {
    const a = 3 * order[i],
      b = 3 * order[i + 1],
      c = 3 * order[i + 2];
    const area = ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) * 0.5;
    assert.ok(area > 0);
    total += area;
    checks.forEach(([x, y], j) => {
      if (Math.abs(x - p[a]) < 40 && Math.abs(y + p[a + 2]) < 40) totals[j] += area;
    });
  }
  assert.ok(total > 6600 && total < 6650);
  assert.ok(totals.slice(0, 4).every((v) => v > 90));
  assert.equal(totals[4], 0);
  const slope = layers.get('ground').attributes.position.array;
  const road = roadSampler(city.arrays);
  let contacts = 0;
  for (let i = 0; i < slope.length; i += 3) {
    const x = slope[i],
      y = -slope[i + 2];
    assert.equal(road(x, y), undefined, 'turf must stop at the road edge');
    const rise = slope[i + 1] - ground.heightAt(x, y);
    const d = survey.shoulders.distance[i / 3];
    if (d < 3) {
      assert.ok(Math.abs(0.125 - rise - 0.02) < 0.001);
      contacts++;
    }
    if (d >= 220) assert.ok(rise < -0.015);
  }
  assert.ok(contacts > 1000);
  const side = layers.get('curb').attributes.position.array;
  for (let i = 0; i < side.length; i += 6) {
    assert.equal(lookup.get(side[i] + ',' + side[i + 2]), side[i + 1]);
    assert.ok(side[i + 4] < side[i + 1]);
  }
});
