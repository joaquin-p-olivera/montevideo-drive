import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLanguage } from '@babylonjs/core';
import { postWidth, TrimCoverage } from '../../src/babylon/trim-coverage.js';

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
    const vertex = trim.getCustomCode('vertex', lang).CUSTOM_VERTEX_UPDATE_WORLDPOS;
    assert.match(vertex, /trimPost=colorUpdated.a/);
    assert.match(vertex, /colorUpdated.a=1\./);
    assert.doesNotMatch(vertex, /positionUpdated|worldPos/);
    const code = trim.getCustomCode('fragment', lang).CUSTOM_FRAGMENT_BEFORE_LIGHTS;
    assert.match(code, /normalW=normalize/);
    if (lang === ShaderLanguage.GLSL) assert.doesNotMatch(code, /vec3f|fragmentInputs\.|uniforms\.|scene\./);
  }
});

test('only thin vertical metal posts carry a footprint, independent of yaw', () => {
  const matrix = (width, height, depth, tilt = 0) => [
    0.6 * width,
    0,
    0.8 * width,
    0,
    tilt,
    height,
    0,
    0,
    -0.8 * depth,
    0,
    0.6 * depth,
    0,
  ];
  assert.ok(Math.abs(postWidth(matrix(0.05, 0.87, 0.055)) - 0.055) < 1e-6);
  const grille = matrix(2.72, 2.6, 0.055);
  assert.equal(postWidth(grille), 1);
  assert.ok(Math.abs(postWidth(grille, 0.006, 0.64) - 0.0352) < 1e-6);
  for (const other of [
    matrix(11.5, 0.045, 0.055),
    matrix(0.05, 1, 0.3),
    matrix(0.1, 2, 0.08, 0.13),
    matrix(0, 0, 0),
  ]) {
    assert.equal(postWidth(other), 1);
  }
});
