import assert from 'node:assert/strict';
import test from 'node:test';
import { SMAABlendShader } from 'three/addons/shaders/SMAAShader.js';
import { daylightDetail } from '../src/compact-smaa.js';

function fixture(options) {
  const mat = { fragmentShader: SMAABlendShader.fragmentShader, uniforms: {} };
  const night = { value: 0 };
  const pass = { _materialBlend: mat };
  assert.equal(daylightDetail(pass, night, options), pass);
  function render(scale, darkness = 0) {
    night.value = darkness;
    mat.onBeforeRender({ getPixelRatio: () => scale });
    return [mat.uniforms.dayDetail.value, mat.uniforms.lineGain.value];
  }
  return { mat, render };
}

test('daylight line filtering and sharpening have independent A/B controls', () => {
  const [gain, lines] = fixture().render(0.55);
  assert.ok(gain > 0 && lines > 0);
  assert.deepEqual(fixture({ detail: false }).render(0.55), [0, lines]);
  assert.deepEqual(fixture({ stableLines: false }).render(0.55), [gain, 0]);
  const { mat } = fixture({ detail: false, stableLines: false });
  assert.equal(mat.fragmentShader, SMAABlendShader.fragmentShader);
  assert.deepEqual(mat.uniforms, {});
});

test('line filter uses the existing four colour taps and follows resolution and sunset', () => {
  const { mat, render } = fixture();
  const shader = mat.fragmentShader;
  assert.equal(shader.match(/texture2D\(tColor,/g)?.length, 4);
  assert.match(shader, /taps\.xy-c, b = taps\.zw-c/);
  assert.ok(render(0.55)[1] <= 1);
  assert.ok(render(0.55)[1] > render(0.8)[1] && render(0.8)[1] > render(1)[1]);
  assert.deepEqual(render(2), render(1));
  assert.equal(render(0.55, 0.5)[1], render(0.55)[1] / 2);
  assert.deepEqual(render(0.55, 1), [0, 0]);
});
