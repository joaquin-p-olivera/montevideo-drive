import * as Geo from '../src/geometry/index.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { unpackCar } from '../src/coachwork.js';
import { distantCar } from '../src/distant-cars.js';
import { optimizeParkedCars } from '../src/parked-detail.js';
import { MovingFleet } from '../src/cars.js';

function triangles(model) {
  return Object.values(model).reduce((n, g) => n + (g.index ?? g.attributes.position).count / 3, 0);
}

// Project the actual triangles onto a 2.5 cm grid. Comparing the union
// of opaque parts includes the wheel cutouts and catches wheelbase,
// overhang and glass profile regressions that a bounding box would miss.
function silhouette(model, angle) {
  const mask = new Uint8Array(256 * 96);
  const c = 40 * Math.cos(angle),
    s = 40 * Math.sin(angle);
  for (const [key, g] of Object.entries(model)) {
    if (key === 'contact') continue;
    const p = g.attributes.position;
    const xy = Array.from({ length: p.count }, (_, i) => [
      128 + c * p.getX(i) + s * p.getZ(i),
      p.getY(i) * 40,
    ]);
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const [ax, ay] = xy[idx[i]],
        [bx, by] = xy[idx[i + 1]],
        [cx, cy] = xy[idx[i + 2]];
      const maxX = Math.max(ax, bx, cx),
        maxY = Math.max(ay, by, cy);
      for (let y = Math.ceil(Math.min(ay, by, cy)); y <= maxY; y++)
        for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= maxX; x++) {
          const a = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
          const b = (cx - bx) * (y - by) - (cy - by) * (x - bx);
          const c = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
          if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) mask[y * 256 + x] = 1;
        }
    }
  }
  return mask;
}

for (const [type, t] of Object.entries(CAR_TYPES)) {
  test(type + ' retains the GLB silhouette and tyre placement on the far batch', async () => {
    const file = await readFile(new URL('../public/models/buceo/' + type + '-street.glb', import.meta.url));
    const gltf = await new Geo.AssetReader().parseAsync(Uint8Array.from(file).buffer, '');
    const near = unpackCar(gltf.scene, type),
      far = distantCar(type, true);
    for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
      const a = silhouette(near, angle),
        b = silhouette(far, angle);
      let union = 0,
        intersection = 0;
      for (let i = 0; i < a.length; i++) {
        union += a[i] | b[i];
        intersection += a[i] & b[i];
      }
      assert.ok(intersection / union > 0.9, type + ' at ' + angle + ' overlap ' + intersection / union);
    }
    assert.deepEqual(far.axles, near.axles);
    const p = far.body.attributes.position;
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const tyre = [];
        for (let i = 0; i < p.count; i++)
          if (p.getY(i) < 1e-5 && p.getX(i) * x > 0 && p.getZ(i) * z > 0) {
            assert.ok(Math.abs(p.getX(i) * x - t.wb / 2) < 1e-5);
            tyre.push(p.getZ(i) * z);
          }
        assert.equal(tyre.length, 3);
        assert.ok(Math.abs((Math.min(...tyre) + Math.max(...tyre)) / 2 - near.axles[1]) < 1e-5);
      }
    near.far = far;
    const parked = optimizeParkedCars({ type: near }).type;
    assert.equal(parked.far.rear, null);
    const fleet = new MovingFleet(near, [0x999999]);
    for (const [x, index] of [
      [52, 0],
      [56, 1],
      [50, 1],
      [47, 0],
    ]) {
      fleet.setPose(0, x, 0, 0, 0, { x: 0, y: 0, z: 0 });
      fleet.commit();
      assert.equal(fleet.batches[index].fleet.paint.count, 1);
      assert.equal(fleet.batches[1 - index].fleet.paint.count, 0);
      assert.equal(fleet.wheels.mesh.count, index === 0 ? 4 : 0);
    }
  });

  test(type + ' far LOD retains batches within the original triangle budget', () => {
    for (const detail of [false, true]) {
      const model = distantCar(type, detail),
        old = buildCarModel(type, false, detail);
      assert.deepEqual(Object.keys(model).sort(), Object.keys(old).sort());
      assert.ok(triangles(model) <= triangles(old), triangles(model) + ' vs ' + triangles(old));
      assert.ok(model.paint.attributes.doorJoints && model.plate.attributes.uv);
      for (const g of Object.values(model)) {
        const { position, normal } = g.attributes;
        for (const attr of Object.values(g.attributes)) {
          assert.equal(attr.count, position.count);
          assert.ok(attr.array.every(Number.isFinite));
        }
        const v = new Geo.Point();
        for (let i = 0; i < normal.count; i++)
          assert.ok(Math.abs(v.fromBufferAttribute(normal, i).length() - 1) < 1e-5);
        const idx = g.index.array;
        assert.ok(idx.every((i) => i < position.count));
        for (let j = 0; j < idx.length; j += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => new Geo.Point().fromBufferAttribute(position, idx[j + k]));
          assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12);
        }
      }
    }
  });
}

test('SUV mirrors retain both outer silhouettes when the fleet switches to far LOD', async () => {
  const file = await readFile(new URL('../public/models/buceo/suv-street.glb', import.meta.url));
  const gltf = await new Geo.AssetReader().parseAsync(Uint8Array.from(file).buffer, '');
  const reference = silhouette(unpackCar(gltf.scene, 'suv'), Math.PI / 2);
  for (const detail of [false, true]) {
    const model = distantCar('suv', detail);
    assert.ok(triangles(model) <= (detail ? 814 : 774));
    const mask = silhouette(model, Math.PI / 2);
    // Compare each mirror independently outside the doors at window height.
    for (const side of [-1, 1]) {
      let union = 0,
        intersection = 0;
      for (let y = 40; y <= 50; y++)
        for (let x = 37; x <= 48; x++) {
          const i = y * 256 + 128 + side * x;
          union += reference[i] | mask[i];
          intersection += reference[i] & mask[i];
        }
      assert.ok(intersection / union > 0.65, 'mirror overlap ' + intersection + '/' + union);
    }
  }
});
