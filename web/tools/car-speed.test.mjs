import test from 'node:test';
import assert from 'node:assert/strict';
import { carProfile, nextCarSpeed } from '../src/car-speed.mjs';
import { createDrive } from '../src/babylon/drive.js';

const flat = { heightAt: () => 10, roofAt: () => 0, roadAt: () => 10 };
const drive = (model, ground = flat) =>
  createDrive({ size: [6000, 6000] }, ground, { model, shape: 'sedan', x: 0, y: 0, heading: 0 }, true);

for (const [model, limit, seconds, stopping, normal] of [
  ['gt', 150, 7.5, 13.75, 16.6],
  ['taxi', 130, 11.5, 15.56, 18.77],
  ['sedan', 125, 10.1, 15.56, 18.77],
]) {
  test(model + ' launches smoothly, reaches its limit without Shift and brakes from 60 km/h', () => {
    const sim = drive(model);
    const gas = new Set(['KeyW']);
    const p = carProfile(model);
    const acceleration = (v) => (nextCarSpeed(v, 1 / 60, 1, false, p) - v) * 60;
    assert.ok(acceleration(0) < acceleration(6) && acceleration(6) > acceleration(25));
    let ticks = 0;
    while (sim.car.v < 100 / 3.6 && ticks < 900) {
      sim.step(1 / 60, gas);
      ticks++;
    }
    assert.ok(Math.abs(ticks / 60 - seconds) < 0.2);
    for (let i = 0; i < 15; i++) sim.step(1, gas);
    assert.equal(sim.car.v, limit / 3.6);
    sim.reset();
    sim.car.v = 60 / 3.6;
    for (let i = 0; i < 3; i++) sim.step(1, new Set(['Space', 'KeyW']));
    assert.equal(sim.car.v, 0);
    assert.ok(Math.abs(sim.state().distance - stopping) < 0.1);
  });

  test(model + ' stops on S or Down before engaging reverse', () => {
    for (const key of ['KeyS', 'ArrowDown']) {
      const sim = drive(model);
      const keys = new Set([key]);
      sim.car.v = 60 / 3.6;
      for (let i = 0; i < 180 && sim.car.v > 0; i++) sim.step(1 / 60, keys);
      assert.equal(sim.car.v, 0);
      assert.ok(Math.abs(sim.state().distance - normal) < 0.1);
      sim.step(1 / 60, keys);
      assert.ok(sim.car.v < 0);
    }
  });
}

test('Shift cannot change acceleration or steering, even across frame rates', () => {
  const a = drive('gt'),
    b = drive('gt');
  for (let i = 0; i < 300; i++) a.step(1 / 30, new Set(['KeyW', ...(i > 280 ? ['KeyA'] : [])]));
  for (let i = 0; i < 1200; i++)
    b.step(1 / 120, new Set(['ArrowUp', 'ShiftLeft', 'ShiftRight', ...(i >= 1124 ? ['ArrowLeft'] : [])]));
  assert.deepEqual(a.state(), b.state());
  assert.ok(a.car.heading > 0 && a.car.heading < 0.26);
});
test('coasting, opposing throttle and reverse remain bounded', () => {
  assert.ok(nextCarSpeed(20, 1, 0, false) > 18);
  assert.equal(nextCarSpeed(1, 1, -1, false), 0);
  assert.equal(nextCarSpeed(-1, 1, 1, false), 0);
  assert.equal(nextCarSpeed(-6.9, 1, -1, false), -7);
});
test('body absorbs a road step and settles while the wheels stay on the new surface', () => {
  const sim = drive('taxi', { ...flat, roadAt: (x) => (x > 4 ? 10.06 : 10) });
  sim.car.v = 8;
  let lift = 0;
  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, new Set());
    lift = Math.max(lift, Math.abs(sim.state().bodyLift));
  }
  assert.ok(lift > 0.01 && lift <= 0.04);
  assert.equal(sim.state().z, 10.06);
  assert.ok(Math.abs(sim.state().bodyLift) < 1e-6);
  sim.reset();
  assert.equal(sim.state().bodyLift, 0);
});

test('the taxi leans further than the GT and settles after the same steering pulse', () => {
  const peak = (model) => {
    const sim = drive(model);
    sim.car.v = 14;
    let angle = 0;
    for (let i = 0; i < 180; i++) {
      sim.step(1 / 60, new Set(i < 45 ? ['KeyA'] : []));
      angle = Math.max(angle, sim.state().bodyRoll);
    }
    assert.ok(Math.abs(sim.state().bodyRoll) < 0.0001);
    return angle;
  };
  assert.ok(peak('taxi') > peak('gt'));
});

for (const model of ['gt', 'taxi']) {
  test(model + ' overlapping pedals match S from the first tick, including a 200 ms overlap', () => {
    for (const hz of [30, 60, 120])
      for (const wet of [0, 0.65, 1]) {
        const normal = drive(model),
          overlap = drive(model),
          held = drive(model);
        for (const { car } of [normal, overlap, held]) {
          car.v = 60 / 3.6;
          car.wet = wet;
        }
        const s = new Set(['KeyS']);
        const both = new Set(['KeyW', 'KeyS']);
        const arrows = new Set(['ArrowUp', 'ArrowDown']);
        for (let i = 0; i < 4 * hz && normal.car.v > 0; i++) {
          normal.step(1 / hz, s);
          overlap.step(1 / hz, i < hz / 5 ? both : s);
          held.step(1 / hz, arrows);
          assert.equal(overlap.car.v, normal.car.v);
          assert.equal(overlap.state().distance, normal.state().distance);
          assert.equal(held.car.v, Math.max(0, normal.car.v));
          assert.ok(held.state().braking);
        }
        held.step(0.5, arrows);
        assert.equal(held.car.v, 0);
      }
  });

  test(model + ' opposed pedals stop in reverse, hold on slopes and release in either direction', () => {
    for (const slope of [-0.08, 0.08])
      for (const release of ['KeyW', 'ArrowDown']) {
        const height = (x) => 10 + slope * x;
        const sim = drive(model, { ...flat, heightAt: height, roadAt: height });
        const keys = new Set(['KeyW', 'ArrowDown']);
        sim.car.v = -4;
        sim.step(0.1, keys);
        assert.ok(sim.car.v > -4 && sim.car.v < 0);
        sim.step(1, keys);
        assert.equal(sim.car.v, 0);
        sim.step(1, keys);
        assert.equal(sim.car.v, 0);
        assert.ok(sim.state().braking);
        keys.delete(release);
        sim.step(0.25, keys);
        assert.ok(release === 'KeyW' ? sim.car.v < 0 : sim.car.v > 0);
      }
  });

  test(model + ' Space overrides opposed pedals and X retains its own rear brake', () => {
    const full = drive(model),
      both = drive(model),
      hand = drive(model);
    for (const { car } of [full, both, hand]) car.v = 12;
    full.step(0.25, new Set(['Space']));
    both.step(0.25, new Set(['KeyS', 'ArrowUp', 'Space']));
    hand.step(0.25, new Set(['KeyX']));
    assert.equal(full.car.v, both.car.v);
    assert.ok(hand.car.pressure > 0 && hand.car.v > full.car.v);
  });
}
