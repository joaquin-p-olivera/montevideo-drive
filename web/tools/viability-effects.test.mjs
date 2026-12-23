import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { effects, shopBays } from '../src/viability/effects.js';

function shop({ front = 1, commercial = 1 } = {}) {
  return {
    buildings: [[5, 8, 0, 0, 0, 0, 0, 0, 0, 3, 3.5, commercial]],
    arrays: {
      // Two triangles on the north-south axis, frontage facing east.
      wall_pos: [1, 2, 5, 1, 8, 5, 1, 8, 13, 1, 8, 13, 1, 2, 13, 1, 2, 5],
      wall_front: Array(6).fill(front),
      wall_bld: Array(6).fill(0),
    },
  };
}

test('only the lower edge of a street-facing shop gets display bays', () => {
  assert.deepEqual(shopBays(shop({ front: 0 })), []);
  assert.deepEqual(shopBays(shop({ commercial: 0 })), []);
  const bays = shopBays(shop());
  assert.deepEqual(
    bays.map((b) => b.z),
    [-3.5, -6.5]
  );
  for (const b of bays) {
    assert.equal(b.yaw, Math.PI / 2);
    assert.equal(b.x, 1);
    assert.ok(b.width < 3 && b.width > 2.5);
    assert.ok(b.y - b.height / 2 > 5 && b.y + b.height / 2 < 8.5);
  }
});

test('storefronts supply frame and glass matrices for Babylon reflections', async (t) => {
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
  t.after(() => {
    delete globalThis.document;
  });
  const scene = new Geo.Assembly();
  let enabled = false;
  await effects({
    scene,
    city: shop(),
    renderer: {
      effects() {
        enabled = true;
      },
    },
  });
  assert.ok(enabled);
  assert.equal(scene.children.length, 2);
  for (const mesh of scene.children) {
    assert.ok(mesh.count > 0);
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  }
});
