import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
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

for (const backend of ['webgl', 'webgpu']) {
  test(backend + ' captures the environment once and restores the output on render failure', async (t) => {
    globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
    t.after(() => {
      delete globalThis.document;
    });
    const scene = new THREE.Scene(),
      camera = new THREE.PerspectiveCamera();
    const calls = [];
    let output = null;
    const renderer = {
      xr: { enabled: false },
      coordinateSystem: backend === 'webgpu' ? THREE.WebGPUCoordinateSystem : THREE.WebGLCoordinateSystem,
      getDrawingBufferSize: (v) => v.set(1280, 720),
      getRenderTarget: () => output,
      setRenderTarget: (target) => {
        output = target;
      },
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      render(world) {
        calls.push({ world, output });
      },
    };
    const layer = await effects({ backend, scene, camera, renderer, city: shop() });
    t.after(layer.dispose);
    assert.equal(calls.length, 6);
    const glass = scene.getObjectByName('shop-glass');
    assert.ok(calls.every((call) => call.output.texture === glass.material.envMap));
    layer.render();
    assert.equal(calls.length, 8);
    assert.equal(calls[6].world, scene);
    assert.equal(calls[6].output.width, 1280);
    assert.equal(calls[6].output.height, 720);
    assert.notEqual(calls[7].world, scene);
    assert.equal(calls[7].output, null);
    renderer.render = () => {
      throw Error('render failed');
    };
    assert.throws(() => layer.render(), /render failed/);
    assert.equal(output, null);
  });
}
