import { streaming } from '../../src/babylon/streaming.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from '@babylonjs/core';
import { ragdollTrial, roster, urbanLevel } from '../../src/babylon/urban-cast.js';

function crowd(n) {
  return {
    people: Array.from({ length: n }, () => ({ scale: 1, travel: 0, phase: 0, pause: 0 })),
    _packed: Array.from({ length: n }, (_, i) => i),
    torso: { count: n, instanceMatrix: { array: new Float32Array(n * 16) } },
    feet: { instanceMatrix: { array: new Float32Array(n * 32) } },
  };
}
function setup(n, broken = false, enableMotors = false) {
  const people = crowd(n);
  const actors = [];
  const load = async (index) => {
    if (broken) throw Error('offline');
    const actor = {
      mesh: {
        position: new Vector3(),
        rotation: new Vector3(),
        scaling: new Vector3(),
        uniqueId: actors.length,
        setEnabled(value) {
          this.visible = value;
        },
      },
      camera: () => index,
      entry: { key: index },
      move() {},
      fall() {},
      detail(distance, lod) {
        this.level = lod;
      },
    };
    actors.push(actor);
    return actor;
  };
  const cast = roster(load, undefined, undefined, enableMotors);
  cast.seed(people.people);
  let time = 0;
  const step = (x) => cast.update(people, { x, y: 0 }, (time += 0.1), 1);
  return { people, actors, cast, step };
}
test('one walking rig from 80 m to the curb and back, with hysteresis', async () => {
  assert.deepEqual(
    [14, 15, 39, 40].map((d) => urbanLevel(d)),
    [0, 1, 1, 2]
  );
  const { cast, actors, step } = setup(1);
  step(80);
  assert.ok(cast.replaced.has(0));
  await cast.ready();
  for (const [d, level] of [
    [80, 2],
    [39, 2],
    [37, 1],
    [15, 1],
    [13, 0],
    [2, 0],
    [15, 0],
    [17, 1],
    [41, 1],
    [43, 2],
  ]) {
    step(d);
    const [p] = cast.snapshot();
    assert.equal(p.mesh, 0);
    assert.equal(p.lod, level);
    assert.equal(actors[0].level, level);
    assert.equal(cast.visibleCount, 1);
  }
  step(110);
  assert.equal(cast.visibleCount, 0);
  assert.equal(actors[0].mesh.visible, false);
  step(82);
  assert.equal(cast.snapshot()[0].mesh, 0);
});
test('32 looks before repetition, independent rigs, three imports per batch and stable density selection', async () => {
  const { cast, actors, step, people } = setup(33);
  for (let i = 1; i <= 11; i++) {
    step(35);
    await cast.ready();
    assert.equal(actors.length, i * 3);
  }
  step(35);
  const all = cast.snapshot();
  assert.equal(new Set(all.map((p) => p.key)).size, 32);
  assert.equal(new Set(all.map((p) => p.mesh)).size, 33);
  people.people = [people.people[32], people.people[0]];
  people.torso.count = 2;
  people._packed = [1, 0];
  step(28);
  people._packed.reverse();
  step(20);
  assert.deepEqual(
    cast.snapshot().map((p) => p.mesh),
    [0, 32]
  );
  assert.equal(actors.filter((a) => a.mesh.visible).length, 2);
});
test('a failed model releases its procedural fallback and does not retry every frame', async (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const { cast, step } = setup(1, true);
  step(33);
  await cast.ready();
  step(33);
  step(10);
  assert.equal(cast.replaced.size, 0);
  assert.equal(warning.mock.callCount(), 1);
});

test('an import finishing after culling stays hidden until its owner returns', async () => {
  const { cast, actors, step } = setup(1);
  step(70);
  step(120);
  await cast.ready();
  assert.equal(actors[0].mesh.visible, false);
  assert.deepEqual(cast.snapshot(), []);
  step(80);
  assert.equal(actors[0].mesh.visible, true);
  assert.equal(actors.length, 1);
});

test('4K limits dynamic shadows without swapping visible actors', async () => {
  const { people } = setup(6);
  const shadowed = new Set();
  const shadow = { addShadowCaster: (m) => shadowed.add(m), removeShadowCaster: (m) => shadowed.delete(m) };
  const cast = roster(
    async (index) => ({
      entry: { key: index },
      mesh: { position: new Vector3(), rotation: new Vector3(), scaling: new Vector3(), setEnabled() {} },
      detail() {},
      move() {},
      fall() {},
    }),
    shadow
  );
  for (let i = 0; i < 3; i++) {
    cast.update(people, { x: 2, y: 0 }, i, 4);
    await cast.ready();
  }
  assert.equal(shadowed.size, 4);
  const map = { renderList: [] };
  const view = streaming(
    { meshes: [] },
    [],
    { getShadowMap: () => map },
    {},
    { restoreShadows: cast.restoreShadows }
  );
  shadowed.clear();
  view.select(new Vector3(), 4);
  assert.equal(shadowed.size, 4);
  assert.equal(cast.visibleCount, 6);
  cast.update(people, { x: 42, y: 0 }, 4, 4);
  assert.equal(shadowed.size, 0);
  assert.equal(cast.visibleCount, 6);
});

test('inspection keeps the same walker when distance ordering flips', async () => {
  const { people, cast, step } = setup(2);
  people.torso.instanceMatrix.array[28] = 10;
  step(2);
  await cast.ready();
  step(2);
  assert.equal(cast.cameras[0](1), 16);
  step(9);
  assert.equal(cast.cameras[0](2), 16);
  step(42);
  assert.equal(cast.cameras[0](1), undefined);
});

test('a pivot follows the simulation even between distant pose updates', () => {
  const { people, cast, actors } = setup(1);
  const eye = { x: 55, y: 0 };
  const m = people.torso.instanceMatrix.array;
  m[0] = 1;
  cast.update(people, eye, 0, 1);
  return cast.ready().then(() => {
    cast.update(people, eye, 0, 1);
    people.people[0].pivot = 0.65;
    m[0] = Math.cos(0.18);
    m[2] = -Math.sin(0.18);
    cast.update(people, eye, 1 / 30, 1);
    assert.ok(Math.abs(actors[0].mesh.rotation.y - 0.18) < 1e-6);
  });
});

test('NPC motors require both Play test mode and an explicit trial', async () => {
  for (const query of ['', 'test=1', 'ragdoll=1', 'test=0&ragdoll=1', 'test=1&ragdoll=0'])
    assert.equal(ragdollTrial(new URLSearchParams(query)), false);
  assert.equal(ragdollTrial(new URLSearchParams('test=1&ragdoll=1')), true);
  const { people, actors, step, cast } = setup(1);
  step(0);
  await cast.ready();
  const response = { encounter: { balance: { age: 0.1 } } };
  people.reactions = new Map([[people.people[0], response]]);
  actors[0].balance = () => {};
  actors[0].motors = () => assert.fail('unexpected motor');
  step(0);
  assert.equal(response.ragdoll, false);
});

test('only four near NPCs get motors, vehicle first, with no carry across events or culling', async () => {
  const { people, actors, step, cast } = setup(6, false, true);
  for (let i = 0; i < 6; i++) people.torso.instanceMatrix.array[16 * i + 12] = i;
  for (let i = 0; i < 2; i++) {
    step(0);
    await cast.ready();
  }
  const responses = people.people.map(() => ({ encounter: { balance: { age: 0.1 } } }));
  people.reactions = new Map(people.people.map((w, i) => [w, responses[i]]));
  const hit = { time: 0, speed: 1 };
  responses[5].hit = hit;
  const started = [];
  for (const a of actors) {
    a.balance = () => {};
    a.motors = (event) => {
      started.push(event);
      return { event, begin() {}, finish() {} };
    };
  }
  step(0);
  step(0);
  assert.deepEqual(
    responses.map((r) => r.ragdoll),
    [true, true, true, false, false, true]
  );
  assert.equal(started.length, 4);
  assert.equal(started[0], hit);
  responses[5].hit = null;
  responses[0].encounter = null;
  step(0);
  assert.deepEqual(
    responses.map((r) => r.ragdoll),
    [false, true, true, true, true, false]
  );
  step(23);
  assert.ok(responses.every((r) => !r.ragdoll));
  step(0);
  step(120);
  step(0);
  assert.equal(started.length, 14);
});
