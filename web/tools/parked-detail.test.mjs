import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { CarFleet, setCarLightsNight } from '../src/cars.js';
import { optimizeParkedCars } from '../src/parked-detail.js';
import { buildParkedCars } from '../src/props.js';
import { orientParked } from '../src/street-rules.js';

const original = {};
for (const type of Object.keys(CAR_TYPES)) {
  const model = buildCarModel(type);
  model.far = buildCarModel(type, false);
  original[type === 'pickup' ? 'truck' : type] = model;
}
const parked = optimizeParkedCars(original);

test('parked indices reproduce every distant triangle and its shading attributes', () => {
  for (const [name, model] of Object.entries(original)) {
    const far = model.far;
    const copy = parked[name];
    assert.equal(copy.axles, model.axles);
    for (const part of Object.keys(model)) if (part !== 'far') assert.equal(copy[part], model[part]);
    assert.equal(copy.far.plate, far.plate);
    assert.equal(copy.far.rear, null);
    const front = mergeGeometries([far.front, far.rear]);
    for (const part of ['paint', 'glass', 'body', 'front']) {
      const expected = part === 'front' ? front : far[part];
      const expanded = copy.far[part].toNonIndexed();
      for (const [key, attr] of Object.entries(expected.attributes)) {
        const values = expanded.attributes[key].array;
        assert.equal(values.length, attr.array.length);
        // Cylinder end normals at 2π differ by floating point roundoff.
        assert.ok(
          values.every((v, i) => Math.abs(v - attr.array[i]) < 1e-12),
          name + '/' + part + '/' + key
        );
      }
    }
  }
});

test('night lights stay off on both parked lenses and independent in traffic', () => {
  const fleet = new CarFleet(original.sedan.far, 1, { parked: true });
  const traffic = new CarFleet(original.sedan.far, 1);
  try {
    setCarLightsNight(1);
    for (const lamp of ['vehicle-front', 'vehicle-rear']) {
      assert.equal(fleet.meshes.find((m) => m.name === lamp).material.emissiveIntensity, 0);
      assert.ok(traffic.meshes.find((m) => m.name === lamp).material.emissiveIntensity > 0);
    }
  } finally {
    setCarLightsNight(0);
  }
});

test('Buceo parking uses fewer distant vertex records and batches with identical placement', (t) => {
  const props = JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url)));
  const cars = orientParked(props.cars, props.network);
  const ground = { heightAt: (x, y) => Math.sin(0.2 * x) + Math.cos(0.17 * y) };
  function measure(models) {
    const bodies = [];
    const meshes = buildParkedCars(cars, models, props.stops, ground, bodies);
    const far = meshes.filter((m) => !m.userData.instanceLOD.near);
    let vertices = 0,
      triangles = 0;
    for (const { count, geometry: g } of far) {
      vertices += count * g.attributes.position.count;
      triangles += (count * (g.index ?? g.attributes.position).count) / 3;
    }
    return { bodies, meshes, stats: { vertices, triangles, batches: far.length } };
  }
  const a = measure(original),
    b = measure(parked);
  assert.deepEqual(a.bodies, b.bodies);
  const kept = a.meshes.filter((m) => m.userData.instanceLOD.near || m.name !== 'vehicle-rear');
  assert.equal(kept.length, b.meshes.length);
  b.meshes.forEach((mesh, i) => {
    assert.equal(mesh.name, kept[i].name);
    assert.equal(mesh.castShadow, kept[i].castShadow);
    assert.deepEqual(mesh.instanceMatrix.array, kept[i].instanceMatrix.array);
  });
  t.diagnostic(JSON.stringify({ cars: b.bodies.length, before: a.stats, after: b.stats }));
  assert.ok(b.stats.vertices < a.stats.vertices * 0.5);
  assert.equal(b.stats.triangles, a.stats.triangles);
  assert.ok(b.stats.batches < a.stats.batches);
});
