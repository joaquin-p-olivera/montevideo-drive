import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLanguage } from '@babylonjs/core';
import { postWidth, railHeight, TrimCoverage, RailCoverage } from '../../src/babylon/trim-coverage.js';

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
  for (const other of [
    matrix(11.5, 0.045, 0.055),
    matrix(0.05, 1, 0.3),
    matrix(0.1, 2, 0.08, 0.13),
    matrix(0, 0, 0),
  ]) {
    assert.equal(postWidth(other), 1);
  }
});

test('measured rail coverage excludes panels, slabs, uprights and sloped chords', () => {
  const box = (w, h, d, rise = 0) => [w * 0.6, rise, w * 0.8, 0, 0, h, 0, 0, -d * 0.8, 0, d * 0.6, 0];
  for (const m of [box(15.12, 0.032, 0.046), box(0.046, 0.032, 15.12)]) {
    assert.equal(railHeight(m), 0.032);
  }
  for (const m of [
    box(1, 0.12, 0.05),
    box(1, 0.03, 0.4),
    box(0.06, 1, 0.06),
    box(2, 0.03, 0.05, 0.05),
    box(1, 0.03, 0),
    box(0.4, 0.04, 0.1),
  ])
    assert.equal(railHeight(m), 0);
});

test('a narrow rail preserves its integrated area as it moves across the pixel grid', () => {
  for (const pixels of [0.2, 0.83, 1, 1.65, 3.75]) {
    for (let step = 0; step <= 100; step++) {
      const center = step / 100;
      let area = 0;
      for (let i = -5; i <= 5; i++) {
        const d = i - center;
        if (Math.abs(d) > pixels / 2 + 0.75) continue;
        area += Math.max(0, Math.min(d + 0.5, pixels / 2) - Math.max(d - 0.5, -pixels / 2));
      }
      assert.ok(Math.abs(area - pixels) < 1e-6);
    }
  }
  for (const lang of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
    const rail = RailCoverage.prototype;
    const v = rail.getCustomCode('vertex', lang).CUSTOM_VERTEX_UPDATE_WORLDPOS;
    const frag = rail.getCustomCode('fragment', lang).CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR;
    assert.match(v, /edgeY\+guardY/);
    assert.match(frag, /fwidth\(edgeRail.x\)/);
    assert.match(frag, /finalColor.a \*=/);
    if (lang === ShaderLanguage.GLSL)
      assert.doesNotMatch(v + frag, /\b(?:f32|let|vec2f|fragmentInputs|vertexOutputs|uniforms|scene)\b/);
  }
});
