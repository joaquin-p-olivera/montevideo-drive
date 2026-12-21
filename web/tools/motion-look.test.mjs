import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { InstanceCuller } from '../src/cull.js';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { daylightBalance, motionLook } from '../src/motion-look.js';
import { reflectStreetLife } from '../src/shop-reflections.js';
import { UltraUpdates } from '../src/ultra-updates.js';

test('production controls are independent of the explicit lab and stay off outside Ultra PC', () => {
  const flags = (s) => motionLook(new URLSearchParams(s), true);
  assert.ok(Object.values(flags('')).every(Boolean));
  assert.ok(!Object.values(flags('visualOff=all')).some(Boolean));
  assert.ok(!Object.values(motionLook(new URLSearchParams(), false)).some(Boolean));
  for (const key of ['mineral', 'radiance', 'trees', 'fleet', 'wear', 'water']) {
    assert.deepEqual(flags('visualOff=' + key), { ...flags(''), [key]: false });
  }
  assert.equal(flags('riveraLab=pbr').shops, false);
  const { probe, sun, ...others } = flags('visualOff=probe,sun');
  assert.ok(!probe && !sun && Object.values(others).every(Boolean));
  assert.deepEqual(daylightBalance(0.2, 1, 1), { low: 0, high: 0 });
  assert.deepEqual(daylightBalance(0.2, 0, 0), { low: 0, high: 0 });
  assert.equal(daylightBalance(0.18, 0, 1).low, 1);
  assert.equal(daylightBalance(0.8, 0, 1).high, 1);
});

test('paired street LODs retain a single occupant while oscillating across the switch', () => {
  const culler = new InstanceCuller(true),
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 300);
  const pair = [true, false].map((near) => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 128);
    mesh.userData.instanceLOD = { near, distance: 48 };
    for (let i = 0; i < 128; i++) mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 500, 0, -48));
    culler.add(mesh);
    return mesh;
  });
  for (const [z, count] of [
    [-0.3, 1],
    [0.1, 1],
    [-0.1, 1],
    [0.35, 1],
    [1.5, 0],
    [-0.05, 0],
    [-1.4, 1],
    [40, 0],
  ]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    culler.update(camera, 0.25);
    assert.deepEqual(
      pair.map((m) => m.count),
      [count, 1 - count]
    );
  }
});

test('mirrors reuse visible geometry, skip contact decals and invalidate when traffic passes', () => {
  const car = new THREE.Group();
  const part = new THREE.Mesh();
  part.castShadow = true;
  car.add(part);
  const parked = new THREE.Mesh(),
    contact = new THREE.Mesh(),
    tyre = new THREE.Mesh();
  parked.name = 'vehicle-paint';
  parked.userData.instanceLOD = { near: true };
  contact.name = 'vehicle-contact';
  reflectStreetLife([parked], [contact, tyre], car);
  for (const mesh of [parked, part, tyre]) {
    assert.ok(mesh.layers.isEnabled(0) && mesh.layers.isEnabled(2));
  }
  assert.equal(contact.layers.isEnabled(2), false);
  const u = new UltraUpdates(),
    c = new THREE.PerspectiveCamera();
  for (let i = 0; i < 3; i++) u.update(c, null, c.position, 0.04);
  assert.equal(u.glass, false);
  u.update(c, null, c.position, 0.041, false, true);
  assert.equal(u.glass, true);
});

test('new fleet panels fit the same wheel layout and close geometry budget', () => {
  for (const type of Object.keys(CAR_TYPES)) {
    const base = buildCarModel(type),
      close = buildCarModel(type, true, true);
    assert.deepEqual(close.axles, base.axles);
    assert.deepEqual(
      close.running.wheel.attributes.position.array,
      base.running.wheel.attributes.position.array
    );
    assert.deepEqual(Object.keys(close), Object.keys(base));
    const triangles = (model) =>
      Object.values(model).reduce((n, g) => {
        for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
        return n + (g.index || g.attributes.position).count / 3;
      }, 0);
    assert.ok(triangles(close) < 10500 && triangles(close) > triangles(base));
    assert.ok(triangles(buildCarModel(type, false, true)) < 1000);
  }
});
