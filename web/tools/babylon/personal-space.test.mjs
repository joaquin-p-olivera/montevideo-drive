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
