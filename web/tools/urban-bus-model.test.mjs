import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { busModel, urbanBus } from '../src/urban-bus.js';
import { carMaterials } from '../src/cars.js';

for (const near of [true, false])
  test('Rivera bus geometry and lighting, ' + (near ? 'near' : 'far'), () => {
    const model = busModel(near);
    assert.equal(model.children.length, 5);
    let triangles = 0;
    for (const mesh of model.children) {
      const g = mesh.geometry;
      triangles += ((g.index?.count ?? g.attributes.position.count) / 3) * (mesh.count ?? 1);
      assert.equal(g.attributes.color.count, g.attributes.position.count);
      const normal = new THREE.Vector3();
      for (let i = 0; i < g.attributes.normal.count; i++) {
        assert.ok(Math.abs(normal.fromBufferAttribute(g.attributes.normal, i).lengthSq() - 1) < 1e-5);
      }
    }
    assert.ok(triangles < (near ? 8000 : 1600));
    for (const key of ['front', 'rear', 'glass', 'body']) {
      assert.equal(model.getObjectByName('bus-' + key).material, carMaterials[key]);
    }
    // The windshield must bow in plan and sweep back above the belt.
    const p = model.getObjectByName('bus-glass').geometry.attributes.position;
    const front = [];
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) > 5.6) front.push(new THREE.Vector3().fromBufferAttribute(p, i));
    }
    const band = (y) => front.filter((v) => Math.abs(v.y - y) < 0.001).map((v) => v.x);
    const bottom = band(1.19),
      top = band(2.374);
    assert.ok(Math.max(...bottom) - Math.min(...bottom) > 0.06);
    assert.ok(Math.max(...bottom) - Math.max(...top) > 0.1);
  });

test('Rolling bus tyres follow the same contact patch on both sides of the LOD switch', (t) => {
  let destination;
  const original = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        fillText(text) {
          destination = text;
        },
        fillRect() {},
      }),
    }),
  };
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  const bus = urbanBus();
  assert.equal(destination, 'RIVERA');
  const patch = bus.children.find((m) => m.material === carMaterials.contact).geometry.attributes.tyreCenter;
  const d = (0.48 * Math.PI) / 2;
  bus.userData.roll(d);
  for (const { object } of bus.levels) {
    const wheels = object.getObjectByName('rolling-wheels');
    assert.ok(wheels.isInstancedMesh);
    assert.equal(wheels.count, 4);
    const revision = wheels.instanceMatrix.version;
    bus.userData.roll(d);
    assert.equal(wheels.instanceMatrix.version, revision);
    const transform = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      wheels.getMatrixAt(i, transform);
      const center = new THREE.Vector3().setFromMatrixPosition(transform);
      assert.ok(Math.abs(Math.abs(center.x) - patch.getX(i)) < 1e-5);
      assert.ok(Math.abs(Math.abs(center.z) - patch.getY(i)) < 1e-5);
      const marker = new THREE.Vector3(0, -0.48, 0).applyMatrix4(transform);
      assert.ok(Math.abs(marker.x - center.x + 0.48) < 1e-5);
      assert.ok(Math.abs(marker.y - 0.48) < 1e-5);
    }
  }
});
