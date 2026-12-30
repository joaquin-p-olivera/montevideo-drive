import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, NullEngine, Scene, VertexData } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { damageAt } from '../../src/crash-damage.mjs';
import { crumple } from '../../src/babylon/crumple.js';
import { crashEffects } from '../../src/babylon/crash-effects.js';

function car(model = 'gt', wall = Infinity) {
  const ground = { heightAt: () => 5, roadAt: () => 5, roofAt: (x) => (x >= wall ? 8 : 0) };
  return createDrive({ size: [3000, 3000] }, ground, { model, x: 0, y: 0, heading: 0 }, true);
}
const idle = new Set(),
  gas = new Set(['KeyW']);
function crash(model, offset, hz, speed = 19) {
  const drive = car(model);
  drive.setVehicles([vehicleBody(8, offset, 0, 'hatch')]);
  drive.car.v = speed;
  for (let i = 0; i < hz * 5; i++) {
    drive.step(1 / hz, idle);
    if (drive.state().collided) return drive;
  }
  assert.fail('Missing impact');
}
for (const model of ['gt', 'taxi']) {
  test(model + ' deforms the struck corner only, independently of display frequency', () => {
    const left = crash(model, 1.25, 60).state().damage;
    const right = crash(model, -1.25, 60).state().damage;
    assert.deepEqual(left, crash(model, 1.25, 30).state().damage);
    assert.deepEqual(right, crash(model, -1.25, 120).state().damage);
    assert.deepEqual(left.lamps, [0, 1, 1, 1]);
    assert.deepEqual(right.lamps, [1, 0, 1, 1]);
    assert.ok(left.pull > 0 && right.pull === -left.pull && left.flats[0] > 0);
    assert.equal(left.wheels[1], 0);
    assert.equal(crash(model, 0, 60, 1.9).state().damage, undefined);
  });
  test(model + ' loses power on a head-on collision, retains it on rear impact, resets on restart', () => {
    const damaged = car(model, 8);
    damaged.car.v = 17;
    damaged.step(0.5, idle);
    const d = damaged.state().damage;
    assert.equal(d.engine, 1);
    assert.deepEqual(d.lamps, [0, 0, 1, 1]);
    assert.equal(d.pull, 0);
    damaged.car.ground.roofAt = () => 0;
    const fresh = car(model);
    fresh.step(1, gas);
    damaged.step(1, gas);
    assert.ok(damaged.state().speed > 0 && damaged.state().speed < fresh.state().speed * 0.5);
    assert.equal(damaged.state().damage, d);
    damaged.reset();
    damaged.step(1, gas);
    assert.equal(damaged.state().speed, fresh.state().speed);
    assert.equal(damaged.state().damage, undefined);
    const rear = damageAt(undefined, -2, 0, 12);
    assert.deepEqual(rear.lamps, [1, 1, 0, 0]);
    assert.equal(rear.engine, 0);
  });
}
test('scrapes, side hits and repeated strikes have bounded, immutable results', () => {
  const door = damageAt(undefined, 0.24, 0.9, 4.2, 9);
  assert.equal(door.engine, 0);
  assert.ok(door.sparks && door.zones[5] > 0);
  assert.equal(door.zones[4], 0);
  assert.equal(damageAt(door, 2, 0, 0.2), door);
  let last = door;
  for (let i = 0; i < 100; i++) last = damageAt(last, 1.2, 0.8, 5);
  assert.equal(last.wheels[1], 1);
  assert.equal(last.zones[5], 1);
  assert.ok(door.zones[5] < 1 && door.wheels[1] === 0);
});
test('deformation is local, does not accumulate on redraw, and repairs from the original vertices', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const root = new Mesh('Root', scene);
  const panel = new Mesh('Bonnet', scene);
  panel.parent = root;
  const data = new VertexData();
  data.positions = [2.1, 0.74, -0.76, 2.1, 0.74, 0.76, 0, 0.74, -0.76];
  data.indices = [0, 1, 2];
  data.applyToMesh(panel);
  const update = crumple(root);
  const before = Array.from(panel.getVerticesData('position'), Math.fround);
  const hit = damageAt(undefined, 2, -0.8, 12);
  update(hit);
  const vertices = () => Array.from(panel.getVerticesData('position'));
  const bent = vertices();
  assert.ok(bent[0] < before[0] - 0.12);
  assert.deepEqual(bent.slice(3), before.slice(3));
  update(hit);
  assert.deepEqual(vertices(), bent);
  update(undefined);
  assert.deepEqual(vertices(), before);
  const effect = crashEffects(root);
  effect({}, 0);
  assert.equal(scene.meshes.length, 2);
  effect({ damage: hit, speed: 0 }, 1);
  assert.ok(scene.meshes[2].isEnabled());
  effect({}, 2);
  assert.ok(!scene.meshes[2].isEnabled());
});

test('damaged suspension sags on the hit side, flat tyre slows and pulls the car toward it', () => {
  const healthy = car(),
    left = car(),
    right = car();
  left.car.impact.damage = damageAt(undefined, 1.32, -0.9, 15);
  right.car.impact.damage = damageAt(undefined, 1.32, 0.9, 15);
  for (const d of [healthy, left, right]) {
    d.car.v = 11;
    d.step(1, idle);
  }
  const a = left.state(),
    b = right.state();
  assert.ok(a.speed < healthy.state().speed - 1);
  assert.ok(a.bodyLift < 0 && a.y > 0);
  assert.equal(a.bodyLift, b.bodyLift);
  assert.equal(a.y, -b.y);
  assert.equal(a.heading, -b.heading);
});
