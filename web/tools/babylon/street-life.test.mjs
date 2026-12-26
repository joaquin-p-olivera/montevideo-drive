import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NullEngine, Scene, Vector3 as V } from '@babylonjs/core';
import { buildContainers } from '../../src/prop-instances.js';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { districtCast } from '../../src/babylon/district-cast.js';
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
