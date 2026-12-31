import assert from 'node:assert/strict';
import test from 'node:test';
import { personalSpace } from '../../src/babylon/personal-space.js';
import { Walker } from '../../src/foot-controller.mjs';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { RAPIER } from '../../src/rapier-pilot.mjs';

await RAPIER.init();
function scene(t, engine, ground = { heightAt: () => 0 }) {
  const walker = new Walker(createFootPhysics({ ground, RAPIER: engine }));
  t.after(() => walker.physics.dispose());
  walker.place(0, 0, 0);
  const space = personalSpace();
  const npc = { speed: 0, path: {} };
  const input = {
    axis: (_, keys) => Number(keys.includes('KeyW')),
    down: (key) => key === 'ShiftLeft',
  };
  function step(x, y, dt, heading = 0, z = 0) {
    space.begin(walker);
    const b = space.place(npc, x, y, z, heading, dt);
    space.end();
    return b;
  }
  return { space, walker, npc, input, step };
}
for (const engine of [null, RAPIER]) {
  for (const hz of [30, 60, 120]) {
    test(
      (engine ? 'Rapier' : 'JS') + ' sprint projects a single shove and recovers at ' + hz + ' Hz',
      (t) => {
        const { step, walker, input } = scene(t, engine);
        step(2.7, -0.08, 0);
        let closest = Infinity,
          peak = 0,
          impulse = 0,
          offset = 0,
          last;
        for (let i = 0; i < hz * 2; i++) {
          walker.update(1 / hz, input, 0);
          const b = step(2.7, -0.08, 1 / hz);
          if (!b) continue;
          closest = Math.min(closest, Math.hypot(b.x - walker.pos.x, b.y - walker.pos.y));
          peak = Math.max(peak, b.shock);
          impulse = Math.max(impulse, walker.blockedSpeed);
          offset = Math.max(offset, Math.abs(b.oy));
          if (last) assert.ok(Math.abs(b.brush - last.brush) <= 11 / hz);
          last = { ...b };
        }
        assert.ok(closest >= 0.5599);
        assert.ok(impulse > 3 && peak > 0.85 && offset > 0.42);
        assert.ok(walker.pos.x > 5);
        assert.ok(last.shock < 0.1);
      }
    );
  }
}

test('approaching pedestrians commit to a side, return and keep their route identity', (t) => {
  const { walker, space, npc, step } = scene(t, null);
  npc.speed = 1.45;
  const before = structuredClone(npc);
  let closest = Infinity,
    offset = 0;
  for (let i = 0; i < 220; i++) {
    const b = step(2.5 - (i * 1.45) / 60, 0, 1 / 60, Math.PI);
    closest = Math.min(closest, Math.hypot(b.x, b.y));
    offset = Math.max(offset, Math.abs(b.oy));
    assert.equal(b.shock, 0);
  }
  assert.ok(closest > 0.62 && offset > 0.68);
  assert.ok(Math.abs(space.get(npc).oy) < 0.01);
  assert.deepEqual(npc, before);
  space.begin(null);
  assert.equal(walker.contacts, null);
  assert.equal(space.get(npc), undefined);
});
test('a parked obstacle prevents an unsafe sidestep and holding input does not repeat the shock', (t) => {
  const { walker, step, input } = scene(t, null, {
    heightAt: () => 0,
    roofAt: (x, y) => (Math.abs(y) > 0.32 || x > 2.82 ? 3 : 0),
  });
  step(2.5, 0, 0);
  let pulses = 0,
    high = false;
  for (let i = 0; i < 240; i++) {
    walker.update(1 / 60, input, 0);
    const b = step(2.5, 0, 1 / 60);
    if (b.shock > 0.1 && !high) pulses++;
    high = b.shock > 0.1;
    assert.ok(Math.abs(b.y) <= 0.01);
    assert.ok(walker.pos.x <= 1.951);
    assert.ok(Math.hypot(walker.pos.x - b.x, walker.pos.y - b.y) >= 0.5599);
  }
  assert.equal(pulses, 1);
  walker.update(0.1, input, Math.PI);
  assert.ok(walker.pos.x < 1.9);
});
test('no ghost after repacking, teleporting, changing elevation, or resetting', (t) => {
  const { walker, step, space, npc } = scene(t, null);
  step(0.7, 0, 1 / 60);
  assert.ok(space.get(npc));
  space.begin(walker);
  space.end();
  assert.equal(space.get(npc), undefined);
  assert.equal(step(0.7, 0, 1 / 60, 0, 3), undefined);
  step(0.7, 0, 1 / 60);
  walker.place(10, 8, 0);
  space.begin(walker);
  assert.equal(space.get(npc), undefined);
  space.reset();
  assert.equal(walker.contacts, null);
});

test('two converging pedestrians leave space for each other around the player', (t) => {
  const { space, walker, npc } = scene(t, null);
  space.begin(walker);
  const first = space.place(npc, 0.58, 0, 0, 0, 1 / 60);
  const second = space.place({ ...npc }, 0.5, 0.01, 0, 0, 1 / 60);
  space.end();
  assert.ok(Math.hypot(first.x - second.x, first.y - second.y) >= 0.4999);
  assert.ok(Math.hypot(second.x, second.y) >= 0.5599);
});

test('a glancing contact removes only inward speed and releases when driving', (t) => {
  const { walker, step, space } = scene(t, null);
  step(0.56, 0, 1 / 60);
  assert.deepEqual(walker.contacts.slide(walker.pos, 4, -2, 1 / 120), { x: 0, y: -2 });
  assert.deepEqual(walker.contacts.slide(walker.pos, -3, 1, 1 / 120), { x: -3, y: 1 });
  space.begin(undefined);
  space.end();
  assert.equal(walker.contacts, null);
});

test('no anticipatory dodge during a crossing, traffic escape or conversation', (t) => {
  const { npc, step } = scene(t, null);
  npc.speed = 1.5;
  for (const overrides of [{ path: { dir: [1, 0] } }, { escape: {} }, { social: true }]) {
    Object.assign(npc, { path: {}, escape: null, social: false }, overrides);
    const body = step(1, 0, 1 / 30, Math.PI);
    assert.equal(body.avoid, 0);
    assert.equal(body.brush, 0);
    assert.equal(body.y, 0);
  }
});

test('a high ledge on the chosen side keeps the pedestrian on the clear route', (t) => {
  const { npc, step } = scene(t, null, { heightAt: (_, y) => (Math.abs(y) > 0.35 ? 0.45 : 0) });
  npc.speed = 1.5;
  for (let i = 0; i < 24; i++) {
    const body = step(1, 0, 1 / 30, Math.PI);
    assert.ok(Math.abs(body.y) <= 0.35);
    assert.equal(body.z, 0);
    assert.equal(body.wait, false);
  }
});

function strike(t, speed, heading = 0, ground) {
  const { walker, space, npc } = scene(t, null, ground);
  function frame(dt) {
    space.begin(walker, dt);
    const b = space.place(npc, 0.56, 0, 0, heading, dt);
    space.end();
    return b;
  }
  frame(0);
  walker.contacts.slide(walker.pos, speed, 0, 1 / 120);
  const body = frame(1 / 60);
  return { walker, space, npc, frame, body };
}

test('only a fast normal impulse commits to a fall, with direction in pedestrian space', (t) => {
  const walk = strike(t, 1.65);
  assert.ok(!walk.body.balance && !walk.walker.contacts.stumble);
  const jog = strike(t, 3.4);
  assert.equal(jog.body.balance.kind, 'trip');
  assert.ok(jog.walker.contacts.stumble);
  for (const [angle, direction] of [
    [0, 'forward'],
    [Math.PI, 'back'],
    [Math.PI / 2, 'side'],
    [-Math.PI / 2, 'side'],
  ]) {
    const { body, walker, frame } = strike(t, 5.2, angle);
    assert.equal(body.balance.kind, 'fall-' + direction);
    assert.ok(body.wait && walker.contacts.stumble);
    if (direction === 'side') assert.equal(body.balance.side, -Math.sign(angle));
    walker.pos.x = -7;
    for (let i = 0; i < 90; i++) frame(1 / 60);
    assert.equal(walker.contacts.stumble, null);
    assert.ok(body.balance && body.wait);
    const x = body.x,
      y = body.y;
    for (let i = 0; i < 60; i++) frame(1 / 60);
    assert.ok(Math.hypot(body.x - x, body.y - y) < 1e-5);
    for (let i = 0; i < 76; i++) frame(1 / 60);
    assert.equal(body.balance, null);
  }
});

test('an obstacle supports a brace, a steep drop only shortens the step', (t) => {
  const wall = strike(t, 5.2, 0, { heightAt: () => 0, roofAt: (x) => (x > 1.59 ? 4 : 0) });
  assert.equal(wall.body.balance.kind, 'brace');
  for (let i = 0; i < 90; i++) {
    const b = wall.frame(1 / 60);
    assert.ok(b.x < 1.3 && b.z === 0);
  }
  const edge = strike(t, 5.2, 0, { heightAt: (x) => (x > 1.5 ? -1 : 0) });
  assert.equal(edge.body.balance.kind, 'trip');
  assert.ok(edge.body.balance.reach < 1);
});

test('the nearest neighbour can catch one decaying impulse in either update order', (t) => {
  for (const reverse of [false, true]) {
    const { walker, space, npc } = scene(t, null);
    const second = { ...npc },
      third = { ...npc };
    const list = [
      [npc, 0.56, 0],
      [second, 1.18, -0.26],
      [third, 1.76, -0.5],
    ];
    if (reverse) list.reverse();
    function frame() {
      space.begin(walker, 1 / 60);
      for (const [p, x, y] of list) space.place(p, x, y, 0, 0, 1 / 60);
      space.end();
    }
    frame();
    walker.contacts.slide(walker.pos, 5.4, 0, 1 / 120);
    for (let i = 0; i < 38; i++) frame();
    assert.equal(space.get(second).balance.kind, 'chain');
    assert.ok(space.get(second).strength < space.get(npc).strength);
    assert.ok(!space.get(third).balance);
  }
});

test('traffic escape cancels a pending pedestrian reaction and frees its route', (t) => {
  const { body, frame, npc } = strike(t, 5);
  assert.ok(body.balance);
  npc.escape = { speed: 3 };
  frame(1 / 60);
  assert.equal(body.balance, null);
});

test('entering a car releases the walker but does not pop a fallen pedestrian upright', (t) => {
  const { walker, space, npc, body } = strike(t, 5);
  for (let i = 0; i < 240; i++) {
    space.begin(undefined, 1 / 60);
    space.place(npc, 0.56, 0, 0, 0, 1 / 60);
    space.end();
    assert.equal(walker.contacts, null);
    if (i < 190) assert.ok(body.balance && body.wait);
  }
  assert.ok(!body.balance);
  space.reset();
  assert.equal(space.get(npc), undefined);
});

for (const hz of [30, 60, 120]) {
  test('leaving the car preserves the fall and the return to the route at ' + hz + ' Hz', (t) => {
    const { walker, space, npc, body } = strike(t, 5);
    const fall = body.balance;
    const dt = 1 / hz;
    let x = 0.56;
    function tick(player) {
      const before = { x: body.x, y: body.y };
      if (!body.wait) x += 1.2 * dt;
      space.begin(player, dt);
      const current = space.place(npc, x, 0, 0, 0, dt);
      space.end();
      const step = Math.hypot(current.x - before.x, current.y - before.y);
      assert.ok(step < 3 * dt, 'unexpected step of ' + step + ' m');
      assert.equal(current, body);
      return step;
    }
    // Relative to the impact, board at 128/60 s and get out at 158/60 s.
    for (let i = 1; i < Math.round((128 * hz) / 60); i++) tick(walker);
    for (let i = 0; i < hz / 2; i++) tick(null);
    assert.equal(walker.contacts, null);
    walker.place(-0.5, 0, 0);
    assert.equal(tick(walker), 0);
    assert.equal(body.balance, fall);
    assert.ok(body.wait);
    assert.equal(walker.contacts.stumble, null);
    for (let i = 0; i < 2 * hz && body.balance; i++) tick(walker);
    assert.equal(body.balance, null);
    assert.ok(body.returning && !body.wait);
    // Play refreshes the scene synchronously on F, before the next timed step.
    function toggle(player) {
      const before = [body.x, body.y];
      space.begin(player, 0);
      const current = space.place(npc, x, 0, 0, 0, 0);
      space.end();
      assert.equal(current, body);
      assert.ok(current.returning);
      assert.deepEqual([current.x, current.y], before);
    }
    toggle(null);
    for (let i = 0; i < hz / 4; i++) tick(null);
    toggle(walker);
    for (let i = 0; i < 1.6 * hz; i++) tick(walker);
    assert.ok(!body.returning && !body.wait);
    assert.ok(Math.hypot(body.ox, body.oy) < 0.04);
    assert.ok(x > 2);
  });
}

for (const hz of [30, 60, 120]) {
  test(
    'a pedestrian turning at the route end sheds the residual fall offset while driving at ' + hz + ' Hz',
    (t) => {
      const { space, npc, body } = strike(t, 5);
      const dt = 1 / hz;
      let x = 0.56;
      function tick(yaw, pivot = false) {
        const before = [body.x, body.y];
        space.begin(null, dt);
        const current = space.place(npc, x, 0, 0, yaw, dt);
        space.end();
        const step = Math.hypot((current?.x ?? x) - before[0], (current?.y ?? 0) - before[1]);
        assert.ok(step < 3 * dt && (!pivot || step <= 0.05), 'unexpected step of ' + step + ' m');
        return current;
      }
      for (let i = 0; i < 4 * hz && body.balance; i++) tick(0);
      assert.ok(body.returning);
      for (let i = 0; i < hz; i++) {
        x += 1.2 * dt;
        tick(0);
      }
      assert.ok(body.ox > 0.2);
      for (let i = 0; i < 0.8 * hz; i++) if (!tick((i * Math.PI) / (0.8 * hz), true)) break;
      assert.ok(Math.hypot(body.ox, body.oy) < 0.04);
      assert.equal(space.get(npc), undefined);
    }
  );
}

test('teleporting on foot or explicitly resetting in the car discards a pending fall', (t) => {
  for (const inCar of [false, true]) {
    const { walker, space, npc } = strike(t, 5);
    if (inCar) space.begin(null);
    assert.ok(space.get(npc).balance);
    if (inCar) space.reset();
    walker.place(10, 8, 0);
    space.begin(walker);
    assert.equal(space.get(npc), undefined);
  }
});
