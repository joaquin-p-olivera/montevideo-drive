import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { scheduleSea } from '../src/shore.js';

// North edge at y = 0, plus the 48 m guard. The camera starts 202 m
// inland, facing the water. Use Water's shader clock (0.6x).
function fixture(ultra) {
  const ground = { nx: 2, ny: 2, cell: 2, height: [10, 10, -1, -1], inside: () => true, heightAt: () => 10 };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
  const scene = new THREE.Scene();
  const water = new THREE.Mesh();
  const eye = new THREE.Vector3();
  water.material.uniforms = { time: { value: 0 }, eye: { value: eye } };
  let count = 0;
  water.onBeforeRender = () => {
    count++;
    eye.copy(camera.position);
  };
  scheduleSea(water, ultra ? { north: 48 } : null, ground);
  function frame(t, x = 0, z = -250, altitude = 12, yaw = 0) {
    camera.position.set(x, altitude, z);
    camera.rotation.set(0, Math.PI + THREE.MathUtils.degToRad(yaw), 0);
    camera.updateMatrixWorld();
    water.userData.updateVisibility(camera);
    water.material.uniforms.time.value = t * 0.6;
    if (water.visible) water.onBeforeRender(null, scene, camera);
    return count;
  }
  return { camera, scene, water, eye, frame };
}

for (const ultra of [true, false]) {
  const quality = ultra ? 'Ultra' : 'High';
  test(quality + ' reuses only short inland moves measured from the last capture', () => {
    const { camera, eye, frame } = fixture(ultra);
    assert.equal(frame(0), 1);
    assert.equal(frame(0.033, 0.8), 1);
    assert.equal(eye.x, 0.8);
    assert.equal(frame(0.05), 1);
    assert.equal(eye.x, 0);
    assert.equal(frame(0.066, 1.6), 1);
    assert.equal(frame(0.088, 2.4), 2);
    assert.equal(frame(0.121, 2.8, -250, 12, 0.5), 2);
    assert.equal(frame(0.154, 3.2, -250, 12, 1), 3);
    assert.equal(frame(0.26, 3.4, -250, 12, 1), 4);
    camera.fov = 65;
    camera.updateProjectionMatrix();
    assert.equal(frame(0.27, 3.5, -250, 12, 1), 5);
    assert.equal(frame(0.1, 3.6, -250, 12, 1), 6);
  });
  test(quality + ' refreshes on return from an inland view or lighting change', () => {
    const { scene, water, frame } = fixture(ultra);
    assert.equal(frame(0), 1);
    assert.equal(frame(0.016, 0, -250, 12, 180), 1);
    assert.equal(water.visible, false);
    assert.equal(frame(0.032), 2);
    scene.environment = new THREE.Texture();
    assert.equal(frame(0.048), 3);
    scene.overrideMaterial = new THREE.MeshNormalMaterial();
    assert.equal(frame(0.25), 3);
    scene.overrideMaterial = null;
    assert.equal(frame(0.26), 4);
  });
  test(quality + ' retains live reflections on the coast and during drone motion', () => {
    const { frame } = fixture(ultra);
    assert.equal(frame(0, 0, 80), 1);
    assert.equal(frame(0.033, 0.3, 80), 2);
    assert.equal(frame(0.066, 0.6, 80), 3);
    assert.equal(frame(0.1, 0, -250, 65), 4);
    assert.equal(frame(0.133, 0.3, -250, 65), 5);
    assert.equal(frame(0.166, 0.6, -250, 65), 6);
  });
}
