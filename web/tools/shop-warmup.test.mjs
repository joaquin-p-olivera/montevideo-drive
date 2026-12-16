import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {warmShopReflections} from '../src/shop-warmup.js';

function fixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(2, 3, 4);
  const street = new THREE.Mesh();
  const panels = new THREE.InstancedMesh(street.geometry, street.material, 7);
  panels.setColorAt(0, new THREE.Color(0xff0044));
  const sun = new THREE.DirectionalLight(), hidden = new THREE.Mesh();
  hidden.visible = false;
  for (const o of [street, panels, hidden, sun]) o.layers.enable(2);
  scene.add(street, panels, hidden, sun, new THREE.Mesh(), new THREE.DirectionalLight());
  const initial = new THREE.WebGLCubeRenderTarget(16);
  const renderer = {
    target: initial, face: 3, mip: 1,
    extensions: { has(name) { return name === 'KHR_parallel_shader_compile'; } },
    getRenderTarget() { return this.target; },
    getActiveCubeFace() { return this.face; },
    getActiveMipmapLevel() { return this.mip; },
    setRenderTarget(target, face=0, mip=0) {
      Object.assign(this, {target, face, mip});
    },
    compileAsync() { throw new Error('unexpected compile'); },
  };
  return {renderer, scene, camera, initial, street, panels, sun};
}

test('shop warmup limits shader variants to reflected meshes and restores HDR state before yielding', async () => {
  const {renderer, scene, camera, initial, street, panels, sun} = fixture();
  const original = scene.children.slice();
  let finish, disposed = 0, args;
  renderer.compileAsync = function (batch, view, lightScene) {
    args = {batch, view, lightScene, type: this.target.texture.type};
    this.target.addEventListener('dispose', () => disposed++);
    return new Promise(resolve => {finish = resolve;});
  };
  const pending = warmShopReflections(renderer, scene, camera);
  assert.deepEqual([renderer.target, renderer.face, renderer.mip], [initial, 3, 1]);
  assert.equal(disposed, 1);
  assert.deepEqual(scene.children, original);
  assert.equal(camera.layers.mask, 1);
  assert.notEqual(args.view, camera);
  assert.equal(args.view.layers.mask, 4);
  assert.ok(args.view.position.equals(camera.position));
  assert.equal(args.type, THREE.HalfFloatType);
  assert.equal(args.lightScene, scene);
  assert.ok(sun.layers.test(args.view.layers));
  assert.equal(args.batch.children.length, 2);
  const [plain, instanced] = args.batch.children;
  assert.equal(plain.material, street.material);
  assert.equal(instanced.geometry, panels.geometry);
  assert.equal(instanced.count, 0);
  assert.equal(instanced.instanceColor, panels.instanceColor);
  assert.equal(panels.parent, scene);
  finish();
  assert.equal(await pending, 2);
});

test('no mirrors, unavailable extension and compile failures leave the game playable', async t => {
  const {scene, camera, renderer, initial} = fixture();
  const warnings = t.mock.method(console, 'warn', () => {});
  assert.equal(await warmShopReflections(renderer, new THREE.Scene(), camera), 0);
  renderer.extensions.has = () => false;
  let count = 0;
  renderer.compile = batch => { count = batch.children.length; };
  assert.equal(await warmShopReflections(renderer, scene, camera), 2);
  assert.equal(count, 2);
  assert.equal(warnings.mock.callCount(), 0);
  renderer.compile = () => { throw new Error('offline'); };
  assert.equal(await warmShopReflections(renderer, scene, camera), 0);
  assert.equal(renderer.target, initial);
  renderer.extensions.has = () => true;
  renderer.compileAsync = async () => { throw new Error('GPU context lost'); };
  assert.equal(await warmShopReflections(renderer, scene, camera), 0);
  assert.equal(warnings.mock.callCount(), 2);
  assert.deepEqual([renderer.target, renderer.face, renderer.mip], [initial, 3, 1]);
});
