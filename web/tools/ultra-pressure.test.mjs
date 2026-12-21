import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SceneGTAOPass } from '../src/normal-pass.js';
import { UltraUpdates } from '../src/ultra-updates.js';

test('pressure extends only moving far-shadow reuse, within the same distance limits', () => {
  function replay(fps, speed, pressure) {
    const camera = new THREE.PerspectiveCamera(),
      center = new THREE.Vector3();
    const updates = new UltraUpdates(),
      sky = {};
    let refreshes = 0;
    for (let i = 0; i < 6 * fps; ++i) {
      camera.position.z = (-speed * i) / fps;
      camera.updateMatrixWorld();
      center.copy(camera.position).z -= 60;
      updates.update(camera, sky, center, 1 / fps, pressure);
      if (updates.far) ++refreshes;
      assert.ok(updates.farAge < (pressure && speed ? 0.12 : 0.08));
      assert.ok(updates.farEye.distanceTo(camera.position) <= 4);
      assert.ok(updates.farCenter.distanceTo(center) <= 4);
      if (speed) assert.ok(updates.wet && updates.glass);
    }
    return refreshes;
  }
  for (const fps of [20, 30]) {
    assert.equal(replay(fps, 0, true), replay(fps, 0, false));
    assert.equal(replay(fps, 18, false), 60);
    assert.equal(replay(fps, 18, true), fps === 20 ? 40 : 45);
    assert.equal(replay(fps, 180, true), 6 * fps);
  }
});

test('pressure preserves invalidation on camera cuts, environment and projection changes', () => {
  const camera = new THREE.PerspectiveCamera(),
    center = new THREE.Vector3();
  const updates = new UltraUpdates();
  let sky = {};
  function tick() {
    camera.updateMatrixWorld();
    camera.getWorldDirection(center).multiplyScalar(60).add(camera.position);
    updates.update(camera, sky, center, 0.016, true);
    return updates.far;
  }
  assert.ok(tick());
  camera.rotation.y = 0.1;
  assert.equal(tick(), false);
  assert.ok(tick()); // pan ended, beyond 4 m
  camera.rotation.y += 0.2;
  assert.ok(tick());
  sky = {};
  assert.ok(tick());
  camera.aspect = 2;
  camera.updateProjectionMatrix();
  assert.ok(tick());
  updates.reset();
  assert.ok(tick());
});

test('Ultra fades horizon pairs without changing programs, targets or denoising', () => {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  for (const samples of [8, 16, 32]) {
    const pass = new SceneGTAOPass(scene, camera, 8, 8, undefined, { samples });
    const { gtaoMaterial, pdMaterial, normalTexture, depthTexture } = pass;
    const version = gtaoMaterial.version,
      denoise = pdMaterial.version;
    const pressure = gtaoMaterial.uniforms.uHorizonPressure;
    pass.setPressure(true, 1);
    if (samples === 32) {
      assert.equal(pressure.value, 0.05); // a hitch cannot skip the fade
      assert.match(gtaoMaterial.fragmentShader, /j < int\(ceil\(pairs\)\)/);
      assert.equal(gtaoMaterial.fragmentShader.match(/cosHorizons\.[xy] \+= weight/g).length, 2);
      for (let i = 0; i < 20; i++) pass.setPressure(true, 0.05);
      assert.equal(pressure.value, 1);
      pass.setPressure(false, 0.02);
      assert.equal(pressure.value, 0.98);
      for (let i = 0; i < 20; i++) pass.setPressure(false, 0.05);
      assert.equal(pressure.value, 0);
      pass.setPressure(true, 0, true);
      assert.equal(pressure.value, 1);
    } else {
      assert.equal(pressure, undefined);
      assert.doesNotMatch(gtaoMaterial.fragmentShader, /uHorizonPressure/);
    }
    assert.equal(gtaoMaterial.version, version);
    assert.equal(pdMaterial.version, denoise);
    assert.equal(pass.normalTexture, normalTexture);
    assert.equal(pass.depthTexture, depthTexture);
    pass.dispose();
  }
});
