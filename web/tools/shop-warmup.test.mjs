import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { warmShopReflections } from '../src/shop-warmup.js';

function fixture() {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  camera.position.set(2, 3, 4);
  const street = new THREE.Mesh();
  const panels = new THREE.InstancedMesh(street.geometry, street.material, 7);
  panels.setColorAt(0, new THREE.Color(0xff0044));
  const sun = new THREE.DirectionalLight(),
    hidden = new THREE.Mesh();
  hidden.visible = false;
  for (const o of [street, panels, hidden, sun]) o.layers.enable(2);
  scene.add(street, panels, hidden, sun, new THREE.Mesh(), new THREE.DirectionalLight());
  const initial = new THREE.WebGLCubeRenderTarget(16);
  const renderer = {
    target: initial,
    face: 3,
    mip: 1,
    extensions: {
      has(name) {
        return name === 'KHR_parallel_shader_compile';
      },
    },
    getRenderTarget() {
      return this.target;
    },
    getActiveCubeFace() {
      return this.face;
    },
    getActiveMipmapLevel() {
      return this.mip;
    },
    setRenderTarget(target, face = 0, mip = 0) {
      Object.assign(this, { target, face, mip });
    },
    compileAsync() {
      throw new Error('unexpected compile');
    },
  };
  return { renderer, scene, camera, initial, street, panels, sun };
}

test('shop warmup limits shader variants to reflected meshes and restores HDR state before yielding', async () => {
  const { renderer, scene, camera, initial, street, panels, sun } = fixture();
  const original = scene.children.slice();
  let finish,
    disposed = 0,
    args;
  renderer.compileAsync = function (batch, view, lightScene) {
    args = { batch, view, lightScene, type: this.target.texture.type };
    this.target.addEventListener('dispose', () => disposed++);
    return new Promise((resolve) => {
      finish = resolve;
    });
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

test('no mirrors, unavailable extension and compile failures leave the game playable', async (t) => {
  const { scene, camera, renderer, initial } = fixture();
  const warnings = t.mock.method(console, 'warn', () => {});
  assert.equal(await warmShopReflections(renderer, new THREE.Scene(), camera), 0);
  renderer.extensions.has = () => false;
  let count = 0;
  renderer.compile = (batch) => {
    count = batch.children.length;
  };
  assert.equal(await warmShopReflections(renderer, scene, camera), 2);
  assert.equal(count, 2);
  assert.equal(warnings.mock.callCount(), 0);
  renderer.compile = () => {
    throw new Error('offline');
  };
  assert.equal(await warmShopReflections(renderer, scene, camera), 0);
  assert.equal(renderer.target, initial);
  renderer.extensions.has = () => true;
  renderer.compileAsync = async () => {
    throw new Error('GPU context lost');
  };
  assert.equal(await warmShopReflections(renderer, scene, camera), 0);
  assert.equal(warnings.mock.callCount(), 2);
  assert.deepEqual([renderer.target, renderer.face, renderer.mip], [initial, 3, 1]);
});

test('one real mirror-layer draw primes shared buffers and leaves no live state behind', async () => {
  const { renderer, scene, camera, street, panels, initial } = fixture();
  street.geometry.setDrawRange(9, 90);
  street.frustumCulled = false;
  renderer.shadowMap = { autoUpdate: true, needsUpdate: true };
  renderer.sortObjects = true;
  let observed,
    disposed = 0,
    linked = false;
  renderer.compileAsync = async () => {
    await Promise.resolve();
    linked = true;
  };
  renderer.render = function (world, view) {
    this.target.addEventListener('dispose', () => disposed++);
    observed = [
      linked,
      world === scene,
      view.layers.mask,
      this.target.width,
      this.target.height,
      this.target.texture.type,
      panels.count,
      panels.frustumCulled,
      { ...street.geometry.drawRange },
      { ...this.shadowMap },
      this.sortObjects,
    ];
  };
  const pending = warmShopReflections(renderer, scene, camera);
  assert.equal(observed, undefined);
  assert.equal(panels.count, 7);
  assert.equal(await pending, 2);
  assert.deepEqual(observed, [
    true,
    true,
    4,
    1,
    1,
    THREE.HalfFloatType,
    1,
    false,
    { start: 9, count: 3 },
    { autoUpdate: false, needsUpdate: false },
    false,
  ]);
  assert.equal(disposed, 1);
  assert.deepEqual([renderer.target, renderer.face, renderer.mip], [initial, 3, 1]);
  assert.deepEqual(street.geometry.drawRange, { start: 9, count: 90 });
  assert.deepEqual([street.frustumCulled, panels.frustumCulled, panels.count], [false, true, 7]);
  assert.deepEqual(renderer.shadowMap, { autoUpdate: true, needsUpdate: true });
  assert.equal(renderer.sortObjects, true);
});

test('an interrupted first draw restores the latest target and all geometry before fallback', async (t) => {
  const { renderer, scene, camera, street, panels } = fixture();
  const warnings = t.mock.method(console, 'warn', () => {});
  renderer.shadowMap = { autoUpdate: true, needsUpdate: false };
  renderer.sortObjects = true;
  renderer.compileAsync = async () => {};
  let disposed = 0;
  renderer.render = function () {
    this.target.addEventListener('dispose', () => disposed++);
    throw new Error('context lost');
  };
  const pending = warmShopReflections(renderer, scene, camera);
  renderer.setRenderTarget(null);
  assert.equal(await pending, 0);
  assert.equal(warnings.mock.callCount(), 1);
  assert.equal(disposed, 1);
  assert.deepEqual([renderer.target, renderer.face, renderer.mip], [null, 0, 0]);
  assert.equal(street.geometry.drawRange.count, Infinity);
  assert.equal(panels.count, 7);
  assert.equal(panels.frustumCulled, true);
  assert.deepEqual(renderer.shadowMap, { autoUpdate: true, needsUpdate: false });
  assert.equal(renderer.sortObjects, true);
});
