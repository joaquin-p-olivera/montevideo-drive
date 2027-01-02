import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { busModel, urbanBus } from '../src/urban-bus.js';
import { carMaterials } from '../src/cars.js';
import { nose, flank } from '../src/cutcsa-shell.js';
import { entrances } from '../src/bus-doors.js';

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
      const bus = busModel(near, model);
      for (const group of model === 'electric' ? ['front', 'main'] : ['front']) {
        const { position, uv } = bus.getObjectByName('bus-' + group).geometry.attributes;
        const count = near ? 18 : 6;
        const lamps = group === 'main' ? 2 : 4 + (near ? 2 : 0);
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
  }
});

test('CUTCSA sign stays planar above the bowed windshield and the roof rolls into the flanks', () => {
  for (const electric of [false, true]) {
    for (const y of [2.532, 2.7, 2.88]) {
      const center = nose(electric, 0, y)[0];
      for (const z of [-0.949, -0.48, 0.48, 0.949]) assert.equal(nose(electric, z, y)[0], center);
      assert.ok(nose(electric, 1.06, y)[0] < center - 0.04);
    }
    assert.ok(nose(electric, 0, 1.4)[0] - nose(electric, 0.95, 1.4)[0] > 0.12);
  }
  assert.ok(flank(2.84) - flank(3.24) > 0.14);
});

test('CUTCSA front panels and bumper returns share every lower edge at both distances', () => {
  for (const near of [true, false])
    for (const model of ['diesel', 'electric']) {
      const p = busModel(near, model).getObjectByName('bus-body').geometry.attributes.position;
      for (const z of [-1.06, 1.06]) {
        for (const y of [0.29, 0.348, 0.48, 0.573]) {
          const x = nose(model === 'electric', z, y)[0];
          let front = false,
            corner = false;
          for (let i = 0; i < p.count; i++) {
            if (Math.hypot(p.getX(i) - x, p.getY(i) - y, p.getZ(i) - z) > 0.00001) continue;
            const base = i - (i % 3);
            for (let j = base; j < base + 3; j++) {
              const width = Math.abs(p.getZ(j));
              if (width < 1.059) front = true;
              if (width > 1.061) corner = true;
            }
          }
          assert.ok(front && corner, model + ' bumper at ' + [x, y, z]);
        }
      }
    }
});

test('Far bus entrances keep a glazed tint and the correct centre seal contrast', () => {
  for (const model of ['diesel', 'electric']) {
    const { position, color } = busModel(false, model).getObjectByName('bus-body').geometry.attributes;
    // Sample the outside top edge, avoiding the side panels behind the doors.
    function sample(x, y, offset) {
      const z = flank(y) + offset;
      for (let i = 0; i < position.count; i++)
        if (Math.hypot(position.getX(i) - x, position.getY(i) - y, position.getZ(i) - z) < 1e-5)
          return new Geo.Point().fromBufferAttribute(color, i);
      assert.fail(model + ' missing door panel at ' + x);
    }
    for (const [a, b] of entrances[model]) {
      const pane = sample(a, 2.64, 0.018);
      const seal = sample((a + b) / 2 - 0.02, 2.62, 0.03);
      assert.ok(pane.z > pane.y && pane.y > pane.x && pane.y > 0.015);
      assert.equal(seal.y < pane.y, model === 'electric');
    }
  }
});

test('The 19 electric passenger seats have a through-grip and stay clear of the door bays', () => {
  const model = busModel(true, 'electric');
  const p = model.getObjectByName('bus-body').geometry.attributes.position;
  // Cast along +X through the seat back, ignoring the walls behind it.
  function solid(x, y, z) {
    for (let i = 0; i < p.count; i += 3) {
      if (Math.abs(p.getX(i) - x) > 0.08) continue;
      const edge = (a, b) => (p.getY(a) - y) * (p.getZ(b) - z) - (p.getZ(a) - z) * (p.getY(b) - y);
      const a = edge(i, i + 1),
        b = edge(i + 1, i + 2),
        c = edge(i + 2, i);
      if (a * b > 0 && a * c > 0) return true;
    }
    return false;
  }
  let count = 0;
  for (const side of [-1, 1]) {
    for (let i = -5; i <= 5; i++) {
      const x = 0.84 * i,
        z = side * 0.89 + 0.013;
      const base = Math.abs(i) >= 3 ? 1.29 : 0.753;
      const opening = side > 0 && entrances.electric.some(([a, b]) => x >= a - 0.22 && x <= b + 0.257);
      assert.equal(solid(x - 0.21, base + 0.585, z), !opening, 'grip ' + [side, i]);
      if (opening) continue;
      assert.ok(!solid(x - 0.21, base + 0.51, z), 'slot ' + [side, i]);
      assert.ok(solid(x - 0.21, base + 0.42, z), 'back ' + [side, i]);
      count++;
    }
  }
  assert.equal(count, 19);
});
