import test from 'node:test';
import assert from 'node:assert/strict';
import { route, hz, pauseRoute, group } from './path.mjs';
import { walkPhase } from '../../../web/src/walk-cycle.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8);
test('mirrored turns preserve the odometer through acceleration and braking', () => {
  const a = route(1),
    b = route(-1);
  for (const [i, p] of a.entries()) {
    close(p.x, b[i].x);
    close(p.z, -b[i].z);
    if (i) close(p.travel - a[i - 1].travel, Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z));
  }
  for (const [t, s] of [
    [0, 0],
    [2, 1],
    [4, 1.32],
    [7, 1.65],
    [13, 0],
  ])
    close(a[t * hz].speed, s);
  for (const [t, y] of [
    [4, 45],
    [6, -45],
    [12, 135],
  ])
    close(a[t * hz].yaw, (y * Math.PI) / 180);
});
test('pause and stationary turn preserve either half-cycle across both rigs', () => {
  for (const length of [1.18077, 1.52939])
    for (const side of [0, 1]) {
      const path = pauseRoute(length, side);
      for (const p of path.slice(hz, 3 * hz + 1)) {
        close(p.travel, 1.2);
        close(walkPhase({ ...p, scale: 1 }, length), Math.PI * (2 + side));
      }
      close(path[3 * hz].yaw, Math.PI);
      close(path.at(-1).travel, 2.4);
      close(path.at(-1).x, 0);
    }
});
test('all six walkers advance independently with clearance for 30 seconds', () => {
  for (let i = 1; i <= hz * 30; i++) {
    const walkers = Array.from({ length: 6 }, (_, id) => group(i / hz, id));
    for (const [id, p] of walkers.entries()) {
      assert.ok(p.travel > group((i - 1) / hz, id).travel);
      for (const other of walkers.slice(id + 1)) assert.ok(Math.hypot(p.x - other.x, p.z - other.z) > 1);
    }
  }
});
