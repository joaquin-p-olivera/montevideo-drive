import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SceneGTAOPass } from '../src/normal-pass.js';

// Exercise the installed GTAOPass, with just the transform part of the
// WebGLRenderer contract. Ignore its four screen-space quad draws.
function fixture(Pass, draw) {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  const group = new THREE.Group(),
    child = new THREE.Object3D();
  const card = new THREE.Object3D(),
    off = new THREE.Object3D();
  card.userData.noAO = off.userData.noAO = true;
  off.visible = false;
  scene.add(group, card, off);
  group.add(child);
  const pass = new Pass(scene, camera, 8, 8);
  const renderer = {
    getClearColor() {},
    getClearAlpha() {},
    setClearColor() {},
    setClearAlpha() {},
    setRenderTarget() {},
    clear() {},
    shadowMap: { autoUpdate: true },
    render(object, view) {
      if (object !== scene) return;
      if (object.matrixWorldAutoUpdate) object.updateMatrixWorld();
      if (!view.parent && view.matrixWorldAutoUpdate) view.updateMatrixWorld();
      if (object.overrideMaterial === pass.normalMaterial) draw();
    },
  };
  return { scene, camera, group, child, card, off, pass, renderer };
}

test('normals keep the current moving transforms with one graph and camera update per frame', (t) => {
  for (const Pass of [GTAOPass, SceneGTAOPass]) {
    const normalViews = [];
    const { scene, camera, group, child, card, off, pass, renderer } = fixture(Pass, () => {
      normalViews.push([child.matrixWorld.elements[12], camera.matrixWorldInverse.elements[13]]);
      if (Pass === SceneGTAOPass) {
        assert.equal(card.visible, false);
        assert.equal(renderer.shadowMap.autoUpdate, false);
      }
      assert.equal(off.visible, false);
    });
    const graph = t.mock.method(child, 'updateMatrixWorld');
    const eye = t.mock.method(camera, 'updateMatrixWorld');
    for (const x of [1, 2, 3]) {
      group.position.x = x;
      child.position.x = 2 * x;
      camera.position.y = 5 * x;
      renderer.render(scene, camera);
      pass.render(renderer, {}, {});
      assert.ok(card.visible && !off.visible && renderer.shadowMap.autoUpdate);
    }
    assert.deepEqual(normalViews, [
      [3, -5],
      [6, -10],
      [9, -15],
    ]);
    for (const method of [graph, eye]) {
      assert.equal(method.mock.callCount(), Pass === SceneGTAOPass ? 3 : 6);
    }
    pass.dispose();
  }
});

test('an interrupted normal draw restores the caller’s flags and visible cards', () => {
  const { scene, camera, card, off, pass, renderer } = fixture(SceneGTAOPass, () => {
    throw new Error('draw interrupted');
  });
  camera.matrixWorldAutoUpdate = false;
  renderer.shadowMap.autoUpdate = false;
  assert.throws(() => pass.render(renderer, {}, {}), /draw interrupted/);
  assert.equal(scene.matrixWorldAutoUpdate, true);
  assert.equal(camera.matrixWorldAutoUpdate, false);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(scene.overrideMaterial, null);
  assert.ok(card.visible && !off.visible);
  pass.dispose();
});

test('only Ultra shares the horizon fade with its outer eight Poisson taps', () => {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  for (const [samples, rings] of [
    [16, 3],
    [32, 2],
    [32, 3],
  ]) {
    const pass = new SceneGTAOPass(
      scene,
      camera,
      8,
      8,
      undefined,
      { samples },
      { samples: 24, rings, radius: 5 }
    );
    const filter = pass.pdMaterial,
      version = filter.version;
    const pressure = filter.uniforms.uHorizonPressure;
    if (samples === 32 && rings === 3) {
      assert.equal(pressure, pass.gtaoMaterial.uniforms.uHorizonPressure);
      assert.match(filter.fragmentShader, /smoothstep\(18\.0, 42\.0, -viewPos\.z\)/);
      assert.match(filter.fragmentShader, /if \(i >= 16 && outer <= 0\.0\) break;/);
      assert.match(filter.fragmentShader, /totalWeight \+= fade \* weight;/);
      pass.setPressure(true, 0.03);
      assert.equal(pressure.value, 0.03);
      pass.setPressure(true, 0, true);
      assert.equal(pressure.value, 1);
      pass.setPressure(false, 0, true);
      assert.equal(pressure.value, 0);
    } else {
      assert.equal(pressure, undefined);
      assert.doesNotMatch(filter.fragmentShader, /uHorizonPressure/);
    }
    assert.equal(filter.version, version);
    pass.dispose();
  }
});
