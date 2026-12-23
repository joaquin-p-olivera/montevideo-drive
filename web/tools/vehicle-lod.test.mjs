import { MeshRay } from './mesh-ray.mjs';
import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { buildParkedCars } from '../src/props.js';
import { orientParked } from '../src/street-rules.js';

// Triangles per distant model before the LOD reduction (1113d25).
const baseline = { hatch: 1384, wagon: 1384, sedan: 1356, suv: 1376, pickup: 1348, van: 1260 };
const triangles = (g) => (g.index ?? g.attributes.position).count / 3;
const models = Object.fromEntries(Object.keys(CAR_TYPES).map((type) => [type, buildCarModel(type, false)]));

test('distant cars preserve the roof, wheel contact, axle centres and both lamp faces', () => {
  for (const [type, model] of Object.entries(models)) {
    const { H, wb } = CAR_TYPES[type];
    const parts = Object.values(model).map((g) => new Geo.Part(g));
    const bounds = new Geo.Bounds();
    for (const mesh of parts) bounds.expandByObject(mesh);
    assert.ok(Math.abs(bounds.max.y - H) < 1e-5, type);
    assert.ok(Math.abs(bounds.min.y) < 1e-5, type);
    const p = model.body.attributes.position;
    for (const sign of [-1, 1]) {
      const touches = new Set();
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getY(i)) < 1e-5 && Math.abs(p.getX(i) - (sign * wb) / 2) < 1e-5)
          touches.add(Math.sign(p.getZ(i)));
      }
      assert.equal(touches.size, 2, type);
      // Cast into each lens triangle from outside. A flipped quad or a
      // bumper covering the face would also hide emissive lights at night.
      const lens = sign > 0 ? model.front : model.rear;
      const vertices = lens.attributes.position;
      const visible = new Set();
      for (let i = 0; i < vertices.count; i += 3) {
        const centre = new Geo.Point();
        for (let j = i; j < i + 3; j++)
          centre.addScaledVector(new Geo.Point().fromBufferAttribute(vertices, j), 1 / 3);
        centre.x += sign;
        const ray = new MeshRay(centre, new Geo.Point(-sign, 0, 0));
        assert.equal(ray.intersectObjects(parts)[0]?.object.geometry, lens, type);
        visible.add(Math.sign(centre.z));
      }
      assert.equal(visible.size, 2);
    }
  }
});

test('distant geometry cuts at least a third of the Buceo parking triangle budget', (t) => {
  const props = JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url)));
  const fleet = { ...models, truck: models.pickup };
  const cars = orientParked(props.cars, props.network);
  const meshes = buildParkedCars(cars, fleet, props.stops);
  let before = 0,
    after = 0,
    count = 0;
  for (const mesh of meshes) {
    after += mesh.count * triangles(mesh.geometry);
    if (mesh.name !== 'vehicle-paint') continue;
    const type = Object.keys(models).find((k) => models[k].paint === mesh.geometry);
    count += mesh.count;
    before += mesh.count * baseline[type];
  }
  t.diagnostic(JSON.stringify({ count, before, after, reduction: 1 - after / before }));
  assert.ok(count > 700);
  assert.ok(after < (before * 2) / 3);
});
