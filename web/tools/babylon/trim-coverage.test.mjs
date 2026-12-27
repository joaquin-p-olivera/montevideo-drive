import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLanguage } from '@babylonjs/core';
import { TrimCoverage } from '../../src/babylon/trim-coverage.js';

test('rail footprint follows the current resolution and field of view', () => {
  const trim = TrimCoverage.prototype;
  const values = [];
  const buffer = {
    updateFloat: (name, value) => {
      assert.equal(name, 'trimPixels');
      values.push(value);
    },
  };
  const bind = (height, fov) =>
    trim.bindForSubMesh(buffer, { activeCamera: { fov } }, { getRenderHeight: () => height });
  bind(360, Math.PI / 3);
  bind(720, Math.PI / 3);
  bind(720, Math.PI / 2);
  assert.ok(Math.abs(values[0] - 16.212) < 0.01);
  assert.equal(values[1], 2 * values[0]);
  assert.ok(values[2] < values[1]);
});

test('both backends adjust only shading, before the material is lit', () => {
  const trim = TrimCoverage.prototype;
  for (const lang of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
    assert.equal(trim.getCustomCode('vertex', lang), null);
    const code = trim.getCustomCode('fragment', lang).CUSTOM_FRAGMENT_BEFORE_LIGHTS;
    assert.match(code, /normalW=normalize/);
    if (lang === ShaderLanguage.GLSL) assert.doesNotMatch(code, /vec3f|fragmentInputs\.|uniforms\.|scene\./);
  }
});
