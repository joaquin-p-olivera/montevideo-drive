import assert from 'node:assert/strict';
import test from 'node:test';
import { cruiseLimit, followingLimit } from '../src/following.mjs';
import { playerAhead } from '../src/vehicle-contact.mjs';
import { Traffic } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';

test('cruise control increases moving headway but retains the emergency ceiling', () => {
  const dt = 1 / 60;
  assert.ok(followingLimit(14, 11) > 11);
  assert.ok(cruiseLimit(14, 11, 11, dt) < 11);
  assert.ok(cruiseLimit(18, 11, 11, dt) >= 11);
  assert.equal(cruiseLimit(1, 0, 11, dt), 0);
  for (let gap = 0; gap <= 60; gap += 0.25)
    for (const lead of [-3, 0, 5, 11, 16])
      for (const speed of [0, 3, 9, 13]) {
        const cap = cruiseLimit(gap, lead, speed, dt);
        assert.ok(cap >= 0 && cap <= followingLimit(gap, lead));
      }
});

test('a queue starts braking before the emergency envelope and stops progressively', () => {
  for (const hz of [15, 30, 60]) {
    const sim = new Traffic(
      [
        {
          pts: [
            [0, 0, 1],
            [200, 0, 1],
          ],
          width: 7,
          major: true,
          direction: 'both',
          lane: 2,
        },
      ],
      { sedan: buildCarModel('sedan') },
      null,
      2,
      { heightAt: () => 1 }
    );
    const [rear, front] = sim.cars;
    for (const [i, car] of sim.cars.entries()) Object.assign(car, { s: 10 + 26 * i, v: 11, forward: true });
    sim.attachPlayer({ mesh: { visible: false }, pos: { x: 94, y: -2 }, heading: 0, v: 0 });
    sim.update(0, 0);
    sim.player.mesh.visible = true;
    let first,
      peak = 0;
    for (let i = 0; i < 12 * hz; i++) {
      const speed = front.v,
        at = playerAhead(front.body, sim.player).gap;
      sim.update(1 / hz, i / hz);
      if (speed > front.v) first ??= at;
      if (speed > 1) peak = Math.max(peak, (speed - front.v) * hz);
      assert.ok(front.s - rear.s - front.body.half - rear.body.half > 1.3);
    }
    assert.ok(first > 30 && first < 32, String(first));
    assert.ok(followingLimit(first, 0) > 11);
    assert.ok(peak > 2 && peak <= 2.401, String(peak));
    assert.equal(rear.v, 0);
    assert.equal(front.v, 0);
  }
});
