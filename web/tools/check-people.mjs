import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Pedestrians } from '../src/pedestrians.js';

const crowd = new Pedestrians(
  [
    [
      [0, 0, 0],
      [100, 0, 0],
    ],
  ],
  4
);
const camera = new THREE.PerspectiveCamera();
const recycled = crowd._shin,
  m = new THREE.Matrix4(),
  c = new THREE.Color();
// One rigid upper body, five independently animated limb pairs.
assert.equal(crowd.meshes.length, 6);
const first = crowd.people[0];
first.s = 30;
first.pause = 2;
let lift = 0;
for (let tick = 0; tick < 90; tick++) {
  crowd.update(1 / 60, tick / 60, camera);
  assert.equal(crowd._shin, recycled);
  assert.equal(first.s, 30);
  for (const mesh of crowd.meshes) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  crowd.people.forEach((person, i) => {
    let lowest = Infinity;
    for (let j = 2 * i; j < 2 * i + 2; j++) {
      crowd.feet.getColorAt(j, c);
      assert.equal(c.getHex(), person.shoes);
      crowd.feet.getMatrixAt(j, m);
      const sole = m.elements[13] - 0.081 * person.scale;
      assert.ok(sole >= 0);
      if (i === 0) assert.ok(sole < 0.02);
      lowest = Math.min(lowest, sole);
      lift = Math.max(lift, sole);
    }
    assert.ok(lowest < 0.02);
  });
}
assert.ok(lift > 0.1);
console.log('Pedestrian stance, swing, pause, instancing and matrix reuse OK');

// Turn away, then recover every original pose and outfit in ID order.
const line = new Pedestrians(
  [
    [
      [0, -500, 0],
      [0, 500, 0],
    ],
  ],
  3
);
line.people.forEach((p, i) => {
  p.s = [200, 800, 350][i];
});
line.update(0, 0, camera);
const outfits = line.meshes.map((m) => m.instanceColor.array.slice());
const positions = line.people.map((p) => p.s);
line.update(1 / 60, 1 / 60, camera, true);
assert.ok(line.people.every((p, i) => p.s !== positions[i]));
assert.equal(line.torso.count, 1);
assert.equal(line.feet.count, 2);
line.meshes.forEach((m, i) => {
  const size = 3 * m.count;
  assert.deepEqual(m.instanceColor.array.slice(0, size), outfits[i].slice(size, 2 * size));
});
camera.rotation.y = Math.PI;
camera.updateMatrixWorld();
line.update(0, 1 / 60, camera, true);
assert.equal(line.torso.count, 2);
line.update(0, 1 / 60, camera);
line.meshes.forEach((m, i) => assert.deepEqual(m.instanceColor.array, outfits[i]));
new Pedestrians([], 0).update(0, 0, camera, true);
console.log('Off-camera simulation, turn and original colors OK');
