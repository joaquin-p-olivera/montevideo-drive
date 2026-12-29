import test from 'node:test';
import assert from 'node:assert/strict';
import { playerMotion } from '../../src/babylon/player-motion.js';
import { Walker } from '../../src/foot-controller.mjs';
import { createFootPhysics } from '../../src/foot-physics.mjs';

const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
function sequence(fps) {
  const physics = createFootPhysics({ ground: { heightAt: () => 15 } });
  const walker = new Walker(physics);
  walker.place(0, 0, 15, 0);
  const update = playerMotion();
  update(walker, 0, 0);
  let keys = [];
  const input = {
    down: (...list) => list.some((k) => keys.includes(k)),
    axis: (negative, positive) => Number(input.down(...positive)) - Number(input.down(...negative)),
  };
  return function step(seconds, ...pressed) {
    keys = pressed;
    const frames = [];
    for (let i = 0; i < Math.round(fps * seconds); i++) {
      const { x, y } = walker.pos;
      walker.update(1 / fps, input, 0);
      const motion = update(walker, 1 / fps, Math.hypot(walker.pos.x - x, walker.pos.y - y));
      frames.push({
        ...motion.playerPose,
        travel: motion.travel,
        run: motion.run,
        flight: motion.flight,
        phase: motion.flightPhase,
        grounded: walker.grounded,
      });
    }
    return frames;
  };
}
for (const fps of [30, 60, 120]) {
  test('Half-turn alternates supports and settles without a yaw snap at ' + fps + ' Hz', () => {
    const step = sequence(fps);
    step(1, 'KeyW');
    const turn = step(1, 'KeyS');
    assert.ok(turn.some((f) => f.step > 0.5));
    assert.ok(turn.some((f) => f.step < -0.5));
    for (let i = 1; i < turn.length; i++)
      assert.ok(Math.abs(angle(turn[i].heading - turn[i - 1].heading)) * fps <= 8.401);
    assert.ok(Math.cos(turn[Math.round(0.45 * fps)].heading) < -0.99);
    assert.ok(Math.abs(turn.at(-1).bank) < 0.001);
  });
  test('Walk, jog, jump, landing and rest at ' + fps + ' Hz', () => {
    const step = sequence(fps);
    const walk = step(1, 'KeyW');
    assert.ok(walk.some((f) => f.lean > 0.05));
    assert.equal(walk.at(-1).run, 0);
    const run = step(1, 'KeyW', 'ShiftLeft');
    assert.ok(run.some((f) => f.run > 0.2 && f.run < 0.8));
    assert.equal(run.at(-1).run, 1);
    const jump = step(1.5, 'KeyW', 'ShiftLeft', 'Space');
    const air = jump.filter((f) => !f.grounded);
    assert.ok(air.length > fps * 0.7);
    assert.ok(air[0].phase < air.at(-1).phase);
    assert.ok(air.every((f) => f.travel === run.at(-1).travel && !f.step));
    const peak = Math.max(...jump.filter((f) => f.grounded).map((f) => f.lower));
    assert.ok(peak > 0.06 && peak <= 0.08);
    const brake = step(2);
    assert.ok(brake.some((f) => f.lean < -0.05));
    assert.equal(brake.at(-1).travel, brake.at(-fps).travel);
    assert.ok(brake.at(-1).lower < 0.001);
    assert.ok(Math.abs(brake.at(-1).shift - brake.at(-fps).shift) > 0.001);
  });
}
test('Heading wraps across north and restore clears transient offsets', () => {
  const update = playerMotion();
  const walker = { speed: 1.65, heading: Math.PI - 0.01, grounded: true };
  update(walker, 0, 0);
  walker.heading = -Math.PI + 0.01;
  assert.ok(Math.abs(update(walker, 1 / 60, 0.02).playerPose.look) < 0.03);
  walker.heading = 1;
  walker.speed = 0;
  const restored = update(walker, 0, 42);
  assert.equal(restored.travel, 0);
  assert.equal(restored.playerPose.heading, 1);
  assert.equal(restored.playerPose.bank, 0);
});

test('Sprint corners lean into the turn on either side and level out on exit', () => {
  const corner = (dir, ...modifiers) => {
    const step = sequence(60);
    step(1, 'KeyW', ...modifiers);
    const turn = step(1, dir, ...modifiers);
    assert.ok(Math.abs(turn.at(-1).bank) < 0.001);
    const sign = dir === 'KeyA' ? -1 : 1;
    assert.ok(turn.every((pose) => pose.bank * sign >= 0));
    return Math.max(...turn.map((pose) => Math.abs(pose.bank)));
  };
  for (const dir of ['KeyA', 'KeyD']) {
    const walk = corner(dir);
    const sprint = corner(dir, 'ShiftLeft');
    assert.ok(sprint > walk * 1.5 && sprint < 0.24);
  }
});
