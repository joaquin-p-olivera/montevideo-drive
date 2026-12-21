import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SceneGTAOPass } from '../src/normal-pass.js';

function make(t, search, samples = 32, camera = new THREE.PerspectiveCamera()) {
  const previous = globalThis.location;
  let pass;
  try {
    globalThis.location = { search };
    pass = new SceneGTAOPass(
      new THREE.Scene(),
      camera,
      1280,
      720,
      undefined,
      { samples },
      { samples: 24, radius: 5, rings: 3 }
    );
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
  t.after(() => pass.dispose());
  return pass;
}

const size = (target) => [target.width, target.height];

test('half AO is an explicit Ultra experiment, preserving stock blending otherwise', (t) => {
  for (const args of [
    [''],
    ['?aoHalf=0'],
    ['?aoHalf=10'],
    ['?aoHalf=1', 16],
    ['?aoHalf=1', 32, new THREE.OrthographicCamera()],
  ]) {
    const pass = make(t, ...args);
    assert.ok(!pass.halfResolution);
    assert.equal(pass.pdMaterial.defines.FRAGMENT_OUTPUT, undefined);
    assert.equal(pass.pdMaterial.uniforms.radius.value, 5);
    assert.equal(pass.blendMaterial.uniforms.tDepth, undefined);
    pass.setSize(801, 451);
    for (const target of [pass.normalRenderTarget, pass.pdRenderTarget, pass.gtaoRenderTarget]) {
      assert.deepEqual(size(target), [801, 451]);
    }
  }
});

test('dynamic scaling retains full-size depth and normals for urban lighting and temporal AA', (t) => {
  const pass = make(t, '?stats=1&aoHalf=1');
  assert.equal(pass.halfResolution, true);
  assert.deepEqual(size(pass.gtaoRenderTarget), [640, 360]);
  // A Three shader update must not silently move depth and normals back
  // onto the boundaries between four full-resolution texels.
  for (const shader of [pass.gtaoMaterial, pass.pdMaterial]) {
    assert.match(shader.fragmentShader, /float depth = getDepth\(centerUv\)/);
    assert.match(shader.fragmentShader, /getViewNormal\(centerUv\)/);
    assert.match(shader.fragmentShader, /getViewPosition\(centerUv, depth\)/);
  }
  assert.equal(pass.pdMaterial.defines.FRAGMENT_OUTPUT, 'vec4(denoised, viewPos.z)');
  const { normalTexture, depthTexture } = pass;
  for (const [width, height, w, h] of [
    [801, 451, 401, 226],
    [1, 1, 1, 1],
    [800.9, 450.4, 400, 225],
    [1280, 720, 640, 360],
  ]) {
    pass.setSize(width, height);
    assert.deepEqual(size(pass.normalRenderTarget), [Math.floor(width), Math.floor(height)]);
    assert.deepEqual(size(pass.gtaoRenderTarget), [w, h]);
    assert.deepEqual(size(pass.pdRenderTarget), [w, h]);
    assert.equal(pass.normalRenderTarget.texture, normalTexture);
    assert.equal(pass.normalRenderTarget.depthTexture, depthTexture);
    for (const material of [pass.gtaoMaterial, pass.pdMaterial]) {
      assert.deepEqual(material.uniforms.resolution.value.toArray(), [w, h]);
    }
    for (const material of [pass.gtaoMaterial, pass.pdMaterial, pass.blendMaterial]) {
      assert.equal(material.uniforms.tNormal.value, normalTexture);
      assert.equal(material.uniforms.tDepth.value, depthTexture);
    }
    assert.equal(pass.pdMaterial.uniforms.radius.value, 2.5);
  }
});

test('pressure and guided reconstruction reuse the four existing full-screen draws', (t) => {
  const pass = make(t, '?aoHalf=1');
  const targets = [];
  const renderer = {
    getClearColor() {},
    getClearAlpha() {},
    setClearColor() {},
    setClearAlpha() {},
    setRenderTarget(target) {
      targets.push(target);
    },
    clear() {},
    shadowMap: { autoUpdate: true },
    render() {},
  };
  const output = {};
  pass.camera.fov = 47;
  pass.camera.updateProjectionMatrix();
  pass.setPressure(true, 0, true);
  pass.render(renderer, output, { texture: new THREE.Texture() });
  assert.deepEqual(targets.map(size).slice(0, 3), [
    [1280, 720],
    [640, 360],
    [640, 360],
  ]);
  assert.equal(targets.length, 5);
  assert.equal(targets[3], output);
  assert.equal(targets[4], output);
  assert.equal(pass.pdMaterial.uniforms.uHorizonPressure.value, 1);
  assert.equal(pass.blendMaterial.uniforms.tDiffuse.value, pass.pdRenderTarget.texture);
  assert.ok(
    pass.blendMaterial.uniforms.cameraProjectionMatrixInverse.value.equals(
      pass.camera.projectionMatrixInverse
    )
  );
});
