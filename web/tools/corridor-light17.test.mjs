import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { light17 } from '../src/corridor/light17.js';

async function setup(t, roofAt = () => 0) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 430);
  const renderer = { shadowMap: {}, capabilities: { maxTextureSize: 8192 } };
  const ground = { local: () => ({ roofAt }) };
  const env = new THREE.WebGLCubeRenderTarget(256);
  const capture = t.mock.method(THREE.PMREMGenerator.prototype, 'fromScene', (sky) => {
    assert.equal(sky.children.length, 1);
    assert.match(sky.children[0].material.fragmentShader, /cloudNoise = clamp\(.50/);
    assert.doesNotMatch(sky.children[0].material.fragmentShader, /polarizer/);
    return env;
  });
  const light = await light17({ scene, camera, renderer, ground, origin: [0, 0, 0] });
  return { scene, camera, renderer, light, capture, env };
}

test('S17 daylight captures one unfiltered coastal dome and frees both shadow maps', async (t) => {
  const { scene, camera, renderer, light, capture, env } = await setup(t);
  assert.equal(scene.environment, env.texture);
  assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping);
  assert.equal(renderer.shadowMap.type, THREE.PCFShadowMap);
  assert.match(light.sky.material.fragmentShader, /polarizer/);
  assert.ok(light.sky.userData.noAO);
  assert.equal(light.sun.shadow.mapSize.x, 4096);
  assert.equal(light.nearSun.shadow.mapSize.x, 2048);
  assert.equal(scene.children.filter((o) => o.castShadow).length, 2);
  camera.position.set(-240, 27, 40);
  light.follow(camera.position, 1 / 30);
  assert.ok(light.sun.shadow.needsUpdate);
  assert.ok(light.sky.position.equals(camera.position));
  light.follow(camera.position, 1 / 30);
  assert.equal(light.sun.shadow.needsUpdate, false);
  camera.position.x += 4.1;
  light.follow(camera.position, 1 / 30);
  assert.ok(light.sun.shadow.needsUpdate);
  assert.equal(capture.mock.callCount(), 1);
  const disposed = [env, light.sky.geometry, light.sky.material, light.sun, light.nearSun].map((o) =>
    t.mock.method(o, 'dispose')
  );
  light.dispose();
  assert.ok(disposed.every((fn) => fn.mock.callCount() === 1));
  assert.equal(scene.environment, null);
  assert.equal(scene.children.length, 0);
});

test('both Ultra cascades snap in light space over a sloping roadway', async (t) => {
  const { camera, light } = await setup(t);
  t.after(() => light.dispose());
  for (let i = 0; i < 12; ++i) {
    camera.position.set(100 - i * 0.23, 25 + i * 0.04, -70 + i * 0.12);
    camera.lookAt(-20, 9, 15);
    const car = camera.position.clone();
    light.follow(car, 1 / 30);
    assert.ok(camera.position.equals(car));
    for (const sun of [light.sun, light.nearSun]) {
      const s = sun.shadow;
      const texel = (s.camera.right - s.camera.left) / s.mapSize.x;
      for (const axis of [light.right, light.up]) {
        const d = sun.target.position.dot(axis) / texel;
        assert.ok(Math.abs(d - Math.round(d)) < 1e-8);
      }
      assert.ok(sun.position.clone().sub(sun.target.position).normalize().distanceTo(light.sunDir) < 1e-8);
    }
  }
});

test('missing sectors do not alter exposure and shared materials acquire fog only once', async (t) => {
  let roof = Infinity;
  const { renderer, light, camera } = await setup(t, () => roof);
  t.after(() => light.dispose());
  camera.position.set(86, 17, -4);
  light.follow(camera.position, 1 / 30);
  assert.equal(renderer.toneMappingExposure, light.baseExposure);
  roof = 42;
  light.follow(camera.position, 1 / 30);
  assert.ok(renderer.toneMappingExposure > light.baseExposure);
  assert.ok(renderer.toneMappingExposure < light.baseExposure * 1.32);

  const material = new THREE.MeshStandardMaterial();
  const hook = t.mock.fn();
  material.onBeforeCompile = hook;
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  light.attach(group);
  const key = material.customProgramCacheKey();
  light.attach(group);
  assert.equal(material.customProgramCacheKey(), key);
  assert.match(key, /aerial-fog/);
  const shader = { uniforms: {} };
  material.onBeforeCompile(shader, renderer);
  assert.equal(hook.mock.callCount(), 1);
  assert.ok(shader.uniforms.uFogSunDir.value.equals(light.sunDir));
});
