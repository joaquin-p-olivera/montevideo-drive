import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SceneGTAOPass } from '../src/normal-pass.js';

function make(t, search, samples = 32, camera = new THREE.PerspectiveCamera()) {
  const previous = globalThis.location;
  try {
    globalThis.location = { search };
    const pass = new SceneGTAOPass(
      new THREE.Scene(),
      camera,
      880,
      430,
      undefined,
      { samples, radius: 1.35 },
      { samples: 24, radius: 5, rings: 3 }
    );
    t.after(() => pass.dispose());
    return pass;
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
}

test('only explicit full-size Ultra can use the sample budget', (t) => {
  for (const args of [
    [''],
    ['?aoBudget=0'],
    ['?aoBudget=11'],
    ['?aoBudget=1', 16],
    ['?aoBudget=1', 32, new THREE.OrthographicCamera()],
    ['?aoBudget=1&aoHalf=1'],
  ]) {
    const pass = make(t, ...args);
    assert.ok(!pass.aoBudget);
    assert.equal(pass.pdSamples, 24);
    assert.equal(pass.pdRings, 3);
    assert.equal(!!pass.halfResolution, args[0].includes('aoHalf=1'));
    assert.doesNotMatch(pass.gtaoMaterial.fragmentShader, /smoothstep\(6\.0, 18\.0/);
  }
});

test('budget retains the original horizon positions and full radii at normal resolution', (t) => {
  const pass = make(t, '?stats=1&aoBudget=1');
  const { gtaoMaterial: horizon, pdMaterial: filter, depthTexture, normalTexture } = pass;
  assert.equal(pass.aoBudget, true);
  assert.equal(horizon.defines.SAMPLES, 32);
  assert.equal(horizon.uniforms.radius.value, 1.35);
  assert.match(horizon.fragmentShader, /SAMPLES < 30 \? 3 : 5/);
  assert.match(horizon.fragmentShader, /smoothstep\(6\.0, 18\.0, -viewPos\.z\) - 2\.0 \* uHorizonPressure/);
  assert.equal(filter.defines.SAMPLES, 16);
  assert.equal(filter.uniforms.radius.value, 5);
  assert.equal(pass.pdRings, 2);
  const taps = [...filter.defines.SAMPLE_VECTORS.matchAll(/vec3\(([^)]+)\)/g)].map((m) =>
    m[1].split(',').map(Number)
  );
  assert.equal(taps.length, 16);
  assert.equal(taps[0][2], 0);
  assert.equal(taps.at(-1)[2], 1);
  assert.doesNotMatch(filter.fragmentShader, /uHorizonPressure/);

  const versions = [horizon.version, filter.version];
  pass.setSize(809, 417);
  pass.setPressure(true, 0, true);
  assert.equal(horizon.uniforms.uHorizonPressure.value, 1);
  assert.deepEqual([horizon.version, filter.version], versions);
  for (const target of [pass.normalRenderTarget, pass.gtaoRenderTarget, pass.pdRenderTarget]) {
    assert.deepEqual([target.width, target.height], [809, 417]);
  }
  for (const material of [horizon, filter]) {
    assert.equal(material.uniforms.tDepth.value, depthTexture);
    assert.equal(material.uniforms.tNormal.value, normalTexture);
  }
});
