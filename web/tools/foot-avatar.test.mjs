import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAvatar } from '../src/foot-avatar.mjs';
import { StepClock } from '../src/footsteps.mjs';

function setup() {
  const { mesh, update } = createAvatar();
  const walker = {
    pos: { x: 14, y: 9, z: 2 },
    heading: 0,
    grounded: true,
    verticalSpeed: 0,
    speed: 0,
    onFoot: true,
  };
  const tick = (dt) => {
    update(walker, dt);
    mesh.updateMatrixWorld(true);
  };
  tick(0);
  return { walker, mesh, tick, get: (name) => mesh.getObjectByName(name) };
}

const point = new Geo.Point();
function sole(mesh) {
  const positions = mesh.geometry.attributes.position;
  let height = Infinity;
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
    height = Math.min(height, point.y);
  }
  return height;
}

test('Play can omit the daypack and shoulder straps on the fallback without changing passengers', () => {
  const jacket = (options) => createAvatar(options).mesh.getObjectByName('windbreaker').geometry;
  const plain = jacket({ backpack: false });
  const original = jacket();
  assert.ok(plain.index.count < original.index.count);
  assert.equal(jacket({ backpack: true }).index.count, original.index.count);
  const back = (geometry) => {
    const positions = geometry.attributes.position;
    let x = Infinity;
    for (let i = 0; i < positions.count; i++) x = Math.min(x, positions.getX(i));
    return x;
  };
  assert.ok(back(plain) > -0.15);
  assert.ok(back(original) < -0.25);
});

test('avatar uses game axes, coherent mesh batches and existing shadow passes', () => {
  const { mesh, walker, tick } = setup();
  walker.heading = Math.PI / 2;
  tick(1 / 60);
  assert.deepEqual(mesh.position.toArray(), [14, 2, -9]);
  assert.ok(new Geo.Point(1, 0, 0).applyQuaternion(mesh.quaternion).z < -0.999);
  let draws = 0,
    faces = 0;
  mesh.traverse((m) => {
    if (!m.isMesh) return;
    assert.ok(m.matrixWorld.elements.every(Number.isFinite));
    if (m.name !== 'foot-contact') assert.ok(m.castShadow && m.receiveShadow);
    draws++;
    faces += m.geometry.index.count / 3;
  });
  assert.ok(draws <= 16 && faces <= 15000);
});

for (const [fps, speed] of [
  [30, 1.65],
  [60, 5.4],
  [120, 1.65],
]) {
  test(`shoe contacts follow the sound clock at ${speed} m/s and ${fps} Hz`, () => {
    const { walker, get, tick } = setup(),
      clock = new StepClock();
    const left = get('left-shoe'),
      right = get('right-shoe');
    walker.speed = speed;
    let contacts = 0,
      highest = 0;
    for (let frame = 0; frame < fps * 3; frame++) {
      tick(1 / fps);
      const a = sole(left) - walker.pos.z,
        b = sole(right) - walker.pos.z;
      assert.ok(a > -0.005 && b > -0.005);
      if (speed < 2) assert.ok(Math.min(a, b) < 0.005);
      if (clock.update(walker, 1 / fps)) {
        assert.ok(Math.abs(contacts % 2 ? b : a) < 0.005);
        contacts++;
      }
      highest = Math.max(highest, a, b);
    }
    assert.ok(contacts >= 6 && highest > (speed < 2 ? 0.08 : 0.25));
    walker.speed = 0;
    for (let i = 0; i < fps; i++) tick(1 / fps);
    assert.ok(Math.abs(sole(left) - walker.pos.z) < 0.005);
    assert.ok(Math.abs(sole(right) - walker.pos.z) < 0.005);
  });
}

test('bank through a turn, tuck in flight, leave contact on the ground and settle', () => {
  const { walker, get, tick } = setup();
  const jacket = get('windbreaker'),
    hips = get('hips'),
    contact = get('foot-contact');
  const opacity = contact.material.opacity;
  walker.speed = 5.4;
  for (let i = 0; i < 12; i++) {
    walker.heading += 0.045;
    tick(1 / 60);
  }
  assert.ok(jacket.rotation.x > 0.05);
  walker.grounded = false;
  walker.floorZ = 2.12;
  walker.pos.z = 2.8;
  walker.verticalSpeed = 2;
  for (let i = 0; i < 18; i++) tick(1 / 60);
  assert.ok(sole(get('right-shoe')) > walker.pos.z + 0.12);
  assert.ok(contact.material.opacity < opacity * 0.5);
  assert.ok(Math.abs(contact.matrixWorld.elements[13] - walker.floorZ) < 0.025);
  walker.verticalSpeed = -5;
  tick(1 / 30);
  walker.pos.z = walker.floorZ;
  walker.grounded = true;
  walker.speed = walker.verticalSpeed = 0;
  tick(1 / 60);
  const landing = hips.position.y;
  for (let i = 0; i < 60; i++) tick(1 / 60);
  assert.ok(hips.position.y > landing + 0.04);
  assert.ok(Math.abs(jacket.rotation.x) < 0.001);
});
