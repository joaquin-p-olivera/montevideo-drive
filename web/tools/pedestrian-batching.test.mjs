import * as Geo from '../src/geometry/index.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pedestrians } from '../src/pedestrians.js';

const path = [
  [
    [0, -500, 0],
    [0, 500, 0],
  ],
];

test('the single upper-body draw keeps the three original triangle sets', () => {
  const { torso, meshes } = new Pedestrians(path, 160);
  assert.equal(meshes.length, 6);
  assert.equal(torso.count, 160);
  const { index, attributes, groups } = torso.geometry;
  assert.equal(groups.length, 0);
  // Previously 180 torso + 1572 unindexed head + 135 hair vertices.
  assert.ok(attributes.position.count < 800);
  const triangles = [0, 0, 0];
  for (let i = 0; i < index.count; i += 3) {
    const piece = attributes.bodyPart.getX(index.getX(i));
    for (let j = 1; j < 3; j++) assert.equal(attributes.bodyPart.getX(index.getX(i + j)), piece);
    triangles[piece]++;
  }
  assert.deepEqual(triangles, [308, 524, 210]);
});

test('skin and hair follow visible IDs and stable outfits need no new uploads', () => {
  const crowd = new Pedestrians(path, 4);
  const camera = new Geo.View();
  const { skinTint, hairTint } = crowd.torso.geometry.attributes;
  const colors = [...crowd.meshes.map((m) => m.instanceColor), skinTint, hairTint];
  const original = colors.map((c) => c.array.slice());
  const versions = () => colors.map((c) => c.version);
  crowd.people.forEach((p, i) => {
    p.s = [200, 800, 350, 750][i];
  });
  crowd.update(0, 0, camera, true);
  assert.equal(crowd.torso.count, 2);
  for (const tint of [skinTint, hairTint]) {
    const source = original[colors.indexOf(tint)];
    assert.deepEqual(tint.array.slice(0, 3), source.slice(3, 6));
    assert.deepEqual(tint.array.slice(3, 6), source.slice(9, 12));
  }
  const before = versions();
  crowd.update(0.016, 0.016, camera, true);
  assert.deepEqual(versions(), before);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  crowd.update(0, 0.016, camera, true);
  assert.ok(versions().every((v, i) => v > before[i]));
  crowd.update(0, 0.016, camera, false);
  colors.forEach((c, i) => assert.deepEqual(c.array, original[i]));
  // Empty crowds still compile the same shader as populated ones.
  assert.ok(new Pedestrians([], 0).torso.instanceColor);
});
