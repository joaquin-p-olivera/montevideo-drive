import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from '@babylonjs/core';
import { dominant, panes, aperture, throughGlass } from '../../src/babylon/shop-mirror.js';
test('only visible, front-facing storefronts near the observer request a capture', () => {
  const list = panes([
    { position: [-110, 16, -187], angle: 0, width: 3 },
    { position: [250, 20, -300], angle: 0, width: 4 },
  ]);
  assert.equal(list.length, 2);
  const remote = list[1].center.add(new Vector3(0, 0, 5));
  assert.equal(dominant(list, remote, new Vector3(0, 0, -1)), list[1]);
  const eye = new Vector3(6, 1, 8);
  const direction = new Vector3(0, 0, -1);
  assert.equal(dominant(list, eye, direction), list[0]);
  assert.equal(dominant(list, eye, direction.negate()), null);
  assert.equal(dominant(list, new Vector3(6, 1, -5), direction.negate()), null);
  assert.equal(dominant(list, new Vector3(6, 1, 40), direction), null);
  assert.ok(Math.abs(list[0].center.z - 1.062) < 1e-5);
});

test('glass aperture keeps adjacent displays and crossing bounds but rejects lateral and high tiles', () => {
  const list = panes([-114, -110].map((x) => ({ position: [x, 16, -187], angle: 0, width: 3, height: 2 })));
  const cuts = aperture(list, list[0], new Vector3(2, 1, 7));
  const sees = (...points) => throughGlass({ vectorsWorld: points.map((p) => new Vector3(...p)) }, cuts);
  assert.ok(sees([2, 1, 4]));
  assert.ok(sees([7, 1, 4]));
  assert.ok(sees([-22, 1, 5], [33, 1, 5]));
  assert.ok(!sees([2, 15, 4]));
  assert.ok(!sees([27, 1, 4]));
});

test('Play only captures prominent nearby displays with a retention band', () => {
  const list = panes([{ position: [-116, 15, -188], angle: 0, width: 4 }]);
  const see = (d, current = null, forward = new Vector3(0, 0, -1)) =>
    dominant(list, list[0].center.add(new Vector3(0, 0, d)), forward, current, true);
  assert.equal(see(9), list[0]);
  assert.equal(see(11), null);
  assert.equal(see(11, list[0]), list[0]);
  assert.equal(see(14, list[0]), null);
  assert.equal(see(8, null, new Vector3(0.6, 0, -0.8)), null);
});
