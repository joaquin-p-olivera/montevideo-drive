import test from 'node:test';
import assert from 'node:assert/strict';
import { Walker } from '../src/foot-controller.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);
function keys(...held) {
  const down = (...codes) => codes.some((k) => held.includes(k));
  return { down, axis: (neg, pos) => Number(down(...pos)) - Number(down(...neg)) };
}

function fixture(wall = Infinity) {
  let vz = 0;
  const physics = {
    resets: 0,
    jumps: 0,
    ticks: 0,
    reset() {
      vz = 0;
      this.resets++;
    },
    floorAt: () => 3,
    step(p, vx, vy, jump, dt) {
      this.ticks++;
      if (jump) {
        this.jumps++;
        vz = 4;
      }
      p.x = Math.min(wall, p.x + vx * dt);
      p.y += vy * dt;
      vz -= 10 * dt;
      p.z = Math.max(3, p.z + vz * dt);
      if (p.z === 3) vz = 0;
      return { grounded: p.z === 3, verticalSpeed: vz };
    },
  };
  const walker = new Walker(physics);
  walker.place(0, 0, 3, 0);
  return walker;
}

function move(walker, input, yaw = 0, seconds = 1, fps = 60) {
  for (let i = 0; i < seconds * fps; i++) walker.update(1 / fps, input, yaw);
}

test('WASD follows camera yaw, right is clockwise and opposing keys cancel', () => {
  for (const [key, dx, dy] of [
    ['KeyW', 0, 1],
    ['KeyS', 0, -1],
    ['KeyD', 1, 0],
    ['KeyA', -1, 0],
  ]) {
    const w = fixture();
    move(w, keys(key), Math.PI / 2);
    close(w.speed, 1.65);
    assert.ok(w.pos.x * dx + w.pos.y * dy > 1.5);
    close(w.pos.x * dy - w.pos.y * dx, 0);
    move(w, keys('KeyW', 'KeyS', 'KeyA', 'KeyD'));
    close(w.speed, 0);
  }
});

test('walk and sprint accelerate smoothly with equal straight and diagonal distances', () => {
  for (const [modifier, speed] of [
    ['', 1.65],
    ['ShiftLeft', 5.4],
    ['ShiftRight', 5.4],
  ]) {
    const a = fixture(),
      b = fixture();
    const straight = keys('KeyW', modifier),
      diagonal = keys('KeyW', 'KeyD', modifier);
    a.update(1 / 60, straight, 0);
    b.update(1 / 60, diagonal, 0);
    assert.ok(a.speed > 0 && a.speed < speed);
    close(a.speed, b.speed);
    move(a, straight);
    move(b, diagonal);
    close(a.speed, speed);
    close(b.speed, speed);
    close(a.pos.x, Math.hypot(b.pos.x, b.pos.y));
    a.update(1 / 60, keys(), 0);
    assert.ok(a.speed > 0 && a.speed < speed);
  }
});

test('fixed steps produce identical acceleration, turning and braking at 30–144 Hz', () => {
  function run(fps) {
    const w = fixture();
    move(w, keys('KeyW', 'ShiftLeft'), 0.3, 1, fps);
    move(w, keys('KeyA', 'Space'), -1.7, 1, fps);
    move(w, keys(), 0, 1, fps);
    assert.equal(w.physics.ticks, 360);
    return { pos: w.pos, speed: w.speed, heading: w.heading };
  }
  for (const fps of [30, 120, 144]) assert.deepEqual(run(fps), run(60));
});

test('the body turns gradually across the angle wrap and holds its bearing at rest', () => {
  const w = fixture();
  w.place(0, 0, 3, Math.PI - 0.1);
  w.update(1 / 60, keys('KeyW'), -Math.PI + 0.1);
  assert.ok(w.heading > Math.PI - 0.1 && w.heading < Math.PI);
  const heading = w.heading;
  move(w, keys(), 1.5);
  close(w.heading, heading);
});

test('a tap survives a fractional frame but has no repeat, double jump or buffered landing jump', () => {
  const w = fixture();
  w.update(1 / 240, keys('Space'), 0);
  assert.equal(w.physics.jumps, 0);
  w.update(1 / 240, keys(), 0);
  assert.equal(w.grounded, false);
  assert.ok(w.pos.z > 3 && w.verticalSpeed > 0);
  move(w, keys('Space'), 0, 2);
  assert.equal(w.physics.jumps, 1);
  assert.equal(w.grounded, true);
  close(w.verticalSpeed, 0);
  move(w, keys());
  move(w, keys('Space'), 0, 2);
  assert.equal(w.physics.jumps, 2);
});

test('speed measures accepted horizontal travel and a wall stores no residual push', () => {
  const w = fixture(0.5);
  move(w, keys('KeyW', 'ShiftLeft'));
  close(w.pos.x, 0.5);
  close(w.speed, 0);
  move(w, keys('KeyW', 'KeyA'));
  close(w.pos.x, 0.5);
  assert.ok(w.pos.y > 0 && w.speed > 0);
  w.update(1 / 60, keys('KeyS'), 0);
  assert.ok(w.pos.x < 0.5);
});

test('place resets momentum, partial frames and pending jumps, preserving the position reference', () => {
  const w = fixture(),
    pos = w.pos;
  move(w, keys('KeyW'));
  w.update(1 / 240, keys('Space'), 0);
  w.place(1, 2, undefined, 0.7);
  assert.equal(w.pos, pos);
  assert.deepEqual(w.pos, { x: 1, y: 2, z: 3 });
  assert.equal(w.physics.resets, 2);
  close(w.heading, 0.7);
  close(w.speed, 0);
  w.update(1 / 240, keys(), 0);
  assert.equal(w.physics.ticks, 120);
  w.update(1 / 240, keys(), 0);
  assert.equal(w.physics.jumps, 0);
  w.place(0, 0, 5, 0);
  assert.equal(w.grounded, false);
  w.update(0.1, keys(), 0);
  assert.ok(w.verticalSpeed < 0);
});

test('walking, jumping and stopping against a parked car agree with both physics engines', async () => {
  const { createFootPhysics } = await import('../src/foot-physics.mjs');
  const { default: R } = await import('@dimforge/rapier3d-compat');
  await R.init();
  for (const RAPIER of [null, R]) {
    const physics = createFootPhysics({
      ground: { heightAt: () => 3 },
      RAPIER,
      obstacles: () => [{ x: 12, y: 0, heading: 0, half: 2, width: 1 }],
    });
    try {
      const w = new Walker(physics);
      w.place(0, 0, 3, 0);
      move(w, keys('KeyW', 'ShiftLeft'));
      assert.ok(Math.abs(w.pos.x - 4.3) < 0.05 && Math.abs(w.pos.y) < 0.05);
      move(w, keys('KeyW', 'ShiftLeft', 'Space'), 0, 0.4);
      assert.ok(!w.grounded && w.pos.z > 3.7);
      move(w, keys('KeyW', 'ShiftLeft', 'Space'), 0, 2);
      assert.ok(w.grounded && w.speed < 0.05);
      assert.ok(w.pos.x > 9.6 && w.pos.x <= 9.69);
      move(w, keys('KeyS'));
      assert.ok(w.pos.x < 8.3);
    } finally {
      physics.dispose();
    }
  }
});
