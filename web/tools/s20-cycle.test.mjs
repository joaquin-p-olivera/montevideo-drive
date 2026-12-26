import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pedestrians } from '../src/pedestrians.js';
import { View } from '../src/geometry/index.js';
import { pedestrianClip, walkPose, walkPhase, defaultStride, pedestrianHeight } from '../src/walk-cycle.mjs';

function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-5, a + ' != ' + b);
}

test('P3D stride follows arc distance, world scale and the supplied in-place clip', () => {
  assert.equal(pedestrianHeight, 1.76);
  const p = { scale: 0.9, travel: 0.9 * defaultStride, phase: 0 };
  near(walkPhase(p), 2 * Math.PI);
  near(walkPhase(p, 2 * defaultStride), Math.PI);
});

test('Walking resumes at the same phase after waiting and turns with the path', () => {
  const people = new Pedestrians(
    [
      [
        [0, 0, 1],
        [0, 20, 1],
      ],
    ],
    1
  );
  const camera = new View();
  const p = people.people[0];
  Object.assign(p, { s: 5, dir: 1, side: 0, speed: 1.65, pause: 0 });
  function pose(dt, time) {
    people.update(dt, time, camera);
    return walkPose(p, people.torso.instanceMatrix.array, people.feet.instanceMatrix.array, 0);
  }
  const a = pose(0.2, 1);
  near(a.yaw, Math.PI / 2);
  near(a.floor, 1.02);
  near(p.travel, 0.33);
  p.pause = 3;
  const idle = pose(1, 2);
  near(a.phase, idle.phase);
  near(idle.floor, 1.02);
  const feet = people.feet.instanceMatrix.array.slice();
  pose(2, 4);
  assert.deepEqual(people.feet.instanceMatrix.array, feet);
  p.dir = -1;
  p.speed = 1;
  const resumed = pose(0.2, 4.2);
  near(resumed.yaw, -Math.PI / 2);
  near(p.travel, 0.53);
  near((resumed.phase - a.phase + 1) % 1, 0.2 / (p.scale * defaultStride));
});

test('P3D clips start from rest and meet the 1.20 m stride at the same footfall', () => {
  assert.equal(pedestrianClip(0, 1, 0, true).name, 'wait');
  assert.equal(pedestrianClip(1, 1, 2, false).name, 'idle');
  near(pedestrianClip(0.075, 1).seconds, 0.25);
  near(pedestrianClip(0.3, 1).seconds, 0.5);
  near(pedestrianClip(1.5 * 0.9, 0.9).seconds, 0.5);
});
