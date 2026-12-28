import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLanguage } from '@babylonjs/core';
import { WireCoverage, wireRibbon, wireScale } from '../../src/babylon/wire-coverage.js';
import { taaPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/taa.fragment.js';
import { historySample, resolveMotion, resolveCubic, resolveStable } from '../../src/babylon/play-history.js';

const first = historySample(null, [0, 0, 0], [0, 0, 1], 1);
test('temporal history favors stationary views and retains nearby samples on motion', () => {
  const still = historySample(first, [0, 0, 0], [0, 0, 2], 1);
  const move = historySample(first, [0.05, 0, 0], [0.05, 0, 1], 1);
  assert.equal(first.cut, true);
  assert.equal(still.cut, false);
  assert.ok(still.factor > 0 && still.factor < move.factor && move.factor < 1);
});
test('subpixel travel adapts to render height and camera rotation without changing temporal weight', () => {
  const shift = (x, height) => historySample(first, [x, 0, 0], [x, 0, 1], 1, height);
  const small = shift(0.01, 540);
  const large = shift(0.01, 1080);
  assert.equal(large.factor, small.factor);
  assert.ok(large.jitter < small.jitter && small.jitter < first.jitter);
  assert.equal(large.jitter, shift(0.02, 540).jitter);
  const pan = historySample(first, [0, 0, 0], [0.02, 0, 1], 1);
  assert.equal(pan.cut, false);
  assert.ok(Math.abs(pan.jitter - 0.14) < 1e-6);
  assert.equal(pan.jitter, shift(0.4, 540).jitter);
});

test('edge study narrows moving jitter without changing history strength, still views or cuts', () => {
  const sample = (x, study) => historySample(first, [x, 0, 0], [x, 0, 1], 1, 540, study);
  for (const x of [0, 5]) assert.deepEqual(sample(x, true), sample(x, false));
  const pan = sample(0.06, true);
  assert.ok(pan.jitter > 0 && pan.jitter < sample(0.06, false).jitter);
  assert.equal(pan.factor, sample(0.06, false).factor);
  const stopped = historySample(pan, pan.eye, [0.06, 0, 1], 1, 540, true);
  assert.ok(stopped.jitter > pan.jitter && stopped.jitter - pan.jitter <= 0.035001);
});

test('jitter recovers smoothly when parked and resets immediately on a cut', () => {
  const eye = [0.5, 0, 0],
    aim = [0.5, 0, 1];
  let frame = historySample(first, eye, aim, 1);
  const cut = historySample(frame, [10, 0, 0], [10, 0, 1], 1);
  assert.equal(cut.jitter, first.jitter);
  for (let i = 0; i < 10; i++) {
    const next = historySample(frame, eye, aim, 1);
    assert.ok(next.jitter >= frame.jitter && next.jitter - frame.jitter <= 0.035001);
    frame = next;
  }
  assert.equal(frame.jitter, first.jitter);
});

test('teleports, abrupt turns and lens changes discard history', () => {
  for (const sample of [
    historySample(first, [4, 0, 0], [4, 0, 1], 1),
    historySample(first, [0, 0, 0], [1, 0, 0], 1),
    historySample(first, [0, 0, 0], [0, 0, 1], 0.7),
  ]) {
    assert.equal(sample.cut, true);
    assert.equal(sample.factor, 1);
  }
});
test('WebGPU resolve reuses the existing samples and rejects offscreen history', () => {
  const { shader } = taaPixelShaderWGSL;
  const apply = (code) => resolveMotion('TAA', 'fragment', code);
  const next = apply(shader);
  assert.match(next, /nearbyPeak/);
  assert.match(next, /1.0,outside \|\| uniforms.factor>=1./);
  assert.match(next, /smoothstep\(2\.,6\.,travel\)/);
  assert.match(next, /smoothstep\(1.0,10.0,travel\)/);
  const reads = (code) => code.match(/texture(?:Load|Sample)\(/g);
  assert.deepEqual(reads(next), reads(shader));
  assert.equal(resolveMotion('fxaa', 'fragment', shader), shader);
  assert.equal(apply('other shader'), 'other shader');
});

test('history confidence uses the unclamped colour, respects invalid samples and fails closed on upstream changes', () => {
  const { shader } = taaPixelShaderWGSL;
  const resolve = (code) => resolveMotion('TAA', 'fragment', code);
  const clipped = 'h=clamp(h,cmin,cmax);';
  const next = resolve(shader);
  assert.ok(next.includes('let prior=h.rgb;' + clipped));
  assert.match(next, /abs\(prior-h.rgb\)/);
  assert.match(next, /uv<border/);
  assert.match(next, /uv>vec2f\(1.0\)-border/);
  assert.match(next, /mix\(base,min\(base,/);
  // The gain vanishes for cuts (weight 1) and for the unmodified blend.
  assert.match(next, /max\(0\.,base-weight\)/);
  assert.match(next, /min\(cmax.rgb,vec3f\(limit\)\)/);
  assert.ok(next.includes('min(cmin.rgb,resolved)'));
  for (const part of [clipped, 'var cmin=vec4f(1);', 'let c=textureLoad(textureSampler,pos+vec2i(x,y),0);']) {
    const other = shader.replace(part, 'unrecognized');
    assert.equal(resolve(other), other);
  }
  assert.equal(resolveMotion('TAA', 'vertex', shader), shader);
});

test('cable ribbon covers both sides at both ends with two triangles', () => {
  const { attributes: a, index } = wireRibbon();
  assert.equal(index.array.length, 6);
  for (const i of [0, 1, 2, 3]) {
    assert.equal(a.position.getY(i), i < 2 ? -0.5 : 0.5);
    assert.equal(a.normal.getY(i), 1);
    assert.equal(a.color.getX(i), i % 2);
  }
  assert.equal(wireScale(1080, 1), wireScale(540, 1) / 2);
});

test('cable coverage translates to WebGL 2 in compatible Play', () => {
  const wire = WireCoverage.prototype;
  const vertex = wire.getCustomCode('vertex', ShaderLanguage.GLSL).CUSTOM_VERTEX_UPDATE_WORLDPOS;
  const fragment = wire.getCustomCode('fragment', ShaderLanguage.GLSL).CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR;
  assert.match(vertex, /wireScale/);
  assert.match(fragment, /fwidth/);
  assert.doesNotMatch(
    vertex + fragment,
    /\blet\b|vec[234]f|f32|vertexOutputs\.|fragmentInputs\.|uniforms\.|scene\./
  );
});

test('WebGPU jitter is bounded on the Play camera without modifying shared offsets or other views', async () => {
  const { limitJitter } = await import('../../src/babylon/play-history.js');
  const { Scene } = await import('@babylonjs/core/scene.js');
  assert.equal(typeof Scene.prototype._getTaaJitter, 'function');
  const shared = Object.freeze({ x: 0.001, y: -0.002 });
  const camera = {};
  let restore;
  const read = function () {
    assert.equal(this, scene);
    return shared;
  };
  const scene = {
    _getTaaJitter: read,
    onDisposeObservable: {
      addOnce(fn) {
        restore = fn;
      },
    },
  };
  let amplitude;
  limitJitter(scene, camera, () => amplitude);
  const sample = scene._getTaaJitter(camera);
  assert.deepEqual(sample, { x: shared.x * 0.42, y: shared.y * 0.42 });
  assert.equal(scene._getTaaJitter({}), shared);
  amplitude = 0.14;
  assert.equal(scene._getTaaJitter(camera), sample);
  assert.deepEqual(sample, { x: shared.x * amplitude, y: shared.y * amplitude });
  assert.equal(scene._getTaaJitter({}), shared);
  restore();
  assert.equal(scene._getTaaJitter, read);
  assert.doesNotThrow(() => limitJitter({}, camera));
});

test('cubic history replaces only the temporal lookup and retains the rejection rules', () => {
  const { shader } = taaPixelShaderWGSL;
  const apply = (code) => resolveCubic('TAA', 'fragment', code);
  const next = apply(shader);
  assert.equal(next.match(/textureSampleLevel\(historySampler,/g).length, 5);
  assert.doesNotMatch(next, /textureSample\(historySampler,/);
  const tail = (source) => source.slice(source.indexOf('let prior=h.rgb;'));
  assert.equal(tail(next), tail(resolveMotion('TAA', 'fragment', shader)));
  assert.match(next, /outside \|\| uniforms.factor>=1/);
  assert.match(next, /let prior=h.rgb;h=clamp/);
  assert.equal(resolveCubic('fxaa', 'fragment', shader), shader);
  for (const token of ['var h=textureSample(', 'h=clamp(h,cmin,cmax);']) {
    const unknown = shader.replace(token, 'modified');
    assert.equal(apply(unknown), resolveMotion('TAA', 'fragment', unknown));
  }
});

test('adaptive temporal resolve keeps the cubic sample budget and reset conditions', () => {
  const { shader } = taaPixelShaderWGSL;
  const stable = resolveStable('TAA', 'fragment', shader);
  const cubic = resolveCubic('TAA', 'fragment', shader);
  const reads = (code) => code.match(/texture(?:Load|SampleLevel|Sample)\(/g);
  assert.deepEqual(reads(stable), reads(cubic));
  assert.match(stable, /max\(low,0.78\*h0\)/);
  assert.match(stable, /ridge\*\(1.-rejected\)/);
  assert.match(stable, /outside \|\| uniforms.factor>=1\./);
  assert.equal(resolveStable('other', 'fragment', shader), shader);
  assert.equal(resolveStable('TAA', 'vertex', shader), shader);
  const mismatch = shader.replace('var h=textureSample(', 'foo(');
  assert.equal(resolveStable('TAA', 'fragment', mismatch), resolveMotion('TAA', 'fragment', mismatch));
});
