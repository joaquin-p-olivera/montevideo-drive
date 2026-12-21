import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { urbanLight } from '../src/urban-light.js';

function fixture(query = '') {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  const atmosphere = { sunDir: new THREE.Vector3(0, 1, 0), night: 0 };
  const fx = urbanLight(camera, {}, new URLSearchParams(query));
  const [resolve, save, blur] = fx.passes;
  function frame(x, yaw = 0, width = 880) {
    save.setSize(width, 430);
    camera.position.x = x;
    camera.rotation.y = THREE.MathUtils.degToRad(yaw);
    camera.updateMatrixWorld();
    const projection = camera.projectionMatrix.clone();
    fx.begin(atmosphere);
    assert.equal(resolve.enabled, save.enabled);
    if (blur) assert.equal(blur.enabled, Boolean(resolve.uniforms.valid.value));
    const state = resolve.enabled ? (resolve.uniforms.valid.value ? 'blend' : 'seed') : 'idle';
    fx.end();
    assert.ok(camera.projectionMatrix.equals(projection));
    return state;
  }
  return { camera, fx, resolve, save, frame };
}

test('temporal stability uses the existing history and honours test mode and A/B controls', () => {
  for (const params of ['taa=0', 'test=1', 'test=1&stableTaa=1', 'test=1&taa=0']) {
    assert.equal(fixture(params).fx.passes.length, 0);
  }
  for (const params of ['', 'test=1&taa=1']) {
    const { fx, resolve, save } = fixture(params);
    assert.equal(fx.passes.length, 2);
    assert.equal(resolve.material.defines.STABLE_TAA, 1);
    assert.equal(resolve.uniforms.history.value, save.renderTarget.texture);
    assert.equal(save.renderTarget.texture.type, THREE.HalfFloatType);
  }
  const { resolve, frame } = fixture('stableTaa=0');
  assert.equal(resolve.material.defines.STABLE_TAA, undefined);
  frame(0);
  frame(1);
  assert.equal(frame(1, 40), 'blend');
});

test('continuous travel preserves history, while sudden turns and teleports invalidate it', () => {
  const { frame } = fixture('blur=.4');
  assert.equal(frame(0), 'idle');
  assert.equal(frame(1), 'seed');
  for (let x = 2; x <= 35; x++) assert.equal(frame(x, x * 0.5), 'blend');
  assert.equal(frame(36, 60), 'seed');
  assert.equal(frame(37, 61), 'blend');
  assert.equal(frame(49, 62), 'seed');
  assert.equal(frame(50, 62), 'blend');
  assert.equal(frame(50, 62), 'idle');
  assert.equal(frame(51, 62), 'seed');
  assert.equal(frame(52, 62), 'blend');
});

test('resolution, projection and explicit resets never reuse stale pixels', () => {
  const { camera, frame, fx } = fixture();
  frame(0);
  frame(1);
  assert.equal(frame(2), 'blend');
  assert.equal(frame(3, 0, 960), 'idle');
  assert.equal(frame(4, 0, 960), 'seed');
  assert.equal(frame(5, 0, 960), 'blend');
  camera.fov = 55;
  camera.updateProjectionMatrix();
  assert.equal(frame(6, 0, 960), 'idle');
  assert.equal(frame(7, 0, 960), 'seed');
  assert.equal(frame(8, 0, 960), 'blend');
  fx.reset();
  assert.equal(frame(9, 0, 960), 'idle');
});
