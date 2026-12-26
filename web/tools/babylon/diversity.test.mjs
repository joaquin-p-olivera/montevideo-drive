import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Scene, NullEngine, Vector3 } from '@babylonjs/core';
import { catalog, pairIndex } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { socialRig } from '../../src/babylon/social.js';
import { publishCast } from './diversity-assets.mjs';

test('only explicit cast pairs replace the original two slots', () => {
  for (const v of [null, '', '02', '-1', '16', '0.1', 'foo']) assert.equal(pairIndex(v, 'commuter'), null);
  for (let i = 0; i < 16; i++) {
    assert.equal(pairIndex(String(i), 'commuter'), i * 2);
    assert.equal(pairIndex(String(i), 'resident'), i * 2 + 1);
  }
});

test('published cast shares one atlas per group and keeps its animated rig through LODs', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'reparto-'));
  const engine = new NullEngine();
  t.after(async () => {
    engine.dispose();
    await rm(tmp, { recursive: true, force: true });
  });
  await publishCast(join(tmp, 'babylon/diversity'));
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await readFile(join(tmp, path))));
  const ids = new Set();
  for (let page = 0; page < 4; page++) {
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const get = await catalog(scene);
    let shared;
    const pair = [];
    let round;
    for (let i = 0; i < 8; i++) {
      const look = await get(page * 8 + i);
      const { entry } = look;
      ids.add(entry.key);
      shared ??= look.materials;
      assert.equal(shared, look.materials);
      const key = i % 2 ? 'resident' : 'commuter';
      const p = await loadCivilian(scene, key, null, look);
      assert.equal(p.stats().bones, 80);
      const rig = socialRig(p, p.motionKey);
      assert.ok(rig);
      pair.push(rig);
      if (pair.length === 2) {
        const [a, b] = pair;
        b.mesh.position.x = 0.84;
        b.mesh.rotation.y = Math.PI;
        round ??= a.create(scene);
        for (const time of [2.2, 4.5, 7.5, 10.6, 12.2]) {
          a.listen(time);
          b.listen(time);
          round.pose(a, b, { social: 14, pause: 14 - time });
          const cup = scene.getMeshByName('Mate');
          assert.ok(cup.isEnabled());
          if (time === 7.5) {
            const straw = scene.getMeshByName('Bombilla');
            const tip = Vector3.TransformCoordinates(
              new Vector3(0, 0.1945, 0),
              straw.computeWorldMatrix(true)
            );
            assert.ok(Vector3.Distance(tip, b.lip()) < 0.001);
          }
        }
        round.hide();
        pair.length = 0;
      }
      assert.equal(p.accessories.length > 0, entry.wear.length > 0);
      p.animate(0.1, false, true, { travel: 0.1 });
      for (const [distance, lod] of [
        [1, 0],
        [14, 1],
        [28, 2],
        [1, 0],
      ]) {
        assert.equal(p.detail(distance), lod);
        assert.equal(p.stats().triangles, entry.triangles[lod]);
        for (const m of p.accessories) {
          assert.equal(m.isEnabled(), lod < 2);
          assert.ok(m.computeWorldMatrix(true).asArray().every(Number.isFinite));
        }
      }
    }
    scene.dispose();
  }
  assert.equal(ids.size, 32);
});
