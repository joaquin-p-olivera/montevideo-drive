import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vehicleAhead } from '../../../web/src/pedestrian-crossings.mjs';
import { vehicleBody } from '../../../web/src/vehicle-contact.mjs';
import { pose, traffic, shots } from './timeline.mjs';

test('All individual takes are excerpts of the same 45-second simulation', () => {
  assert.equal(shots.group[1], 45);
  assert.equal(Object.keys(shots).length, 9);
  for (const [, duration, start, ids] of Object.values(shots)) {
    assert.ok(start >= 0 && duration > 0 && duration + start <= 45);
    assert.ok(ids.every((id) => shots.group[3].includes(id)));
  }
});

test('Horn can be displaced and mirrored independently of the route', () => {
  const t = 15;
  assert.equal(pose(6, t).startle, 0);
  assert.equal(pose(6, t, t - 0.15).startle, 0);
  const a = pose(6, t, t - 0.5),
    b = pose(6, t, t - 0.5, 1);
  assert.ok(a.startle > 0 && a.turn === -b.turn && a.x === b.x && a.z === b.z);
  assert.ok(pose(7, 3.55).startle > pose(1, 3.55).startle);
  assert.equal(pose(7, 5).startle, 0);
});

test('GE projection detects the approaching sedan and clears the stopped crossing', () => {
  function conflict(t) {
    const { car } = traffic(t);
    const v = (traffic(t + 0.01).car - car) * 100;
    const body = vehicleBody(car, 4.4, 0);
    return vehicleAhead({ cars: [{ body, v }] }, 4.42, 2.6, 0, 1.1, 3);
  }
  assert.equal(conflict(3.6), true);
  assert.equal(conflict(12.3), false);
  assert.ok(pose(7, 6.4).z < pose(7, 4.8).z - 0.8);
  assert.ok(pose(7, 17.8).z > 8.9);
  assert.ok(traffic(17.8).brake);
});

test('Routes separate pedestrians, keep the doorway clear and recover walking speed', () => {
  let closest = Infinity;
  for (let i = 0; i <= 45 * 60; i++) {
    const t = i / 60,
      data = shots.group[3].map((id) => pose(id, t));
    for (const [id, a] of data.entries()) {
      assert.ok(Object.values(a).every(Number.isFinite));
      for (const b of data.slice(id + 1)) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    }
    if (t >= 33)
      for (const id of shots.bus[3]) {
        assert.ok(data[id].z < 2.7);
        if (traffic(t).door === 0) assert.equal(data[id].blend, 0);
      }
  }
  assert.ok(closest > 0.65, String(closest));
  assert.equal(pose(1, 7).run, 1);
  assert.equal(pose(1, 11).run, 0);
  assert.ok(Math.abs(pose(1, 12).travel - pose(1, 11).travel - 1.2) < 1e-5);
});
