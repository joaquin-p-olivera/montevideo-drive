import assert from 'node:assert/strict';
import test from 'node:test';
import { floorTransforms, worldFloors } from '../../src/babylon/architecture.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
import { shadowsFragmentFunctionsWGSL } from '@babylonjs/core/ShadersWGSL/ShadersInclude/shadowsFragmentFunctions.js';
import { skipEmptyPenumbra } from '../../src/babylon/cascade-budget.js';
import { instanceView, reflectionViews } from '../../src/babylon/instance-view.js';

test('both reflected cameras retain their objects and casters, then release them independently', () => {
  const reflection = reflectionViews();
  const view = instanceView();
  const projection = Matrix.Identity();
  const camera = Frustum.GetPlanes(projection);
  const road = new Plane(1, 0, 0, -10);
  const shop = new Plane(1, 0, 0, -20);
  const begin = (a, b) =>
    view.begin(camera, { direction: Vector3.Down() }, undefined, undefined, reflection(projection, a, b));
  const skip = (x, y = 0, casts = false) =>
    view.skip(Matrix.Translation(x, y, 0).m, 0, { a: 0.1, b: 0.1, c: 0.1 }, casts, true);
  begin(road, shop);
  assert.equal(skip(0), false);
  assert.equal(skip(20), false);
  assert.equal(skip(40), false);
  assert.equal(skip(40, 20), true);
  assert.equal(skip(40, 20, true), false);
  assert.equal(skip(60, 20, true), true);
  begin(null, shop);
  assert.equal(skip(20), true);
  assert.equal(skip(40), false);
  begin();
  assert.equal(skip(40), true);
  assert.equal(skip(40, 20, true), true);
});

test('empty PCSS searches return full light without changing taps or other shadow functions', () => {
  const original = shadowsFragmentFunctionsWGSL.shader;
  const store = { shadowsFragmentFunctions: original };
  assert.ok(skipEmptyPenumbra(store));
  const updated = store.shadowsFragmentFunctions;
  assert.match(updated, /if \(numBlocker<1.0\) \{ return 1.0; \}\s*var avgBlockerDepth/);
  assert.equal(
    updated
      .replace('if (numBlocker<1.0) { return 1.0; }\n', '')
      .replace(
        'textureSampleCompareLevel(shadowTexture,shadowSampler,coords.xy,i32(coords.z),coords.w)',
        'textureSampleCompare(shadowTexture,shadowSampler,coords.xy,i32(coords.z),coords.w)'
      ),
    original
  );
  const changed = {
    shadowsFragmentFunctions: original.replace('fn computeShadowWithCSMPCSS(', 'fn changed('),
  };
  const before = changed.shadowsFragmentFunctions;
  assert.equal(skipEmptyPenumbra(changed), false);
  assert.equal(changed.shadowsFragmentFunctions, before);
});

test('tower casters use the glTF parent and each floor height without changing colour matrices', () => {
  const floors = floorTransforms({ start: 8, floors: 3, pitch: 3.5 });
  const before = floors.slice();
  const world = Matrix.Scaling(-1, 1, 1).multiply(Matrix.Translation(35, 2, -7));
  const boxes = worldFloors(floors, world);
  for (let i = 0; i < 3; i++) {
    const corner = Vector3.TransformCoordinates(new Vector3(3, 8, 4), Matrix.FromArray(boxes, 16 * i));
    assert.ok(corner.equalsWithEpsilon(new Vector3(32, 10 + 3.5 * i, -3), 1e-5));
  }
  assert.deepEqual(floors, before);
});
