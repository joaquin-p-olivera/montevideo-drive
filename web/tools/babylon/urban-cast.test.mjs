import { streaming } from '../../src/babylon/streaming.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { publishCast } from './diversity-assets.mjs';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { roster, urbanLevel } from '../../src/babylon/urban-cast.js';

function crowd(n) {
  return {
    people: Array.from({ length: n }, () => ({ scale: 1, travel: 0, phase: 0, pause: 0 })),
    _packed: Array.from({ length: n }, (_, i) => i),
    torso: { count: n, instanceMatrix: { array: new Float32Array(n * 16) } },
    feet: { instanceMatrix: { array: new Float32Array(n * 32) } },
  };
}
function setup(n, broken = false) {
  const people = crowd(n);
  const actors = [];
  const cast = roster(async (index) => {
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
  });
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

test('roster counts active LOD indices per walker across all atlases and slot reuse', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'urban-'));
  const engine = new NullEngine();
  t.after(async () => {
    engine.dispose();
    await rm(tmp, { recursive: true, force: true });
  });
  await publishCast(join(tmp, 'babylon/diversity'));
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await readFile(join(tmp, path))));
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const get = await catalog(scene);
  const actors = [];
  const cast = roster(async (index) => {
    const actor = await loadCivilian(scene, 'urban-' + index, null, { ...(await get(index)), manual: true });
    actors.push(actor);
    return actor;
  });
  const people = crowd(64);
  cast.seed(people.people);
  let time = 0;
  const step = (x) => cast.update(people, { x, y: 0 }, (time += 0.1), 1);
  people.torso.count = 1;
  let sol;
  for (let id = 0; id < 32; id++) {
    people._packed[0] = id;
    step(4);
    await cast.ready();
    const actor = actors.at(-1);
    for (const [distance, lod] of [
      [4, 0],
      [20, 1],
      [60, 2],
      [4, 0],
    ]) {
      step(distance);
      const [row] = cast.snapshot();
      assert.equal(row.id, id);
      assert.equal(row.lod, lod);
      assert.equal(row.triangles, actor.entry.triangles[lod]);
      const indices = scene.meshes.reduce(
        (n, mesh) => n + (mesh.isEnabled() ? mesh.getIndices().length : 0),
        0
      );
      assert.equal(row.totalTriangles, indices / 3);
      assert.equal(row.accessoryTriangles, row.totalTriangles - row.triangles);
      if (!actor.accessories.length || lod === 2) assert.equal(row.accessoryTriangles, 0);
      if (row.key === 'f04') {
        sol = { actor, id, mesh: row.mesh };
        assert.equal(row.triangles, [9284, 4029, 1242][lod]);
        assert.equal(row.totalTriangles, [14492, 7021, 1242][lod]);
      }
    }
  }
  assert.equal(actors.length, 32);
  step(110);
  assert.deepEqual(cast.snapshot(), []);
  people._packed[0] = sol.id + 32;
  step(4);
  assert.equal(cast.snapshot()[0].mesh, sol.mesh);
  const piece = sol.actor.accessories[0];
  const hidden = 14492 - piece.getIndices().length / 3;
  assert.ok(hidden < 14492);
  piece.setEnabled(false);
  assert.equal(cast.snapshot()[0].totalTriangles, hidden);
  piece.setEnabled(true);
  piece.isVisible = false;
  assert.equal(cast.snapshot()[0].totalTriangles, hidden);
  piece.isVisible = true;
  piece.visibility = 0;
  assert.equal(cast.snapshot()[0].totalTriangles, hidden);
  piece.visibility = 1;
  sol.actor.mesh.setEnabled(false);
  const [disabled] = cast.snapshot();
  assert.equal(disabled.triangles, 9284);
  assert.equal(disabled.totalTriangles, 0);
  const reads = t.mock.method(piece, 'getTotalIndices');
  step(4);
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(cast.snapshot()[0].totalTriangles, 14492);
  assert.equal(reads.mock.callCount(), 1);
  people._packed[1] = sol.id;
  people.torso.count = 2;
  step(4);
  await cast.ready();
  step(4);
  const rows = cast.snapshot();
  assert.equal(new Set(rows.map((r) => r.mesh)).size, 2);
  assert.deepEqual(
    rows.map((r) => r.totalTriangles),
    [14492, 14492]
  );
});
