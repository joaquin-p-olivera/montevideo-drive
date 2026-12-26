import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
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
      const normal = new Geo.Point();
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
      if (p.getX(i) > 5.6) front.push(new Geo.Point().fromBufferAttribute(p, i));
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
    const transform = new Geo.Pose();
    for (let i = 0; i < 4; i++) {
      wheels.getMatrixAt(i, transform);
      const center = new Geo.Point().setFromMatrixPosition(transform);
      assert.ok(Math.abs(Math.abs(center.x) - patch.getX(i)) < 1e-5);
      assert.ok(Math.abs(Math.abs(center.z) - patch.getY(i)) < 1e-5);
      const marker = new Geo.Point(0, -0.48, 0).applyMatrix4(transform);
      assert.ok(Math.abs(marker.x - center.x + 0.48) < 1e-5);
      assert.ok(Math.abs(marker.y - 0.48) < 1e-5);
    }
  }
});

test('CUTCSA keeps both silhouettes inside the bus envelope and LOD budgets', () => {
  for (const near of [true, false]) {
    for (const model of ['diesel', 'electric']) {
      const bus = busModel(near, model);
      let triangles = 0;
      for (const part of bus.children) {
        const { position, normal } = part.geometry.attributes;
        triangles += (position.count * (part.count ?? 1)) / 3;
        assert.ok(position.array.every(Number.isFinite));
        assert.ok(normal.array.every(Number.isFinite));
      }
      // Include the contact patch and the close destination/branding atlas.
      assert.ok(triangles + 96 + (near ? 160 : 0) < (near ? 8000 : 1600));
      const body = bus.getObjectByName('bus-body').geometry.attributes.position;
      let height = 0;
      for (let i = 0; i < body.count; i++) {
        height = Math.max(height, body.getY(i));
        assert.ok(Math.abs(body.getX(i)) < 5.98);
        if (body.getY(i) < 2) assert.ok(Math.abs(body.getZ(i)) < 1.3);
      }
      assert.equal(height > 3.3, model === 'electric');
    }
  }
});

test('CUTCSA reflector UVs stay on each lens and the near projector stands proud of its bezel', () => {
  for (const model of ['diesel', 'electric']) {
    for (const near of [false, true]) {
      const { position, uv } = busModel(near, model).getObjectByName('bus-front').geometry.attributes;
      const count = near ? 18 : 6;
      const lamps = (model === 'electric' ? 6 : 4) + (near ? 2 : 0);
      assert.equal(uv.count, position.count);
      assert.equal(uv.count, lamps * count * 3);
      assert.ok(uv.array.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
      for (let start = 0; start < uv.count; start += 3 * count) {
        let rim = 0;
        for (let i = start; i < start + 3 * count; i += 3) {
          assert.equal(uv.getX(i), 0.5);
          assert.equal(uv.getY(i), 0.5);
          rim += position.getX(i + 1);
        }
        if (near) assert.ok(position.getX(start) - rim / count > 0.006);
      }
    }
  }
});
