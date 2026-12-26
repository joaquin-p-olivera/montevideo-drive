import assert from 'node:assert/strict';
import test from 'node:test';
import { Pedestrians } from '../src/pedestrians.js';
import { walkSegment } from '../src/walk-distance.mjs';

test('segment cursor matches a fresh search on bends, reversals and resets', () => {
  const path = { lengths: [0, 3, 3, 4, 9, 50] };
  const walker = { path };
  for (const s of [48, 3, 3.01, 0, 50, 0, 4, 9, 1]) {
    walker.s = s;
    assert.equal(
      walkSegment(walker),
      path.lengths.findIndex((v, i) => i > 0 && v >= s)
    );
  }
});

test('far walker still checks vehicles and reappears with identical pose on camera jump', () => {
  const traffic = { cars: [{ v: 0, body: { x: 405, y: -220, heading: 0, width: 1, half: 2, radius: 3 } }] };
  const path = [
    [
      [400, -220, 0],
      [420, -220, 0],
      [420, -200, 1],
    ],
  ];
  const make = () => {
    const crowd = new Pedestrians(path, 1, traffic);
    Object.assign(crowd.people[0], { s: 2, dir: 1, side: 0, speed: 1 });
    return crowd;
  };
  const fast = make(),
    reference = make();
  const eye = { x: 0, y: 0, z: 0 },
    camera = { position: eye };
  let calls = 0;
  const check = (p, r) => Math.abs(p.x - eye.x) <= 70 + r && Math.abs(p.z - eye.z) <= 70 + r;
  const bounded = (p, r) => {
    calls++;
    return check(p, r);
  };
  bounded.halfWidth = 70;
  for (let i = 0; i < 40; i++) {
    if (i === 10) {
      assert.equal(calls, 0);
      assert.equal(fast.people[0].s, 2);
      traffic.cars.length = 0;
    }
    if (i === 30) {
      assert.equal(fast.torso.count, 0);
      assert.ok(fast.people[0].travel > 0);
      Object.assign(eye, { x: 410, z: 220 });
    }
    fast.update(1 / 30, i / 30, camera, bounded);
    reference.update(1 / 30, i / 30, camera, check);
    assert.deepEqual(fast.people, reference.people);
    fast.meshes.forEach((m, k) => {
      assert.equal(m.count, reference.meshes[k].count);
      assert.deepEqual(m.instanceMatrix.array, reference.meshes[k].instanceMatrix.array);
    });
  }
  assert.equal(fast.torso.count, 1);
});

test('padding includes side, with exact rejection left to the caller', () => {
  const crowd = new Pedestrians(
    [
      [
        [118.5, -20, 0],
        [118.5, 20, 0],
      ],
    ],
    1
  );
  const check = (p, r) => p.x <= 70 + r;
  check.halfWidth = 70;
  const camera = { position: { x: 0, y: 0, z: 0 } };
  Object.assign(crowd.people[0], { side: 0.5, s: 15 });
  crowd.update(0, 0, camera, check);
  assert.equal(crowd.torso.count, 1);
  crowd.people[0].side = -0.5;
  crowd.update(0, 0, camera, check);
  assert.equal(crowd.torso.count, 0);
});
