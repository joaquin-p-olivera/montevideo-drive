import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { Pedestrians } from '../../src/pedestrians.js';
import { nearWalkers } from '../../src/babylon/people.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';

const camera = { position: { x: 0, y: 0, z: 0 } };
function fixture(dir = 1) {
  const crowd = new Pedestrians(
    [
      [
        [-50, 0, 0],
        [50, 0, 0],
      ],
    ],
    14,
    { cars: [] }
  );
  crowd.people = crowd.people.slice(-2);
  for (const p of crowd.people) Object.assign(p, { dir, s: 50, restAt: 0, scale: 1 });
  crowd.update(1 / 60, 0, camera);
  return crowd;
}
test('companion pauses alternate and both directions face each other, even off camera', () => {
  for (const dir of [-1, 1]) {
    const crowd = fixture(dir);
    const [a, b] = crowd.people;
    assert.equal(a.social, 14);
    for (let i = 0; i < 60; i++) crowd.update(1 / 60, i / 60, camera, () => false);
    crowd.update(0, 1, camera);
    const torso = crowd.torso.instanceMatrix.array;
    assert.ok(torso[2] < -0.999 && torso[18] > 0.999);
    assert.equal(a.pause, b.pause);
    assert.equal(a.travel, 0);
    for (let i = 0; i < 800; i++) crowd.update(1 / 60, 1 + i / 60, camera);
    assert.ok(a.travel > 0 && a.s === b.s);
    a.restAt = a.travel;
    crowd.update(1 / 60, 15, camera);
    assert.equal(a.social, 10);
    crowd.people.pop();
    crowd.update(1 / 60, 15.1, camera);
    assert.equal(a.social, 0);
    assert.equal(a.pause, 0);
  }
});

test('a vehicle interrupts both actors before movement and the turn unwinds gradually', () => {
  const crowd = fixture();
  crowd.update(2, 2, camera);
  const [a, b] = crowd.people;
  crowd.traffic.cars = [{ body: vehicleBody(0.4, 12, -Math.PI / 2), v: 8 }];
  crowd.update(1 / 30, 2.03, camera);
  assert.equal(a.social, 0);
  assert.equal(b.social, 0);
  assert.ok(a.s < 50 && a.s === b.s && a.escape && a.pause === 0);
  assert.ok(a.facingOffset > 1.3 && b.facingOffset < -1.3);
  for (let i = 0; i < 12; i++) crowd.update(1 / 30, 2.06 + i / 30, camera);
  assert.equal(a.facingOffset, 0);
});

const origin = (n) => n.computeWorldMatrix(true).getTranslation();
function grip(actor) {
  const pos = (name) => origin(actor.assets.transformNodes.find((n) => n.name === 'Bip01 R ' + name));
  return pos('Finger02')
    .add(pos('Finger1'))
    .add(pos('Finger21'))
    .scale(1 / 3);
}
for (const server of ['commuter', 'resident'])
  test(
    server + ' serves a shared mate that reaches the lips, returns and hides on a slot swap',
    async (t) => {
      const engine = new NullEngine();
      t.after(() => engine.dispose());
      const scene = new Scene(engine);
      scene.useRightHandedSystem = true;
      const load = (role, file) =>
        loadCivilian(
          scene,
          role,
          new Uint8Array(
            readFileSync(new URL('../../public/models/buceo/rocketbox/' + file + '.glb', import.meta.url))
          )
        );
      const commuter = await load('commuter', 'civilian'),
        resident = await load('resident', 'resident');
      const [a, b] = server === 'commuter' ? [commuter, resident] : [resident, commuter];
      const select = nearWalkers(scene, { commuter: a, resident: b });
      const selected = [0, 1].map((i) => ({ id: i, i, idle: true, d: 0 }));
      for (const dir of [-1, 1]) {
        const crowd = fixture(dir);
        crowd.people[1].scale = 1.02;
        const show = (time, list = selected) => {
          for (const p of crowd.people) p.pause = 14 - time;
          crowd.update(0, time, camera);
          select(list, crowd, time, 2, new Set());
        };
        for (const time of [2.2, 4.5, 7.5, 10.6, 12.2]) {
          show(time);
          const cup = scene.getMeshByName('Mate');
          assert.ok(cup.isEnabled());
          if (time !== 7.5) assert.ok(Vector3.Distance(grip(a), cup.position) < 0.055);
          if (time >= 4.5 && time <= 10.6) assert.ok(Vector3.Distance(grip(b), cup.position) < 0.055);
          if (time === 7.5) {
            const straw = scene.getMeshByName('Bombilla');
            const tip = Vector3.TransformCoordinates(
              new Vector3(0, 0.1945, 0),
              straw.computeWorldMatrix(true)
            );
            assert.ok(
              Vector3.Distance(
                tip,
                Vector3.Lerp(
                  ...['MUpperLip', 'MBottomLip'].map((name) =>
                    origin(b.assets.transformNodes.find((n) => n.name === 'Bip01 ' + name))
                  ),
                  0.5
                )
              ) < 0.001
            );
          }
          const before = grip(a);
          show(time);
          assert.ok(Vector3.Distance(before, grip(a)) < 1e-5);
        }
        show(12.3, selected.slice(0, 1));
        for (const name of ['Mate', 'Bombilla', 'Termo']) {
          assert.equal(scene.meshes.filter((m) => m.name === name).length, 1);
          assert.equal(scene.getMeshByName(name).isEnabled(), false);
        }
      }
    }
  );
