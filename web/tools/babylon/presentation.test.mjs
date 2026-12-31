import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displaySize,
  createDisplay,
  geometrySamples,
  displayShader,
} from '../../src/babylon/presentation.js';
import { detailMotion } from '../../src/babylon/play-history.js';
import { taaPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/taa.fragment.js';

test('presentation targets physical pixels independently of scene resolution', () => {
  assert.deepEqual(displaySize(1838, 948, 1470, 758, 2, 8192), [2940, 1516]);
  assert.deepEqual(displaySize(800, 450, 640, 360, 2, 8192), [1280, 720]);
  assert.equal(displaySize(960, 540, 960, 540, 1, 8192), null);
  assert.equal(displaySize(1280, 720, 640, 360, 2, 8192), null);
  assert.equal(displaySize(640, 360, 0, 0, 2, 8192), null);
});

test('very large windows respect device and output limits', () => {
  assert.deepEqual(displaySize(1920, 1080, 3840, 2160, 2, 8192), [
    Math.round(Math.sqrt((4608000 * 16) / 9)),
    Math.round(Math.sqrt((4608000 * 9) / 16)),
  ]);
  assert.deepEqual(displaySize(1280, 720, 1920, 1080, 2, 2048), [2048, 1152]);
});
test('incompatible swap chains leave the original canvas alone', async () => {
  assert.equal(await createDisplay({ getContext: () => null }), null);
  assert.equal(await createDisplay({ getContext: () => ({}) }), null);
});

test('motion reconstruction uses the current neighbourhood without extra history reads', () => {
  const { shader } = taaPixelShaderWGSL;
  const run = (enabled) => detailMotion('TAA', 'fragment', shader, enabled);
  const legacy = run(false),
    result = run(true);
  assert.doesNotMatch(legacy, /historyRadius/);
  assert.match(result, /historyRadius/);
  assert.match(result, /squares\+=c.rgb\*c.rgb/);
  assert.match(result, /min\(mean-historyRadius,current\)/);
  assert.match(result, /max\(mean\+historyRadius,current\)/);
  assert.match(result, /outside \|\| uniforms.factor>=1/);
  assert.match(result, /movingDetail/);
  const reads = (code) => code.match(/texture(?:Load|SampleLevel)\(/g);
  assert.deepEqual(reads(result), reads(legacy));
  assert.equal(detailMotion('fxaa', 'fragment', shader, true), shader);
  const changed = shader.replace('h=clamp(h,cmin,cmax);', 'modified');
  assert.equal(detailMotion('TAA', 'fragment', changed, true), changed);
});

test('geometry coverage is an independent trial on the temporal path', () => {
  assert.equal(geometrySamples({ msaa: true }, true), 1);
  assert.equal(geometrySamples({ msaa: false, coverage: true }, true), 4);
  assert.equal(geometrySamples({ coverage: true }, false), 1);
  assert.equal(geometrySamples({ msaa: true }, false), 4);
});

test('unit-slope cubic preserves the sample envelope and uses the existing display pass', () => {
  const enhanced = displayShader(true);
  const baseline = displayShader(false);
  const reads = (code) => code.match(/texture(?:Load|SampleLevel)\(/g).length;
  assert.equal(reads(enhanced), reads(baseline));
  assert.equal(reads(enhanced), 8);
  assert.match(enhanced, /clamp\(color,lo,hi\)/);
  assert.ok(
    enhanced.indexOf('return vec4f(mix') > 0 &&
      enhanced.indexOf('return vec4f(mix') < enhanced.indexOf('textureSampleLevel')
  );
  assert.doesNotMatch(baseline, /footprint|travel|estimate/);
  assert.match(enhanced, /travel-extent/);
  assert.match(enhanced, /abs\(gradX-gradY\)/);
  assert.match(enhanced, /first\+second-mix\(after,before,phase\)/);
  for (let i = 0; i <= 128; i++) {
    const f = i / 128;
    const l = -f * (1 - f) ** 2,
      r = -(1 - f) * f * f,
      m = 1 + f * (1 - f);
    assert.equal(l + m + r, 1);
    assert.equal((f * (1 + f * (1 - f))) / m, f);
  }
});
