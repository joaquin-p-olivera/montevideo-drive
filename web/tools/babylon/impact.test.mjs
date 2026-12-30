import { loseBalance } from '../../src/babylon/balance.js';
import { nearWalkers } from '../../src/babylon/people.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NullEngine, Scene } from '@babylonjs/core';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { publishCast } from './diversity-assets.mjs';
import { contact, impacts, witness, rejoin } from '../../src/babylon/impact.js';
import { skeleton } from '../../src/babylon/fall.js';
import { updateReactions, resetReactions } from '../../src/babylon/pedestrian-reactions.mjs';
const bumper = { x: -2, y: 0, half: 2, width: 0.9, heading: 0 };
const person = { x: 0, y: 0, vx: 0, vy: 0, yaw: 0 };
test('swept bumper respects closing speed, reversal, heading, clearance and offset', () => {
  assert.equal(contact(person, bumper, 0, 0.05), undefined);
  assert.equal(contact(person, bumper, -6, 0.05), undefined);
  assert.equal(contact({ ...person, vx: 6 }, bumper, 5, 0.05), undefined);
  assert.equal(contact({ ...person, y: 1.2 }, bumper, 8, 0.05), undefined);
  assert.equal(contact(person, { ...bumper, x: -1 }, 12, 0.1).speed, 12);
  assert.ok(contact(person, { ...bumper, x: 2 }, -4, 0.05).dx < 0);
  assert.ok(contact(person, { ...bumper, x: 0, y: -2, heading: Math.PI / 2 }, 5, 0.05).dz < 0);
  const edge = contact({ ...person, y: 0.88 }, bumper, 8, 0.05);
  assert.ok(edge.speed < 8 && edge.dz < 0);
});
test('a parked player cannot hit walkers, an active vehicle hits once and reset clears memory', () => {
  const player = {
    mesh: { visible: true },
    parked: true,
    v: 4,
    heading: 0,
    vehicleShape: bumper,
    pos: { x: -2, y: 0 },
  };
  const traffic = { player, cars: [] };
  const walker = Object.freeze({ travel: 0 });
  const crowd = {
    traffic,
    people: [walker],
    _packed: [0],
    torso: { count: 1, instanceMatrix: { array: new Float32Array(16) } },
  };
  const frame = (t) => updateReactions(crowd, person, t, false)[0];
  frame(0);
  assert.ok(!frame(0.1).hit);
  player.parked = false;
  const hit = frame(0.2).hit;
  assert.equal(hit.speed, 4);
  assert.equal(frame(0.2).hit, hit);
  assert.equal(frame(0.3).hit, hit);
  resetReactions(traffic);
  assert.ok(!frame(0).hit);
});
test('a witness notices a fall with delay and yields to danger', () => {
  const victim = { ...person },
    observer = { ...person, y: 3 };
  const traffic = { cars: [{ body: bumper, v: 6 }] };
  const frame = [victim, observer];
  impacts(frame, null, traffic, 1, 0.05);
  witness(observer, frame, 1);
  assert.ok(!observer.kind);
  witness(observer, frame, 1.5);
  assert.equal(observer.kind, 'accident');
  observer.kind = 'danger';
  observer.priority = 5;
  witness(observer, frame, 1.6);
  assert.equal(observer.kind, 'danger');
  impacts(frame, null, traffic, 6, 0.1);
  assert.ok(!victim.hit);
});
test('both rigs settle, brace and resume with bounded joint motion', (t) => checkRigs(t, false));
test('active motors stay within the same anatomical and floor limits', (t) => checkRigs(t, true));
async function checkRigs(t, active) {
  const tmp = await mkdtemp(join(tmpdir(), 'calle-'));
  const engine = new NullEngine();
  t.after(async () => {
    engine.dispose();
    await rm(tmp, { recursive: true, force: true });
  });
  await publishCast(join(tmp, 'babylon/diversity'));
  t.mock.method(
    globalThis,
    'fetch',
    async (path) =>
      new Response(
        await readFile(
          path.startsWith('./models/') ? new URL('../../public/' + path, import.meta.url) : join(tmp, path)
        )
      )
  );
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const get = await catalog(scene);
  const timings = [],
    rigs = [];
  for (const index of [16, 17]) {
    const actor = await loadCivilian(scene, 'commuter', null, await get(index));
    rigs.push(actor);
    const nodes = Object.fromEntries(actor.assets.transformNodes.map((n) => [n.name.slice(6), n]));
    const position = (name) => nodes[name].computeWorldMatrix(true).getTranslation();
    const walker = { travel: 0, speed: 0 };
    const ground = (x) => (x > 0.85 ? 0.105 : 0);
    const barrier = { x: 2, z: 0, base: 0, height: 1.55, half: 0.55, width: 1, heading: 0 };
    const hit = { ...contact(person, bumper, 5, 0.05), time: 0 };
    const rag = skeleton(nodes, hit);
    for (let j = 0; j < 240; j++) rag.advance(ground, [barrier]);
    for (const { p, radius } of Object.values(rag.particles)) {
      assert.ok(p.y >= ground(p.x) - 0.001 + radius);
      assert.ok(p.x <= 1.451 - radius || Math.abs(p.z) > 1);
    }
    for (let i = 0; i <= 90; i++) {
      const t = i / 60;
      actor.move(t, true, i === 0, walker, null, ground);
      actor.fall(t, hit, ground, [barrier]);
      assert.ok(position('Pelvis').x < 1.32);
    }
    if (active) {
      // Identical control trajectory, different sample rates and reactions
      // from an obstacle alongside the forearm. Measure the live hand.
      function reach(hz, boxes = []) {
        const r = loseBalance({ x: 0, y: 0, pushX: 1, pushY: 0, strength: 4 }, 0, {
          floorAt: () => 0,
          canStand: () => true,
        });
        actor.mesh.rotation.y = 0;
        const motor = actor.motors(r);
        for (let i = 0; i <= hz / 3; i++) {
          r.age = i / hz;
          actor.move(r.age, true, !i, walker, null, () => 0);
          motor.begin(r.age);
          actor.balance(r, () => 0, false, motor);
          motor.finish({ supportHeight: () => 0, impactVehicles: boxes });
        }
        return position('L Hand');
      }
      const hand = reach(60);
      for (const hz of [30, 120]) assert.ok(hand.subtract(reach(hz)).length() < 0.055);
      const box = { ...barrier, x: hand.x - 0.1, z: hand.z, half: 0.16, height: 2 };
      assert.ok(hand.subtract(reach(60, [box])).length() > 0.01);
      // A remote obstacle must have no effect.
      assert.ok(hand.subtract(reach(60, [{ ...box, x: 20 }])).length() < 1e-5);
    }
    for (const speed of [1.7, 4.2, 8.33]) {
      const h = { ...contact(person, bumper, speed, 0.05), time: 0 };
      const previous = new Map();
      const motor = active ? actor.motors(h) : null;
      let peak = 0;
      let low = Infinity,
        ankle = Infinity,
        hand = Infinity;
      for (let i = 0; i < 330; i++) {
        const time = i / 60;
        actor.mesh.rotation.y = 0;
        actor.move(time, true, i === 0, walker, null, ground);
        const start = performance.now();
        motor?.begin(time);
        actor.fall(time, time < h.duration ? h : null, ground, [], [], motor);
        if (time < h.duration) motor?.finish({ supportHeight: ground });
        if (i > 10 && i < 130 && speed > 3) timings.push(performance.now() - start);
        // Compare rotations in parent space. A pole flip can leave the
        // endpoints close together while rotating the mesh almost 180°.
        for (const side of ['L ', 'R '])
          for (const part of ['Forearm', 'Calf']) {
            const name = side + part,
              q = nodes[name].rotationQuaternion.normalizeToNew();
            const last = previous.get(name);
            if (last)
              peak = Math.max(peak, (2 * Math.acos(Math.min(1, Math.abs(q.dot(last)))) * 180) / Math.PI);
            previous.set(name, q);
          }
        const hip = position('Pelvis');
        assert.ok(hip.asArray().every(Number.isFinite) && hip.y < 1.55);
        low = Math.min(hip.y, low);
        if (time > h.duration - 0.85)
          for (const side of ['L ', 'R ']) {
            const foot = position(side + 'Foot');
            ankle = Math.min(ankle, foot.y - ground(foot.x));
          }
        // Hands support the seated phase, before the knees extend.
        if (Math.abs(time - h.duration + 1.8) < 0.16)
          for (const side of ['L ', 'R ']) {
            const palm = position(side + 'Hand');
            hand = Math.min(hand, palm.y - ground(palm.x));
          }
      }
      t.diagnostic([active, index, speed, low, Number.isFinite(hand) ? hand : 'n/a', ankle, peak].join(' '));
      assert.ok(peak < 8);
      assert.ok(position('Pelvis').y > 0.79);
      if (speed < 2.8) assert.ok(low > 0.6);
      else {
        assert.ok(low < 0.31);
        assert.ok(ankle > 0.06);
        assert.ok(hand < 0.13);
      }
    }
    // Human contact uses the same rest frames but a different support
    // sequence. Check both sides of both Rocketbox rigs through the rise.
    for (const [pushX, pushY] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const event = loseBalance({ x: 0, y: 0, pushX, pushY, strength: 5 }, 0, {
        floorAt: () => 0,
        canStand: () => true,
      });
      const motor = active ? actor.motors(event) : null;
      let peak = 0,
        low = Infinity,
        palm = Infinity,
        knee = Infinity,
        last;
      for (let i = 0; i <= 225; i++) {
        const time = i / 60;
        event.age = time;
        actor.mesh.rotation.y = 0;
        actor.move(time, true, i === 0, walker, null, () => 0);
        motor?.begin(time);
        actor.balance(event, () => 0, false, motor);
        motor?.finish({ supportHeight: () => 0 });
        const pelvis = position('Pelvis');
        if (last) peak = Math.max(peak, Math.abs(pelvis.y - last.y));
        last = pelvis;
        low = Math.min(low, pelvis.y);
        assert.ok(position('Head').y > 0.135);
        for (const side of ['L ', 'R ']) {
          const hand = position(side + 'Hand').y;
          const shin = position(side + 'Calf').y;
          assert.ok(hand > 0.046 && shin > 0.055 && position(side + 'Toe0').y > -0.03);
          if (time >= 0.84 && time < 1.36) {
            palm = Math.min(palm, hand);
            knee = Math.min(knee, shin);
          }
        }
      }
      t.diagnostic([active, index, event.direction, low, peak, palm, knee].join(' '));
      assert.ok(low < (pushX === 1 ? 0.56 : pushX === -1 ? 0.2 : 0.28) && peak < 0.06);
      if (pushX === 1) assert.ok(palm < 0.16 && knee < 0.14);
      assert.ok(last.y > 0.79);
    }
  }
  // Drive the production selector with three walkers and only two slots.
  const select = nearWalkers(scene, { commuter: rigs[0], resident: rigs[1] });
  const packed = new Float32Array(48),
    feet = new Float32Array(96);
  const crowd = {
    people: [0, 1, 2].map(() => ({ travel: 0, scale: 1, speed: 1.3 })),
    _packed: [0, 1, 2],
    traffic: { cars: [{ body: bumper, v: 5 }] },
    torso: { count: 3, instanceMatrix: { array: packed } },
    feet: { instanceMatrix: { array: feet } },
    supportHeight: () => 0,
  };
  const candidates = crowd.people.map((p, i) => {
    packed[i * 16] = 1;
    packed[i * 16 + 14] = i === 2 ? 0 : 3 + i;
    feet[i * 32 + 13] = feet[i * 32 + 29] = 15.073;
    return { i, id: i, d: (i + 1) ** 2, idle: true };
  });
  for (let i = 0; i <= 110; i++) {
    const now = i / 20;
    if (i === 2) crowd.traffic.cars.length = 0;
    updateReactions(crowd, person, now, false);
    const visible = new Set();
    assert.equal(select(candidates, crowd, now, 2, visible), 2);
    if (i === 40) {
      assert.ok(visible.has(2));
      const actor = rigs.find((a) => a.mesh.position.z === 188);
      const pelvis = actor.assets.transformNodes.find((n) => n.name === 'Bip01 Pelvis');
      assert.ok(pelvis.computeWorldMatrix(true).getTranslation().y < 0.35);
    }
    if (i === 110) assert.ok(!visible.has(2));
  }
  timings.sort((a, b) => a - b);
  t.diagnostic(
    'fall ms/rig, n=' +
      timings.length +
      ' median=' +
      timings[Math.floor(timings.length * 0.5)] +
      ' p95=' +
      timings[Math.floor(timings.length * 0.95)]
  );
}

test('rejoining a moving route is bounded and cannot carry over to a new walker', () => {
  const slot = { mesh: { position: { x: 0, y: 0, z: 0 } } },
    pos = slot.mesh.position;
  const walker = { speed: 1.4, travel: 0 },
    hit = { speed: 5, time: 0, duration: 4.6 };
  let last = 0;
  for (let i = 0; i <= 60; i++) {
    const t = i / 10;
    pos.x = walker.travel = walker.speed * t;
    const p = rejoin(slot, walker, t < 4.6 ? hit : null, t, (x) => 0.05 * x);
    if (t < 3.7) assert.equal(p.travel, 0);
    assert.ok(pos.x - last <= 0.251);
    assert.equal(walker.travel, t * walker.speed);
    last = pos.x;
  }
  pos.x = 35;
  rejoin(slot, { speed: 1.2 }, null, 6.01);
  assert.equal(pos.x, 35);
});
