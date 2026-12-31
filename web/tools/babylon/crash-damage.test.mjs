import { readFile } from 'node:fs/promises';
import { assetStreams } from '../../src/babylon/asset-streams.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, NullEngine, Scene, VertexData } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { damageAt } from '../../src/crash-damage.mjs';
import { crumple, deform } from '../../src/babylon/crumple.js';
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

test('equal side impacts move the dent, preserve earlier hits and leave the opposite flank intact', () => {
  const rear = damageAt(undefined, -0.9, 0.8, 12);
  const front = damageAt(undefined, 0.9, 0.8, 12);
  const both = damageAt(rear, 0.9, 0.8, 12);
  const sheet = [-0.9, 0, 0.9].flatMap((x) => [x, 0.6, 0.83]);
  function depth(hit) {
    const out = [];
    deform(sheet, out, hit);
    return [2, 5, 8].map((i) => Math.round((sheet[i] - out[i]) * 1000));
  }
  assert.deepEqual(rear.zones, front.zones);
  assert.deepEqual(depth(rear), [178, 0, 0]);
  assert.deepEqual(depth(front), [0, 0, 178]);
  assert.deepEqual(depth(both), [178, 0, 178]);
  assert.deepEqual(depth(damageAt(undefined, -0.9, -0.8, 12)), [0, 0, 0]);
  assert.equal(rear.contacts.length, 1);
  const oblique = damageAt(undefined, 0.9, 0.8, 12, 0, { x: 3, z: 4 });
  const out = [];
  deform(sheet, out, oblique);
  assert.ok(out[6] < 0.85 && out[8] > 0.66 && out[8] < 0.72);
  let pileup = both;
  for (let i = 0; i < 40; i++) pileup = damageAt(pileup, -2.2 + (i % 20) * 0.23, i < 20 ? 0.81 : -0.81, 3);
  assert.ok(pileup.contacts.length <= 12);
  assert.equal(pileup.contacts[0].depth, 1);
});

test('the bonnet buckles above the lens, the skirt drops, and original hard normals return on repair', (t) => {
  const hit = damageAt(undefined, 2.1, 0.52, 12);
  const out = [];
  deform([1.8, 0.81, 0.52, 1.8, 0.58, 0.52, 1.8, 0.32, 0.52], out, hit);
  assert.ok(out[0] < out[3] && out[3] < out[6]);
  assert.ok(out[1] > 0.86 && out[4] < 0.58 && out[7] < 0.3);
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const root = new Mesh('Root', scene);
  const part = new Mesh('panel', scene);
  part.parent = root;
  const data = new VertexData();
  data.positions = [
    1.8, 0.81, 0.52, 1.8, 0.81, 0.86, 2.1, 0.81, 0.52, 1.8, 0.81, 0.52, 2.1, 0.81, 0.52, 1.8, 0.56, 0.52,
  ];
  data.indices = [0, 1, 2, 3, 4, 5];
  data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, -1, 0, 0, -1, 0, 0, -1];
  data.applyToMesh(part);
  const normals = () => Array.from(part.getVerticesData('normal'));
  const update = crumple(root);
  update(hit);
  const bent = normals();
  assert.ok(bent[1] < 0.99 && bent[11] < -0.9);
  for (let i = 0; i < bent.length; i += 3)
    assert.ok(Math.abs(Math.hypot(...bent.slice(i, i + 3)) - 1) < 1e-5);
  update(undefined);
  assert.deepEqual(normals(), data.normals);
});

for (const name of ['hero-sedan', 'elysee-taxi']) {
  test(name + ' paint peaks at the struck door and keeps both folds', async () => {
    const bytes = await readFile(new URL('../../public/models/' + name + '.glb', import.meta.url));
    const { parts } = assetStreams(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      true
    );
    const paint = parts.find((part) => part.name.toLowerCase() === 'paint').geometry.attributes.position
      .array;
    const out = paint.slice();
    const rear = damageAt(undefined, -0.9, 0.8, 12);
    const front = damageAt(undefined, 0.9, 0.8, 12);
    const both = damageAt(rear, 0.9, 0.8, 12);
    for (const [x, impact] of [
      [-0.9, rear],
      [0.9, front],
    ]) {
      deform(paint, out, impact);
      let peak = 0;
      for (let v = 0; v < paint.length; v += 3) {
        if (paint[v + 2] - out[v + 2] > paint[peak + 2] - out[peak + 2]) peak = v;
        if (paint[v + 2] < 0) assert.equal(out[v + 2], paint[v + 2]);
      }
      assert.ok(Math.abs(paint[peak] - x) < 0.1);
      const dent = out[peak + 2];
      assert.ok(paint[peak + 2] - dent > 0.17);
      deform(paint, out, both);
      assert.equal(out[peak + 2], dent);
    }
  });
}

test('the plate travels as a unit and the taxi reflector stays below the bonnet', () => {
  const hit = damageAt(undefined, 2.15, 0.52, 12);
  const rest = [2.21, 0.37, -0.24, 2.21, 0.46, 0, 2.21, 0.37, 0.24, 1.82, 0.833, 0.59, 1.82, 0.92, 0.59];
  const out = [];
  deform(rest, out, hit, false, true);
  for (let i = 3; i < 9; i++) assert.ok(Math.abs(out[i] - rest[i] - (out[i % 3] - rest[i % 3])) < 1e-6);
  assert.ok(out[10] < rest[10] && out[13] > rest[13]);
});

test('preloaded damage reuses buffers and matches lazy deformation through repair', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  function setup(preload) {
    const shell = new Mesh('Suspension', scene);
    const hinge = new Mesh('C-Elysée hinge 1', scene);
    hinge.parent = shell;
    const panels = ['paint', 'door', 'Right indicator'].map((name) => {
      const mesh = new Mesh(name, scene);
      mesh.parent = name === 'door' ? hinge : shell;
      const data = new VertexData();
      data.positions =
        name === 'door'
          ? [0.9, 0.6, 0.83, 0.9, 0.9, 0.83, 0.5, 0.6, 0.83]
          : [2, 0.74, 0.44, 2, 0.74, 0.8, 1.5, 0.74, 0.44];
      data.indices = [0, 1, 2];
      data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
      data.applyToMesh(mesh);
      return mesh;
    });
    const update = crumple(shell, true, preload);
    const channels = panels.flatMap((mesh) => ['position', 'normal'].map((kind) => ({ mesh, kind })));
    return {
      update,
      snapshot: () => channels.map(({ mesh, kind }) => new Float32Array(mesh.getVerticesData(kind))),
      buffers: () => channels.map(({ mesh, kind }) => mesh.getVertexBuffer(kind)),
    };
  }
  const cold = setup(false),
    ready = setup(true);
  const rest = cold.snapshot(),
    buffers = ready.buffers();
  assert.deepEqual(ready.snapshot(), rest);
  const nose = damageAt(undefined, 2, 0.44, 12);
  const both = damageAt(nose, 0.9, 0.8, 12);
  for (const damage of [nose, both, both, undefined, nose, undefined]) {
    cold.update(damage);
    ready.update(damage);
    const actual = ready.snapshot();
    assert.deepEqual(actual, cold.snapshot());
    ready.buffers().forEach((buffer, i) => assert.equal(buffer, buffers[i]));
    if (damage === both) for (const index of [0, 2, 4]) assert.notDeepEqual(actual[index], rest[index]);
    if (!damage) assert.deepEqual(actual, rest);
  }
});

test('saturated dents skip uploads but a broken indicator, wider hit and repair still update', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const root = new Mesh('Root', scene);
  const panel = new Mesh('Left indicator', scene);
  panel.parent = root;
  const shape = new VertexData();
  shape.positions = [2, 0.5, -0.35, 2, 0.6, -0.35, 2, 0.6, -0.42];
  shape.indices = [0, 1, 2];
  shape.applyToMesh(panel);
  const update = crumple(root, false, true);
  const writes = t.mock.method(panel, 'updateVerticesData');
  const positions = () => Array.from(panel.getVerticesData('position'));
  const rest = positions();
  const first = damageAt(undefined, 2, 0.44, 12);
  const second = damageAt(first, 2, 0.44, 12);
  assert.deepEqual(first.contacts, second.contacts);
  assert.notEqual(first.lamps[0], second.lamps[0]);
  update(first);
  const dent = positions();
  assert.notDeepEqual(dent, rest);
  update(second);
  assert.ok(positions().every((v) => v === 0));
  assert.equal(writes.mock.callCount(), 2);
  let damage = second;
  for (let i = 0; i < 8; i++) {
    damage = damageAt(damage, 2, 0.44, 12);
    update(damage);
  }
  assert.equal(writes.mock.callCount(), 2);
  update(undefined);
  assert.deepEqual(positions(), rest);
  update(first);
  update(damageAt(undefined, 2, 0.44, 12, 12));
  assert.notDeepEqual(positions(), dent);
  update(undefined);
  assert.deepEqual(positions(), rest);
});
