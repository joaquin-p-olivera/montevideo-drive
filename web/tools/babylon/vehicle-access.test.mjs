import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { urbanCast } from '../../src/babylon/urban-cast.js';
import { installHero } from '../../src/babylon/hero.js';
import { rig } from '../../src/babylon/blocks.js';
import { createDrive } from '../../src/babylon/drive.js';
import { createExplore } from '../../src/babylon/explore.js';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { accessSeconds } from '../../src/babylon/vehicle-access.js';

async function setup(t) {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  t.after(() => engine.dispose());
  scene.useRightHandedSystem = true;
  const files = new Map([
    ['./babylon/diversity/cast.json', 'art/characters/diversity/cast.json'],
    ['./babylon/diversity/0/f08.glb.gz', 'art/characters/crowd/assets/f08.glb.gz'],
    ['./models/elysee-taxi.glb', 'web/public/models/elysee-taxi.glb'],
  ]);
  t.mock.method(
    globalThis,
    'fetch',
    async (path) => new Response(readFileSync(new URL('../../../' + files.get(path), import.meta.url)))
  );
  const ground = { heightAt: () => 15, roadAt: () => 15, roofAt: () => 0, inside: () => true };
  const city = { arrays: {}, size: [700, 700] };
  const start = {
    x: -116,
    y: 188,
    heading: 0,
    shape: 'taxi',
    axles: carContact(CAR_TYPES.sedan).axles,
    radius: CAR_TYPES.sedan.r,
  };
  const drive = createDrive(city, ground, start, true);
  const obstacles = [];
  drive.setVehicles(obstacles);
  const urban = await urbanCast(scene),
    player = await urban.loadPlayer();
  const pilot = { vehicle: 'taxi', start, urban, instances: [] };
  const chassis = rig(scene, pilot);
  const hero = await installHero(scene, pilot, { addShadowCaster() {}, removeShadowCaster() {} });
  chassis.place(drive.state(), 0, 1);
  const game = createExplore({ scene, drive, ground, city, player, hero, canvas: new EventTarget() });
  const joint = (name) =>
    player.assets.transformNodes
      .find((n) => n.name === 'Bip01 ' + name)
      .computeWorldMatrix(true)
      .getTranslation();
  function step(n, keys = new Set()) {
    for (let i = 0; i < n; i++) {
      game.step(1 / 60, keys);
      chassis.place(drive.state(), 0, 1);
      assert.ok(game.pose().eye.every(Number.isFinite));
    }
  }
  return { game, hero, obstacles, drive, player, scene, joint, step };
}
const duration = Math.ceil(accessSeconds * 60);
test('C-Elysée keeps the F08 skeleton in the sprung cabin and hands control back after the door closes', async (t) => {
  const { game, hero, drive, player, joint, step, scene } = await setup(t);
  const [left, right] = hero.doors;
  const open = () => game.toggle('KeyF');
  const walk = new Set(['KeyW']);
  assert.equal(player.mesh.parent, hero.shell);
  assert.equal(player.mesh.isEnabled(), true);
  const loc = (n) =>
    Vector3.TransformCoordinates(joint(n), hero.shell.computeWorldMatrix(true).clone().invert());
  const head = loc('Head');
  assert.ok(head.y > 1.17 && head.y < 1.31);
  assert.ok(Math.abs(head.z + 0.37) < 0.055);
  for (const [arm, z] of [
    ['L', -0.519],
    ['R', -0.245],
  ])
    assert.ok(Vector3.Distance(loc(arm + ' Hand'), new Vector3(0.48, 0.955, z)) < 0.02);
  assert.equal(left.getChildMeshes().length, 5);
  for (const d of hero.doors)
    for (const part of d.getChildMeshes()) {
      assert.equal(part.material, scene.getMeshByName(part.name.split(' door')[0]).material);
      assert.ok(part.getIndices().every((i) => i < part.getTotalVertices()));
    }
  const initialEye = Vector3.FromArray(game.pose().eye);
  assert.ok(open());
  assert.ok(Vector3.Distance(Vector3.FromArray(game.pose().eye), initialEye) < 0.01);
  const saved = game.snapshot();
  assert.ok(!open());
  assert.ok(!game.toggle('KeyC'));
  assert.ok(!game.pick(23, 12));
  step(60, walk);
  assert.ok(left.rotation.y < -1);
  assert.equal(right.rotation.y, 0);
  assert.deepEqual(game.snapshot(), saved);
  assert.ok(loc('L Foot').z < -1.18);
  step(duration - 60);
  assert.equal(left.rotation.y, 0);
  assert.equal(player.mesh.parent, null);
  assert.equal(game.state().mode, 'walk');
  assert.ok(open());
  const parked = drive.state().x;
  step(70, walk);
  assert.equal(drive.state().x, parked);
  assert.ok(left.rotation.y < -1);
  step(duration - 70, walk);
  assert.equal(drive.state().x, parked);
  assert.equal(left.rotation.y, 0);
  assert.equal(game.state().mode, 'drive');
  assert.ok(Vector3.Distance(loc('Head'), head) < 0.001);
  step(60, walk);
  assert.ok(drive.state().x > parked);
  assert.ok(Vector3.Distance(loc('Head'), head) < 0.001);
  assert.ok(!open());
  assert.ok(player.mesh.isEnabled());
  assert.equal(scene.skeletons.length, 1);
});

test('blocked doors, passenger exit, reset mid-swing and restoring on foot', async (t) => {
  const { game, hero, obstacles, player, step } = await setup(t);
  obstacles.push(vehicleBody(-116, 190.4, 0), vehicleBody(-116, 185.6, 0));
  assert.ok(!game.toggle('KeyF'));
  assert.ok(player.mesh.isEnabled());
  obstacles[1].x += 10;
  assert.ok(game.toggle('KeyF'));
  const saved = game.snapshot();
  step(70);
  assert.ok(hero.doors[1].rotation.y > 1);
  assert.equal(hero.doors[0].rotation.y, 0);
  game.reset();
  assert.ok(hero.doors.every((d) => !d.rotation.y));
  assert.equal(player.mesh.parent, hero.shell);
  game.restore(saved);
  assert.equal(game.state().mode, 'walk');
  assert.equal(player.mesh.parent, null);
  assert.ok(game.toggle('KeyF'));
  step(duration + 1);
  assert.equal(game.state().mode, 'drive');
  assert.equal(player.mesh.parent, hero.shell);
});
