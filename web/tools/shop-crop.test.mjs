import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { shopGlass } from '../src/shop-glass.js';
import { shopReflections } from '../src/shop-reflections.js';

function fixture(centers) {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(55, 1.6, 0.1, 200);
  const mesh = shopGlass(
    centers.map(([x, z, angle = 0]) => ({
      width: 2,
      height: 2,
      angle,
      position: [x, 1, z],
      tint: 0xffffff,
    })),
    { value: 0 }
  );
  const refresh = shopReflections(scene, camera, mesh, []);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  let target, crop;
  // Drive the real Three.js Reflector through its target switch.
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget: (t) => {
      target = t;
    },
    state: { buffers: { depth: { setMask() {} } } },
    xr: {},
    shadowMap: {},
    render() {
      assert.ok(target.scissorTest);
      crop = target.scissor.clone();
    },
  };
  return (x, z, yaw = 0) => {
    crop = null;
    camera.position.set(x, 1, z);
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    refresh(renderer);
    assert.equal(target == null, true);
    return { crop, projection: shader.uniforms.reflectionProjection.value, geometry: mesh.geometry };
  };
}

test('crop contains all samples for two shop panes across a pan, including a recessed return', () => {
  const update = fixture([
    [0, 0],
    [3, -0.27, 0.035],
  ]);
  for (const yaw of [-0.26, 0, 0.14]) {
    const { crop, projection, geometry } = update(-0.5, 9, yaw);
    assert.ok(crop.z * crop.w < 768 * 480 * 0.42);
    for (let i = 0; i < 8; i++) {
      const uv = new THREE.Vector3()
        .fromBufferAttribute(geometry.attributes.position, i)
        .applyMatrix4(projection);
      if (uv.x < 0 || uv.x > 1) continue;
      assert.ok(crop.x <= uv.x * 768 && crop.x + crop.z >= uv.x * 768);
      assert.ok(crop.y <= uv.y * 480 && crop.y + crop.w >= uv.y * 480);
    }
  }
});
test('close view uses every pixel and a back-facing pane skips the pass', () => {
  const update = fixture([[0, 0]]);
  assert.deepEqual(update(0, 0.45).crop.toArray(), [0, 0, 768, 480]);
  assert.equal(update(0, -2, Math.PI).crop, null);
  assert.equal(update(0, 39).crop, null);
});
