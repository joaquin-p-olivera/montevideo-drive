import assert from 'node:assert/strict';
import test from 'node:test';
import { RAPIER } from '../src/rapier-pilot.mjs';
import { createFootPhysics } from '../src/foot-physics.mjs';

await RAPIER.init();
const flat = { heightAt: () => 0 };
const origin = () => ({ x: 0, y: 0, z: 0 });
const close = (actual, expected, delta = 0.001) =>
  assert.ok(Math.abs(actual - expected) < delta, actual + ' vs ' + expected);

for (const engine of [null, RAPIER]) {
  const label = engine ? 'Rapier' : 'JS';
  function setup(t, ground = flat, cars = []) {
    const physics = createFootPhysics({ ground, RAPIER: engine, obstacles: () => cars });
    t.after(() => physics.dispose());
    return physics;
  }

  test(label + ' jumps once, falls and lands, then resets and frees safely', (t) => {
    const p = setup(t);
    const pos = origin();
    let peak = 0,
      result;
    for (let i = 0; i < 120; i++) {
      result = p.step(pos, 1, 0, i === 0 || i === 30, 1 / 120);
      if (i === 30) assert.equal(result.grounded, false);
      peak = Math.max(peak, pos.z);
    }
    close(peak, 0.84, 0.01);
    close(pos.x, 1);
    assert.equal(pos.z, 0);
    assert.deepEqual(result, { grounded: true, verticalSpeed: 0 });
    p.step(pos, 0, 0, true, 1 / 60);
    p.reset();
    assert.ok(p.step(origin(), 0, 0, false, 1 / 60).grounded);
    p.dispose();
    assert.throws(() => p.step(pos, 0, 0, false, 0.01), /disposed/);
  });

  test(label + ' accelerates on a level floor without sideways drift', (t) => {
    const p = setup(t, { heightAt: () => 3 });
    const pos = { x: 0, y: 0, z: 3 };
    let vx = 0,
      vy = 0;
    for (let i = 0; i < 120; i++) {
      const { x, y } = pos;
      p.step(pos, Math.min(vx + 13 / 120, 5.4), vy, false, 1 / 120);
      vx = 120 * (pos.x - x);
      vy = 120 * (pos.y - y);
    }
    close(pos.x, 4.300903);
    close(pos.y, 0);
  });

  test(label + ' follows a grade, climbs a curb and stops at a ledge', (t) => {
    const p = setup(t, {
      heightAt: (x) => 0.1 * x,
      roadAt: (x) => 0.1 * x + 0.02,
      sidewalkAt: (x) => (x >= 1 ? 0.1 * x + (x < 3 ? 0.18 : 0.56) : undefined),
    });
    const pos = { ...origin(), z: 0.02 };
    for (let i = 0; i < 20; i++) {
      const result = p.step(pos, 2, 0, false, 0.1);
      assert.ok(result.grounded);
      close(pos.z, p.floorAt(pos.x, pos.y));
    }
    assert.ok(pos.x > 2.9 && pos.x < 3);
    assert.equal(setup(t, { heightAt: (x) => 10 + 1.5 * x }).canStand(0, 0), false);
  });

  test(label + ' slides along a building and avoids water and map boundaries', (t) => {
    const p = setup(t, {
      roofAt: (x) => (x >= 2 ? 9 : 0),
      heightAt: (x, y) => (y >= 3 ? -1 : 0),
      inside: (x) => x > -1,
    });
    assert.equal(p.canStand(-0.9, 0), false);
    assert.equal(p.canStand(1.8, 0), false);
    assert.equal(p.canStand(0, 2.8), false);
    const pos = origin();
    for (let i = 0; i < 20; i++) p.step(pos, 4, 2, i === 0, 0.1);
    close(pos.x, 1.69, 0.04);
    close(pos.y, 2.69, 0.04);
    assert.ok(p.canStand(pos.x, pos.y));
  });

  test(label + ' sweeps an oriented vehicle, slides and releases when it leaves', (t) => {
    const cars = [{ x: 3, y: 0, half: 2, width: 1, heading: Math.PI / 2 }];
    const p = setup(t, flat, cars);
    assert.equal(p.canStand(1.7, 0), false);
    assert.equal(p.canStand(1.65, 0), true);
    const pos = origin();
    for (let i = 0; i < 10; i++) p.step(pos, 3, 1, false, 0.1);
    close(pos.x, 1.69, 0.03);
    close(pos.y, 1, 0.01);
    cars.length = 0;
    p.step(pos, 5, 0, false, 0.1);
    assert.ok(pos.x > 2.1);
  });
}
