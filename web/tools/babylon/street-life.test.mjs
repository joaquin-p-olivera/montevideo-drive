import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NullEngine, Scene, Vector3 as V } from '@babylonjs/core';
import { blockContainers } from '../../src/babylon/rivera-block.js';
import { buildContainers } from '../../src/prop-instances.js';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { districtCast } from '../../src/babylon/district-cast.js';
import { dialogue } from '../../src/babylon/conflict-dialogue.js';
import { outcome } from '../../src/babylon/conflict.js';
import { installStreet } from '../../src/babylon/street-event.js';
import { publishCast } from './diversity-assets.mjs';

async function fixture(t) {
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
  const commuter = await loadCivilian(scene, 'commuter', null, await get(27));
  const resident = await loadCivilian(scene, 'resident', null, await get(24));
  const props = JSON.parse(
    await readFile(new URL('../../public/assets/props.json', import.meta.url), 'utf8')
  );
  const instances = buildContainers(props.containers);
  return { scene, props, instances, wardrobe: { commuter, resident } };
}
const world = (node, v = V.Zero()) => V.TransformCoordinates(v, node.computeWorldMatrix(true));
const near = { x: -115, y: 198 },
  far = { x: -160, y: 188 };
test('Rivera removes only the selected bin from both LOD batches and never claims missing rigs', async (t) => {
  const pilot = await fixture(t);
  const { scene, props, instances, wardrobe } = pilot;
  const count = props.containers.length;
  assert.equal(installStreet(scene, { ...pilot, wardrobe: { ...wardrobe, resident: {} } }), null);
  assert.equal(installStreet(scene, { ...pilot, props: { containers: [] } }), null);
  assert.ok(instances.every((m) => m.count === count));
  const site = installStreet(scene, pilot);
  assert.ok(instances.every((m) => m.count === count - 1));
  const base = world(site.props.body);
  assert.ok(V.Distance(base, new V(0.89, -0.3, -10.73)) < 0.01);
  for (const m of instances)
    for (let i = 0; i < m.count; i++) {
      const pos = V.FromArray(m.instanceMatrix.array, i * 16 + 12);
      assert.ok(Math.hypot(pos.x + 115.11, pos.z + 198.73) > 1);
    }
  assert.equal(scene.skeletons.length, 2);
  const cast = await districtCast(scene, {}, { ...wardrobe, street: site });
  const people = { torso: { count: 0, instanceMatrix: { array: [] } } };
  site.update(near, 0, 2);
  cast.update(people, near, 0, 2);
  assert.equal(cast.skinned, 2);
  const target = V.FromArray(wardrobe.commuter.camera(1).aim);
  assert.ok(V.Distance(target, world(wardrobe.commuter.mesh, new V(0, 0.88, 0))) < 0.001);
  site.update(far, 1, 2);
  cast.update(people, far, 1, 2);
  assert.equal(cast.skinned, 0);
});
test('handle, knot, release, litter and both coin responses remain deterministic on seek and re-entry', async (t) => {
  const pilot = await fixture(t);
  const { scene, wardrobe } = pilot;
  const life = installStreet(scene, pilot);
  const { lid, bag, coin, litter } = life.props;
  const count = scene.meshes.length;
  life.update(far, 0, 2);
  assert.equal(wardrobe.commuter.mesh.isEnabled(), false);
  life.update(near, 2, 2);
  for (const t of [4.4, 5.9, 7, 9, 10.55, 11.6, 12.85, 13.6]) {
    life.update(near, 2 + t, 2);
    assert.ok(V.Distance(life.a.hand('L'), world(lid, new V(-0.23, -0.048, 0.65))) < 0.025, 'left grip ' + t);
    if (t >= 9 && t < 12.9) assert.ok(V.Distance(life.a.hand('R'), world(bag)) < 0.034, 'knot ' + t);
  }
  life.update(near, 16, 2);
  assert.equal(Math.abs(lid.rotation.x), 0);
  assert.ok(Math.abs(bag.position.y - 0.388) < 0.001);
  assert.ok(litter.every((m) => m.isEnabled()));
  life.update(near, 24.85, 2);
  assert.ok(coin.isEnabled());
  assert.ok(V.Distance(world(coin), life.b.hand('R')) < 0.002);
  life.update(near, 25.25, 2);
  assert.ok(V.Distance(world(coin), life.a.hand('R')) < 0.022);
  const hand = life.a.hand('R');
  life.update(near, 25.25, 2);
  assert.ok(V.Distance(hand, life.a.hand('R')) < 0.0001);
  life.update(near, 42, 2);
  assert.equal(wardrobe.resident.mesh.isEnabled(), false);
  assert.ok(bag.isEnabled() && !coin.isEnabled());
  life.update(far, 44, 2);
  assert.ok(!bag.isEnabled() && litter.every((m) => !m.isEnabled()));
  life.update(near, 45, 2);
  life.update(near, 68, 2);
  assert.equal(coin.isEnabled(), false);
  life.update(near, 0, 2);
  life.update(near, 23, 2);
  assert.ok(coin.isEnabled());
  life.update(near, 23, 0);
  assert.ok(!coin.isEnabled() && !wardrobe.commuter.mesh.isEnabled());
  assert.equal(scene.meshes.length, count);
});

test('persistence, hostility and context are independent of the skin', () => {
  assert.equal(outcome(0.8), 'leave');
  assert.equal(outcome(0.4), 'argue');
  assert.equal(outcome(0.08), 'fight');
  assert.equal(outcome(0.08, { hostility: 0 }), 'argue');
  assert.equal(outcome(0.08, { persistence: 0 }), 'leave');
  assert.equal(outcome(0.08, { tension: 0 }), 'leave');
});
async function conflictFixture(t, variant, pair) {
  const pilot = await fixture(t);
  const { scene, wardrobe } = pilot;
  const get = await catalog(scene);
  const actor = async (index) => loadCivilian(scene, 'witness', null, await get(index));
  if (pair) [wardrobe.commuter, wardrobe.resident] = await Promise.all(pair.map(actor));
  const extras = await Promise.all([7, 30].map(actor));
  const site = installStreet(scene, pilot, { extras, variant });
  site.update(near, 0, 2);
  return { site, extras, scene, first: wardrobe.commuter.mesh, second: wardrobe.resident.mesh };
}
test('Rivera confrontation follows, makes contact, splits and releases its four actors', async (t) => {
  const {
    site,
    extras: [helper, witness],
    scene,
    first,
    second,
  } = await conflictFixture(t);
  const count = scene.meshes.length;
  const step = (time) => site.update(near, time, 2);
  assert.equal(site.active(), 2);
  step(4);
  assert.ok(!site.props.coin.isEnabled());
  step(7);
  const start = first.position.z;
  step(11);
  assert.ok(first.position.z - start > 2);
  assert.equal(site.active(), 4);
  const gap = second.position.z - first.position.z;
  site.update(near, 12, 1);
  assert.equal(site.active(), 2);
  step(14);
  assert.ok(second.position.z - first.position.z < gap - 0.2);
  for (const [time, height, offset] of [
    [15, 1.31, 0.135],
    [17, 1.45, 0.045],
  ]) {
    step(time);
    const target = second.position.add(new V(-offset, height, -0.145));
    const error = V.Distance(site.a.hand('R'), world(site.root, target));
    assert.ok(error < 0.06, 'contact at ' + time + ' error ' + error);
    const point = site.a.hand('R');
    step(time);
    assert.ok(V.Distance(point, site.a.hand('R')) < 0.001);
    const before = second.position.z;
    step(time + 0.5);
    assert.ok(second.position.z > before + 0.2);
  }
  step(18.9);
  assert.ok(helper.mesh.position.z > first.position.z && helper.mesh.position.z < second.position.z);
  assert.ok(witness.mesh.position.z > 12);
  step(19.5);
  const sep = second.position.z - first.position.z;
  step(23);
  assert.ok(second.position.z - first.position.z > sep + 3);
  step(31);
  assert.equal(site.active(), 0);
  site.update(far, 32, 2);
  assert.ok(!site.props.bag.isEnabled());
  step(34);
  step(48);
  assert.equal(site.active(), 4);
  site.update(near, 49, 0);
  assert.equal(site.active(), 0);
  step(51);
  assert.equal(site.active(), 4);
  assert.ok(site.props.bag.isEnabled());
  assert.equal(scene.meshes.length, count);
});
test('an argument can end without impact with a second cast', async (t) => {
  const { site, first, second, extras } = await conflictFixture(t, 'discusion', [25, 28]);
  site.update(near, 13.9, 2);
  const start = first.position.z,
    other = second.position.z;
  site.update(near, 15, 2);
  assert.ok(first.position.z < start - 0.45);
  assert.equal(second.position.z, other);
  site.update(near, 18, 2);
  assert.ok(extras[1].mesh.position.z < 4);
  assert.ok(extras[0].mesh.position.x < -1);
});

test('speech follows the outcome and never attributes lines to missing witnesses', () => {
  const cast = { first: 'A', second: 'B' };
  assert.equal(dialogue(8, 'leave', cast), '');
  assert.match(dialogue(8, 'fight', cast), /^A/);
  assert.match(dialogue(14, 'argue', cast), /^A/);
  assert.match(dialogue(14, 'fight', cast), /^B/);
  assert.equal(dialogue(18, 'fight', cast), '');
  assert.match(dialogue(18, 'fight', { ...cast, helper: 'C' }), /^C/);
  assert.equal(dialogue(18, 'argue', { ...cast, helper: 'C' }), '');
});

test('Showcase hands off only the interactive bin and leaves unrelated LODs intact', async (t) => {
  const pilot = await fixture(t);
  const sites = [];
  const retained = blockContainers(pilot.props.containers, sites);
  pilot.instances = buildContainers(retained);
  pilot.blockSites = sites;
  const visible = sites.filter((s) => Math.hypot(s.x + 115.11, s.y - 198.73) > 0.1);
  assert.equal(visible.length, sites.length - 1);
  assert.equal(installStreet(pilot.scene, { ...pilot, wardrobe: { ...pilot.wardrobe, resident: {} } }), null);
  assert.equal(sites.length, visible.length + 1);
  assert.ok(installStreet(pilot.scene, pilot));
  assert.deepEqual(sites, visible);
  assert.ok(pilot.instances.every((m) => m.count === retained.length));
});
